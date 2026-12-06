import "dotenv/config";
import express from "express";
import fs from "fs";
import os from "os";
import path from "path";
import crypto from "crypto";
import { execFile } from "child_process";
import { promisify } from "util";
import ffmpegStatic from "ffmpeg-static";
import { GoogleGenAI, Type } from "@google/genai";
import { DEFAULT_VOICE_PROFILE, PRESET_VOICE_PROFILES } from "./src/data/voicePresets.ts";
import type { VoiceProfile } from "./src/types.ts";

const execFileAsync = promisify(execFile);

function resolveFfmpegBinary(): string | null {
  if (typeof ffmpegStatic === "string" && ffmpegStatic && fs.existsSync(ffmpegStatic)) {
    return ffmpegStatic;
  }
  const envPath = process.env.FFMPEG_PATH;
  if (envPath && fs.existsSync(envPath)) {
    return envPath;
  }
  const candidates = ["/usr/bin/ffmpeg", "/usr/local/bin/ffmpeg", "/bin/ffmpeg"];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

async function execFfmpeg(args: string[]): Promise<{ stdout: string; stderr: string }> {
  const bin = resolveFfmpegBinary() || "ffmpeg";
  return execFileAsync(bin, args);
}

async function probeAudioDurationSeconds(filePath: string): Promise<number> {
  const bin = resolveFfmpegBinary();
  if (!bin) return 0;
  try {
    await execFileAsync(bin, ["-i", filePath]);
    return 0;
  } catch (err) {
    const stderr = String((err as { stderr?: string }).stderr || "");
    const match = stderr.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
    if (!match) return 0;
    const hours = Number(match[1]) || 0;
    const mins = Number(match[2]) || 0;
    const secs = Number(match[3]) || 0;
    return Number((hours * 3600 + mins * 60 + secs).toFixed(2));
  }
}

function parseWavMeta(buf: Buffer): {
  sampleRate: number;
  channels: number;
  bitsPerSample: number;
  dataOffset: number;
  dataLength: number;
  durationSeconds: number;
} {
  if (buf.length < 44 || buf.subarray(0, 4).toString("ascii") !== "RIFF") {
    return {
      sampleRate: 24000,
      channels: 1,
      bitsPerSample: 16,
      dataOffset: 44,
      dataLength: Math.max(0, buf.length - 44),
      durationSeconds: Number((Math.max(0, buf.length - 44) / (24000 * 2)).toFixed(2)),
    };
  }
  let offset = 12;
  let sampleRate = 24000;
  let channels = 1;
  let bitsPerSample = 16;
  let dataOffset = 44;
  let dataLength = Math.max(0, buf.length - 44);

  while (offset + 8 <= buf.length) {
    const chunkId = buf.subarray(offset, offset + 4).toString("ascii");
    const chunkSize = buf.readUInt32LE(offset + 4);
    const bodyStart = offset + 8;
    if (chunkId === "fmt " && bodyStart + 16 <= buf.length) {
      channels = buf.readUInt16LE(bodyStart + 2) || 1;
      sampleRate = buf.readUInt32LE(bodyStart + 4) || 24000;
      bitsPerSample = buf.readUInt16LE(bodyStart + 14) || 16;
    } else if (chunkId === "data") {
      dataOffset = bodyStart;
      dataLength = Math.min(chunkSize, Math.max(0, buf.length - bodyStart));
      break;
    }
    offset = bodyStart + chunkSize + (chunkSize % 2);
  }

  const bytesPerSec = sampleRate * channels * (bitsPerSample / 8);
  const durationSeconds = bytesPerSec > 0 ? Number((dataLength / bytesPerSec).toFixed(2)) : 0;
  return { sampleRate, channels, bitsPerSample, dataOffset, dataLength, durationSeconds };
}

function buildWavBuffer(
  pcmData: Buffer,
  sampleRate = 24000,
  channels = 1,
  bitsPerSample = 16
): Buffer {
  const header = Buffer.alloc(44);
  const byteRate = sampleRate * channels * (bitsPerSample / 8);
  const blockAlign = channels * (bitsPerSample / 8);
  header.write("RIFF", 0, "ascii");
  header.writeUInt32LE(36 + pcmData.length, 4);
  header.write("WAVE", 8, "ascii");
  header.write("fmt ", 12, "ascii");
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write("data", 36, "ascii");
  header.writeUInt32LE(pcmData.length, 40);
  return Buffer.concat([header, pcmData]);
}

function duplicateMonoWavToStereo(wavBuf: Buffer): Buffer {
  const meta = parseWavMeta(wavBuf);
  if (meta.channels === 2 || meta.bitsPerSample !== 16) return wavBuf;
  const pcm = wavBuf.subarray(meta.dataOffset, meta.dataOffset + meta.dataLength);
  const sampleCount = Math.floor(pcm.length / 2);
  const stereoPcm = Buffer.allocUnsafe(sampleCount * 4);
  for (let i = 0; i < sampleCount; i++) {
    const sample = pcm.readInt16LE(i * 2);
    stereoPcm.writeInt16LE(sample, i * 4);
    stereoPcm.writeInt16LE(sample, i * 4 + 2);
  }
  return buildWavBuffer(stereoPcm, meta.sampleRate, 2, 16);
}

function trimWavPureNode(
  wavBuf: Buffer,
  startSeconds: number,
  endSeconds: number
): { buffer: Buffer; durationSeconds: number } {
  const meta = parseWavMeta(wavBuf);
  const frameBytes = Math.max(2, meta.channels * (meta.bitsPerSample / 8));
  const bytesPerSec = meta.sampleRate * frameBytes;
  const rawStart = Math.floor(startSeconds * bytesPerSec);
  const rawEnd = Math.ceil(endSeconds * bytesPerSec);
  const alignedStart = Math.max(0, rawStart - (rawStart % frameBytes));
  const alignedEnd = Math.min(meta.dataLength, Math.max(alignedStart + frameBytes, rawEnd - (rawEnd % frameBytes)));
  const slicedPcm = wavBuf.subarray(meta.dataOffset + alignedStart, meta.dataOffset + alignedEnd);
  const outBuf = buildWavBuffer(slicedPcm, meta.sampleRate, meta.channels, meta.bitsPerSample);
  return {
    buffer: outBuf,
    durationSeconds: Number((slicedPcm.length / bytesPerSec).toFixed(2)),
  };
}

const app = express();
const PORT = Number(process.env.PORT) || 3000;

interface FirebaseAppletConfig {
  projectId: string;
  apiKey: string;
  authDomain?: string;
}

const FIREBASE_CONFIG: FirebaseAppletConfig = (() => {
  try {
    const raw = fs.readFileSync(path.resolve("firebase-applet-config.json"), "utf8");
    return JSON.parse(raw) as FirebaseAppletConfig;
  } catch {
    return { projectId: "", apiKey: "" };
  }
})();

const SESSION_COOKIE_NAME = "vox_session";
const SESSION_TTL_MS = 14 * 24 * 60 * 60 * 1000;
const SESSION_SECRET =
  (process.env.AUTH_SESSION_SECRET || "").trim() || crypto.randomBytes(32).toString("hex");

type UserRole = "user" | "admin";

const BOOTSTRAP_ADMIN_EMAILS = new Set(
  [
    "talhayt8989@gmail.com",
    ...(process.env.ADMIN_EMAILS || "")
      .split(",")
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean),
  ]
);

interface AuthUser {
  id: string;
  email: string;
  username: string;
  displayName: string;
  role: UserRole;
  authProvider: "google" | "gmail_password";
  googleLinked: boolean;
  createdAt: string;
}

interface StoredAccount extends AuthUser {
  usernameLower: string;
  passwordHash: string;
  googleUid?: string;
  updatedAt: string;
}

type AuthenticatedRequest = express.Request & { authUser?: AuthUser };

const ALLOWED_VOICES = ["Puck", "Charon", "Kore", "Fenrir", "Zephyr"] as const;
type AllowedVoice = (typeof ALLOWED_VOICES)[number];

// Runtime directory for user-uploaded voice samples
const RUNTIME_UPLOADS_DIR = path.join(os.tmpdir(), "voxclone-uploads");
fs.mkdirSync(RUNTIME_UPLOADS_DIR, { recursive: true });

const REFERENCE_NOISE_REDUCTION_FILTER = "highpass=f=85,afftdn=nf=-25,lowpass=f=11500";

const BKASH_MERCHANT_NUMBER = "01972628525";

type PlanTier = "free" | "standard" | "pro";

interface SubscriptionPlan {
  id: PlanTier;
  name: string;
  audience: string;
  priceBdt: number;
  maxWordsPerGeneration: number | null;
  maxBatchItems: number | null;
  maxCustomVoices: number;
  allowOgg: boolean;
  allowStereo: boolean;
  allowNoiseReduction: boolean;
  allowSubtitles: boolean;
  features: string[];
}

interface SubscriptionInvoice {
  id: string;
  date: string;
  planId: PlanTier;
  planName: string;
  amountBdt: number;
  status: "verified" | "refunded";
  paymentMethod: "bKash";
  bkashReceiver: string;
  bkashSender: string;
  transactionId: string;
  screenshotHash?: string;
}

interface SubscriptionState {
  planId: PlanTier;
  status: "active" | "canceled";
  currentPeriodStart: string;
  currentPeriodEnd: string;
  cancelAtPeriodEnd: boolean;
  generationsUsed: number;
  wordsGenerated: number;
  subtitleAlignmentsUsed: number;
  customVoicesCount: number;
  billingEmail: string;
  bkashMerchantNumber: string;
  paymentMethod: {
    brand: "bKash";
    receiverNumber: string;
    senderNumber: string;
    lastTrxId: string;
  } | null;
  invoices: SubscriptionInvoice[];
}

const SUBSCRIPTION_PLANS: SubscriptionPlan[] = [
  {
    id: "free",
    name: "Free",
    audience: "Try voice cloning & short scripts",
    priceBdt: 0,
    maxWordsPerGeneration: 300,
    maxBatchItems: 5,
    maxCustomVoices: 1,
    allowOgg: false,
    allowStereo: false,
    allowNoiseReduction: true,
    allowSubtitles: true,
    features: [
      "Up to 300 words per generation",
      "1 video / audio upload for voice cloning",
      "Batch queue up to 5 scripts / run",
      "WAV & MP3 mono audio export",
      "Noise Reduction + .SRT/.ASS subtitles",
    ],
  },
  {
    id: "standard",
    name: "Standard",
    audience: "For daily YouTube Shorts & Reels creators",
    priceBdt: 50,
    maxWordsPerGeneration: 1000,
    maxBatchItems: 30,
    maxCustomVoices: 10,
    allowOgg: true,
    allowStereo: true,
    allowNoiseReduction: true,
    allowSubtitles: true,
    features: [
      "Up to 1,000 words per generation",
      "10 video / audio uploads for voice cloning",
      "Batch queue up to 30 scripts / run",
      "WAV, MP3 & OGG + Stereo output",
      "Noise Reduction + .SRT/.ASS subtitles",
    ],
  },
  {
    id: "pro",
    name: "Pro",
    audience: "For high-volume channels & long-form narration",
    priceBdt: 200,
    maxWordsPerGeneration: null,
    maxBatchItems: null,
    maxCustomVoices: 30,
    allowOgg: true,
    allowStereo: true,
    allowNoiseReduction: true,
    allowSubtitles: true,
    features: [
      "Unlimited words per generation",
      "30 video / audio uploads for voice cloning",
      "Unlimited batch queue scripts / run",
      "All formats (WAV, MP3, OGG) + Stereo output",
      "Full ZIP batch export + .SRT/.ASS subtitles",
    ],
  },
];

const ACCOUNTS_DB_PATH = path.join(RUNTIME_UPLOADS_DIR, "accounts-db.json");
const SUBSCRIPTION_STATE_PATH = path.join(RUNTIME_UPLOADS_DIR, "subscription-state.json");

function getSubscriptionFilePath(userId?: string): string {
  if (!userId) return SUBSCRIPTION_STATE_PATH;
  const safeId = userId.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 64);
  return path.join(RUNTIME_UPLOADS_DIR, `subscription-${safeId}.json`);
}

function addDaysIso(from: Date, days: number): string {
  const next = new Date(from.getTime() + days * 24 * 60 * 60 * 1000);
  return next.toISOString();
}

function createInitialSubscription(billingEmail = "creator@voxclone.studio"): SubscriptionState {
  const now = new Date();
  return {
    planId: "free",
    status: "active",
    currentPeriodStart: now.toISOString(),
    currentPeriodEnd: addDaysIso(now, 30),
    cancelAtPeriodEnd: false,
    generationsUsed: 0,
    wordsGenerated: 0,
    subtitleAlignmentsUsed: 0,
    customVoicesCount: 0,
    billingEmail,
    bkashMerchantNumber: BKASH_MERCHANT_NUMBER,
    paymentMethod: null,
    invoices: [],
  };
}

function readSubscriptionState(
  userId?: string,
  billingEmail?: string,
  role?: UserRole
): SubscriptionState {
  const filePath = getSubscriptionFilePath(userId);
  try {
    if (fs.existsSync(filePath)) {
      const raw = fs.readFileSync(filePath, "utf8");
      const parsed = JSON.parse(raw) as Omit<Partial<SubscriptionState>, "planId"> & {
        planId?: string;
      };
      const base = createInitialSubscription(billingEmail || "creator@voxclone.studio");
      let validPlan: PlanTier = "free";
      if (parsed.planId === "standard" || parsed.planId === "creator") {
        validPlan = "standard";
      } else if (parsed.planId === "pro" || parsed.planId === "studio") {
        validPlan = "pro";
      }
      if (role === "admin") {
        validPlan = "pro";
      }
      return {
        ...base,
        ...parsed,
        planId: validPlan,
        status: parsed.status === "canceled" ? "canceled" : "active",
        wordsGenerated: Number(parsed.wordsGenerated) || 0,
        generationsUsed: Number(parsed.generationsUsed) || 0,
        subtitleAlignmentsUsed: Number(parsed.subtitleAlignmentsUsed) || 0,
        customVoicesCount: Number(parsed.customVoicesCount) || 0,
        billingEmail: billingEmail || parsed.billingEmail || base.billingEmail,
        bkashMerchantNumber: BKASH_MERCHANT_NUMBER,
        invoices: Array.isArray(parsed.invoices) ? parsed.invoices : [],
      };
    }
  } catch {
    // Fall back to default free state
  }
  const initial = createInitialSubscription(billingEmail || "creator@voxclone.studio");
  if (role === "admin") {
    initial.planId = "pro";
  }
  writeSubscriptionState(initial, userId);
  return initial;
}

function writeSubscriptionState(state: SubscriptionState, userId?: string): void {
  const filePath = getSubscriptionFilePath(userId);
  try {
    fs.writeFileSync(filePath, JSON.stringify(state, null, 2), "utf8");
  } catch {
    // Ignore disk persistence error
  }
}

function resolveAccountRole(acc: { email: string; role?: UserRole }): UserRole {
  if (BOOTSTRAP_ADMIN_EMAILS.has(String(acc.email || "").trim().toLowerCase())) {
    return "admin";
  }
  return acc.role === "admin" ? "admin" : "user";
}

function toPublicUser(acc: StoredAccount): AuthUser {
  return {
    id: acc.id,
    email: acc.email,
    username: acc.username,
    displayName: acc.displayName,
    role: resolveAccountRole(acc),
    authProvider: acc.authProvider,
    googleLinked: acc.googleLinked,
    createdAt: acc.createdAt,
  };
}

function readAccounts(): StoredAccount[] {
  try {
    if (fs.existsSync(ACCOUNTS_DB_PATH)) {
      const raw = fs.readFileSync(ACCOUNTS_DB_PATH, "utf8");
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as StoredAccount[]) : [];
    }
  } catch {
    // Ignore read error and return empty store
  }
  return [];
}

function writeAccounts(accounts: StoredAccount[]): void {
  fs.writeFileSync(ACCOUNTS_DB_PATH, JSON.stringify(accounts, null, 2), "utf8");
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

function verifyPasswordHash(password: string, storedHash: string): boolean {
  const parts = String(storedHash || "").split(":");
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(expectedHex, "hex");
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

function signHmacToken(payload: Record<string, unknown>, ttlMs: number): string {
  const fullPayload = {
    ...payload,
    exp: Date.now() + ttlMs,
    jti: crypto.randomUUID().slice(0, 12),
  };
  const encoded = Buffer.from(JSON.stringify(fullPayload), "utf8").toString("base64url");
  const sig = crypto.createHmac("sha256", SESSION_SECRET).update(encoded).digest("base64url");
  return `${encoded}.${sig}`;
}

function verifyHmacToken<T extends Record<string, unknown>>(token: string): (T & { exp: number }) | null {
  if (typeof token !== "string" || !token.includes(".")) return null;
  const [encoded, providedSig] = token.split(".");
  if (!encoded || !providedSig) return null;
  const expectedSig = crypto
    .createHmac("sha256", SESSION_SECRET)
    .update(encoded)
    .digest("base64url");
  const providedBuf = Buffer.from(providedSig, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");
  if (providedBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(providedBuf, expectedBuf)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as T & {
      exp?: number;
    };
    if (!parsed || typeof parsed.exp !== "number" || parsed.exp <= Date.now()) {
      return null;
    }
    return parsed as T & { exp: number };
  } catch {
    return null;
  }
}

function issueSessionToken(account: StoredAccount): string {
  return signHmacToken(
    {
      purpose: "session",
      uid: account.id,
      email: account.email,
      username: account.username,
    },
    SESSION_TTL_MS
  );
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(";")) {
    const eqIdx = part.indexOf("=");
    if (eqIdx <= 0) continue;
    const key = part.slice(0, eqIdx).trim();
    const val = part.slice(eqIdx + 1).trim();
    if (key) {
      try {
        result[key] = decodeURIComponent(val);
      } catch {
        result[key] = val;
      }
    }
  }
  return result;
}

function isHttpsRequest(req: express.Request): boolean {
  const proto = String(req.header("x-forwarded-proto") || req.protocol || "").toLowerCase();
  return proto === "https" || req.secure;
}

function setSessionCookie(req: express.Request, res: express.Response, token: string): void {
  const https = isHttpsRequest(req);
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    "Path=/",
    "HttpOnly",
    `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`,
  ];
  if (https) {
    parts.push("SameSite=None", "Secure", "Partitioned");
  } else {
    parts.push("SameSite=Lax");
  }
  res.setHeader("Set-Cookie", parts.join("; "));
}

function clearSessionCookie(req: express.Request, res: express.Response): void {
  const https = isHttpsRequest(req);
  const parts = [`${SESSION_COOKIE_NAME}=`, "Path=/", "HttpOnly", "Max-Age=0"];
  if (https) {
    parts.push("SameSite=None", "Secure", "Partitioned");
  } else {
    parts.push("SameSite=Lax");
  }
  res.setHeader("Set-Cookie", parts.join("; "));
}

function extractRequestToken(req: express.Request): { token: string | null; viaCookieOnly: boolean } {
  const authHeader = String(req.header("authorization") || "");
  if (authHeader.startsWith("Bearer ")) {
    const bearer = authHeader.slice(7).trim();
    if (bearer) return { token: bearer, viaCookieOnly: false };
  }
  const cookies = parseCookies(req.headers.cookie);
  const cookieToken = cookies[SESSION_COOKIE_NAME];
  if (cookieToken) return { token: cookieToken, viaCookieOnly: true };
  return { token: null, viaCookieOnly: false };
}

function resolveAuthenticatedUser(req: express.Request): { user: AuthUser | null; viaCookieOnly: boolean } {
  const { token, viaCookieOnly } = extractRequestToken(req);
  if (!token) return { user: null, viaCookieOnly: false };
  const payload = verifyHmacToken<{ purpose?: string; uid?: string }>(token);
  if (!payload || payload.purpose !== "session" || !payload.uid) {
    return { user: null, viaCookieOnly };
  }
  const accounts = readAccounts();
  const account = accounts.find((a) => a.id === payload.uid);
  return { user: account ? toPublicUser(account) : null, viaCookieOnly };
}

function requireAuth(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
): void {
  const { user, viaCookieOnly } = resolveAuthenticatedUser(req);
  if (!user) {
    res.status(401).json({ error: "Please sign in to access VoxClone Studio.", authRequired: true });
    return;
  }
  if (
    viaCookieOnly &&
    ["POST", "PUT", "PATCH", "DELETE"].includes(req.method.toUpperCase())
  ) {
    const requestedWith = String(req.header("x-requested-with") || "");
    if (requestedWith !== "VoxClone") {
      res.status(403).json({ error: "Invalid request origin header." });
      return;
    }
  }
  (req as AuthenticatedRequest).authUser = user;
  next();
}

function requireAdmin(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
): void {
  const authUser = (req as AuthenticatedRequest).authUser;
  if (!authUser || authUser.role !== "admin") {
    res.status(403).json({ error: "Administrator access required." });
    return;
  }
  next();
}

let cachedFirebaseCerts: { certs: Record<string, string>; expiresAt: number } = {
  certs: {},
  expiresAt: 0,
};

async function getFirebasePublicCerts(): Promise<Record<string, string>> {
  if (cachedFirebaseCerts.expiresAt > Date.now() && Object.keys(cachedFirebaseCerts.certs).length > 0) {
    return cachedFirebaseCerts.certs;
  }
  const certUrl =
    "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com";
  const resp = await fetch(certUrl, { signal: AbortSignal.timeout(8000) });
  if (!resp.ok) {
    throw new Error("Could not fetch Google public signing keys.");
  }
  const certs = (await resp.json()) as Record<string, string>;
  const cc = String(resp.headers.get("cache-control") || "");
  const maxAgeMatch = cc.match(/max-age=(\d+)/i);
  const maxAgeSec = maxAgeMatch ? Math.max(60, Number(maxAgeMatch[1])) : 3600;
  cachedFirebaseCerts = {
    certs,
    expiresAt: Date.now() + maxAgeSec * 1000,
  };
  return certs;
}

interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  displayName: string;
}

async function verifyFirebaseIdToken(idToken: string): Promise<VerifiedFirebaseUser> {
  if (!FIREBASE_CONFIG.projectId) {
    throw new Error("Firebase project configuration is missing.");
  }
  const parts = String(idToken || "").split(".");
  if (parts.length !== 3) {
    throw new Error("Invalid Google authentication token.");
  }
  const [headerB64, payloadB64, sigB64] = parts;
  const header = JSON.parse(Buffer.from(headerB64, "base64url").toString("utf8")) as {
    alg?: string;
    kid?: string;
  };
  const payload = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8")) as {
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    auth_time?: number;
    email?: string;
    email_verified?: boolean;
    name?: string;
  };

  if (header.alg !== "RS256" || !header.kid) {
    throw new Error("Unsupported Google token signature algorithm.");
  }

  const certs = await getFirebasePublicCerts();
  const certPem = certs[header.kid];
  if (!certPem) {
    throw new Error("Unrecognized Google signing key.");
  }

  const verifier = crypto.createVerify("RSA-SHA256");
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const signature = Buffer.from(sigB64, "base64url");
  if (!verifier.verify(certPem, signature)) {
    throw new Error("Google authentication signature verification failed.");
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const expectedIssuer = `https://securetoken.google.com/${FIREBASE_CONFIG.projectId}`;
  if (payload.aud !== FIREBASE_CONFIG.projectId) {
    throw new Error("Google token audience mismatch.");
  }
  if (payload.iss !== expectedIssuer) {
    throw new Error("Google token issuer mismatch.");
  }
  if (!payload.sub || typeof payload.sub !== "string" || payload.sub.length > 128) {
    throw new Error("Google token missing valid subject UID.");
  }
  if (typeof payload.exp !== "number" || payload.exp <= nowSec) {
    throw new Error("Google authentication token has expired. Please try again.");
  }
  if (typeof payload.iat !== "number" || payload.iat > nowSec + 300) {
    throw new Error("Google authentication token issued-at time is invalid.");
  }
  if (!payload.email || payload.email_verified !== true) {
    throw new Error("Please use a verified Google / Gmail account.");
  }

  const email = payload.email.trim().toLowerCase();
  const displayName =
    typeof payload.name === "string" && payload.name.trim()
      ? payload.name.trim().slice(0, 64)
      : email.split("@")[0];

  return {
    uid: payload.sub,
    email,
    emailVerified: true,
    displayName,
  };
}

function isValidEmailFormat(email: string): boolean {
  return (
    email.length >= 5 &&
    email.length <= 160 &&
    /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)
  );
}

function isValidUsernameFormat(username: string): boolean {
  return /^[a-zA-Z0-9_]{3,24}$/.test(username);
}

function buildSuggestedUsername(email: string, existingAccounts: StoredAccount[]): string {
  const rawBase = (email.split("@")[0] || "creator").replace(/[^a-zA-Z0-9_]/g, "_").slice(0, 18);
  const base = rawBase.length >= 3 ? rawBase : `${rawBase}user`.slice(0, 18);
  const taken = new Set(existingAccounts.map((a) => a.usernameLower));
  if (!taken.has(base.toLowerCase())) return base;
  for (let i = 1; i < 1000; i++) {
    const candidate = `${base.slice(0, 20)}${i}`;
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
  return `user_${crypto.randomBytes(3).toString("hex")}`;
}

function getPlanConfig(planId: PlanTier): SubscriptionPlan {
  return SUBSCRIPTION_PLANS.find((p) => p.id === planId) || SUBSCRIPTION_PLANS[0];
}

function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).filter(Boolean).length;
}

function normalizeBdPhone(raw: string): string {
  const digits = String(raw || "").replace(/\D/g, "");
  if (digits.startsWith("880") && digits.length === 13) {
    return "0" + digits.slice(3);
  }
  if (digits.startsWith("88") && digits.length === 13) {
    return digits.slice(2);
  }
  if (digits.length === 10 && digits.startsWith("1")) {
    return "0" + digits;
  }
  return digits;
}

function isSupportedImageBuffer(buf: Buffer, mimeType: string): boolean {
  if (buf.length < 128 || buf.length > 8 * 1024 * 1024) return false;
  if (mimeType === "image/png") {
    return buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  }
  if (mimeType === "image/jpeg" || mimeType === "image/jpg") {
    return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  }
  if (mimeType === "image/webp") {
    return (
      buf.subarray(0, 4).toString("ascii") === "RIFF" &&
      buf.subarray(8, 12).toString("ascii") === "WEBP"
    );
  }
  return false;
}

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    const err = new Error(
      "GEMINI_API_KEY is not configured. Add it in Settings > Secrets to generate speech."
    ) as Error & { status?: number };
    err.status = 500;
    throw err;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

function getTtsAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    const err = new Error(
      "GEMINI_API_KEY is not configured. Add it in Settings > Secrets to generate speech."
    ) as Error & { status?: number };
    err.status = 500;
    throw err;
  }
  return new GoogleGenAI({
    apiKey,
    apiVersion: "v1beta",
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

function buildAtempoFilters(targetTempo: number): string[] {
  const filters: string[] = [];
  let remaining = Math.max(0.4, Math.min(2.5, targetTempo));
  while (remaining > 2.0) {
    filters.push("atempo=2.0");
    remaining /= 2.0;
  }
  while (remaining < 0.5) {
    filters.push("atempo=0.5");
    remaining /= 0.5;
  }
  if (Math.abs(remaining - 1.0) > 0.002) {
    filters.push(`atempo=${remaining.toFixed(5)}`);
  }
  return filters;
}

type AudioOutputFormat = "wav" | "mp3" | "ogg";

async function processAudioWithFfmpeg(
  wavBuffer: Buffer,
  options: {
    pace: number;
    pitchSemitones: number;
    broadcastEq: boolean;
    outputFormat: AudioOutputFormat;
    channels: 1 | 2;
  }
): Promise<{ buffer: Buffer; durationSeconds: number }> {
  const { pace, pitchSemitones, broadcastEq, outputFormat, channels } = options;
  const needsDsp =
    Math.abs(pace - 1.0) > 0.01 ||
    Math.abs(pitchSemitones) > 0.05 ||
    broadcastEq ||
    outputFormat !== "wav" ||
    channels !== 1;

  if (!needsDsp) {
    return {
      buffer: wavBuffer,
      durationSeconds: parseWavMeta(wavBuffer).durationSeconds,
    };
  }

  if (!resolveFfmpegBinary()) {
    if (outputFormat === "wav") {
      const fallbackBuf = channels === 2 ? duplicateMonoWavToStereo(wavBuffer) : wavBuffer;
      return {
        buffer: fallbackBuf,
        durationSeconds: parseWavMeta(fallbackBuf).durationSeconds,
      };
    }
    const err = new Error(
      `Audio encoder is unavailable for ${outputFormat.toUpperCase()} conversion. Please switch output format to WAV.`
    ) as Error & { status?: number };
    err.status = 500;
    throw err;
  }

  const jobId = crypto.randomUUID();
  const inputPath = path.join(os.tmpdir(), `vox-in-${jobId}.wav`);
  const outputExt = outputFormat;
  const outputPath = path.join(os.tmpdir(), `vox-out-${jobId}.${outputExt}`);

  try {
    await fs.promises.writeFile(inputPath, wavBuffer);

    const filterChain: string[] = [];
    const clampedPitch = Math.max(-6, Math.min(6, pitchSemitones));
    const pitchFactor = Math.pow(2, clampedPitch / 12);

    if (Math.abs(clampedPitch) > 0.05) {
      filterChain.push(`asetrate=${(24000 * pitchFactor).toFixed(2)}`);
      filterChain.push("aresample=24000");
    }

    const compensatedTempo = pace / pitchFactor;
    filterChain.push(...buildAtempoFilters(compensatedTempo));

    if (broadcastEq) {
      filterChain.push(
        "highpass=f=90",
        "equalizer=f=180:t=q:w=1.2:g=1.5",
        "equalizer=f=3200:t=q:w=1.4:g=3.5",
        "acompressor=threshold=-18dB:ratio=3.5:attack=8:release=80:makeup=4dB",
        "alimiter=limit=0.95"
      );
    }

    const args = ["-y", "-i", inputPath];
    if (filterChain.length > 0) {
      args.push("-af", filterChain.join(","));
    }
    if (outputFormat === "mp3") {
      args.push("-ac", String(channels), "-ar", "24000", "-b:a", "192k", outputPath);
    } else if (outputFormat === "ogg") {
      args.push("-ac", String(channels), "-ar", "24000", "-c:a", "libvorbis", "-q:a", "5", outputPath);
    } else {
      args.push("-ac", String(channels), "-ar", "24000", "-sample_fmt", "s16", outputPath);
    }

    await execFfmpeg(args);
    const outBuffer = await fs.promises.readFile(outputPath);

    const durationSeconds =
      outputFormat === "wav"
        ? parseWavMeta(outBuffer).durationSeconds
        : await probeAudioDurationSeconds(outputPath);

    return { buffer: outBuffer, durationSeconds };
  } finally {
    await fs.promises.unlink(inputPath).catch(() => undefined);
    await fs.promises.unlink(outputPath).catch(() => undefined);
  }
}

async function analyzeAudioFileWithGemini(
  audioPath: string,
  meta: {
    id: string;
    sourceLabel: string;
    sourceVideoUrl: string | null;
    referenceAudioUrl: string;
    durationSeconds: number;
    noiseReduced?: boolean;
  }
): Promise<VoiceProfile> {
  const ai = getAiClient();
  const audioBytes = await fs.promises.readFile(audioPath);
  const base64Audio = audioBytes.toString("base64");

  let response;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      response = await ai.models.generateContent({
        model: "gemini-4-hydrogen",
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: "audio/mp3",
                data: base64Audio,
              },
            },
            {
              text: [
                "Perform a forensic vocal analysis on the primary speaker's voice in this audio so another TTS system can reproduce their exact speaking style, tone, cadence, and timbre.",
                meta.noiseReduced
                  ? "This reference clip has been noise-reduced; focus strictly on the speaker's vocal tone, cadence, and articulation."
                  : "",
                "Identify the primary spoken language (e.g. English, Hindi, Bengali, Japanese, Spanish, Urdu, Arabic, etc.).",
                "Choose the single closest prebuilt base voice from: Puck (energetic bright young male), Fenrir (deeper bold male), Charon (calm authoritative male), Kore (clear warm female), Zephyr (bright expressive female).",
                "Estimate recommendedPace (between 0.85 and 1.35 where 1.0 is normal conversational speed and ~1.15-1.22 is fast YouTube Shorts narration) and recommendedPitchSemitones (between -3.0 and +3.0 relative to the chosen base voice).",
                "Write a detailed stylePrompt for Gemini Voice Design describing vocal placement, tone, speed, articulation, breath control, and inflection patterns.",
                "Include a verbatim transcriptExcerpt of the first 2 sentences.",
              ]
                .filter(Boolean)
                .join(" "),
            },
          ],
        },
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              name: { type: Type.STRING, description: "Short 2-3 word persona title for this voice." },
              language: {
                type: Type.STRING,
                description: "Primary spoken language name (e.g. English, Hindi, Bengali, Japanese).",
              },
              recommendedBaseVoice: {
                type: Type.STRING,
                description: "One of: Puck, Charon, Kore, Fenrir, Zephyr",
              },
              stylePrompt: {
                type: Type.STRING,
                description: "Detailed Voice Design direction prompt matching this exact speaker.",
              },
              recommendedPace: { type: Type.NUMBER },
              recommendedPitchSemitones: { type: Type.NUMBER },
              broadcastEq: { type: Type.BOOLEAN },
              transcriptExcerpt: { type: Type.STRING },
              characteristics: {
                type: Type.OBJECT,
                properties: {
                  genderAge: { type: Type.STRING },
                  accent: { type: Type.STRING },
                  cadence: { type: Type.STRING },
                  timbre: { type: Type.STRING },
                  emotion: { type: Type.STRING },
                },
                required: ["genderAge", "accent", "cadence", "timbre", "emotion"],
              },
            },
            required: [
              "name",
              "language",
              "recommendedBaseVoice",
              "stylePrompt",
              "recommendedPace",
              "recommendedPitchSemitones",
              "broadcastEq",
              "transcriptExcerpt",
              "characteristics",
            ],
          },
        },
      });
      break;
    } catch (err) {
      const status = (err as { status?: number }).status;
      if (attempt === 0 && (status === 503 || status === 429)) {
        await new Promise((r) => setTimeout(r, 1200));
        continue;
      }
      throw err;
    }
  }

  const parsed = JSON.parse((response?.text ?? "{}").trim());
  const validVoice = ALLOWED_VOICES.includes(parsed.recommendedBaseVoice)
    ? (parsed.recommendedBaseVoice as AllowedVoice)
    : "Puck";

  return {
    id: meta.id,
    name: parsed.name || "Custom Voice Profile",
    language: String(parsed.language || "English").trim(),
    category: "Custom",
    sourceLabel: meta.sourceLabel,
    sourceVideoUrl: meta.sourceVideoUrl,
    referenceAudioUrl: meta.referenceAudioUrl,
    durationSeconds: meta.durationSeconds,
    sampleRate: 24000,
    recommendedBaseVoice: validVoice,
    stylePrompt: parsed.stylePrompt || DEFAULT_VOICE_PROFILE.stylePrompt,
    recommendedPace: Math.max(0.85, Math.min(1.4, Number(parsed.recommendedPace) || 1.15)),
    recommendedPitchSemitones: Math.max(
      -5,
      Math.min(5, Number(parsed.recommendedPitchSemitones) || 0)
    ),
    broadcastEq: typeof parsed.broadcastEq === "boolean" ? parsed.broadcastEq : true,
    noiseReduced: Boolean(meta.noiseReduced),
    transcriptExcerpt: parsed.transcriptExcerpt || "",
    characteristics: parsed.characteristics || DEFAULT_VOICE_PROFILE.characteristics,
  };
}

// Serve static public assets (index/favicon/preset mp3) & protected runtime media
app.use(express.static(path.resolve("public")));
app.use("/api/runtime-media", requireAuth, express.static(RUNTIME_UPLOADS_DIR));

// Auth JSON routes
app.use("/api/auth", express.json({ limit: "256kb" }));

app.get("/api/auth/me", (req, res) => {
  const { user } = resolveAuthenticatedUser(req);
  if (!user) {
    res.status(401).json({ authenticated: false, error: "Not signed in." });
    return;
  }
  res.json({ authenticated: true, user });
});

app.post("/api/auth/register", (req, res) => {
  const rawEmail = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
  const rawPassword = typeof req.body?.password === "string" ? req.body.password : "";
  const rawUsername = typeof req.body?.username === "string" ? req.body.username.trim() : "";
  const rawDisplayName =
    typeof req.body?.displayName === "string" ? req.body.displayName.trim().slice(0, 64) : "";

  if (!isValidEmailFormat(rawEmail)) {
    res.status(400).json({ error: "Please enter a valid Gmail address (e.g. name@gmail.com)." });
    return;
  }
  if (!isValidUsernameFormat(rawUsername)) {
    res.status(400).json({
      error: "Username must be 3-24 characters using only letters, numbers, and underscores (_).",
    });
    return;
  }
  if (rawPassword.length < 6 || rawPassword.length > 128) {
    res.status(400).json({ error: "Password must be between 6 and 128 characters." });
    return;
  }

  const accounts = readAccounts();
  const usernameLower = rawUsername.toLowerCase();

  if (accounts.some((a) => a.email === rawEmail)) {
    res.status(409).json({
      error: "An account with this Gmail already exists. Sign in with your username or password.",
    });
    return;
  }
  if (accounts.some((a) => a.usernameLower === usernameLower)) {
    res.status(409).json({
      error: `Username "@${rawUsername}" is already taken. Please choose another username.`,
    });
    return;
  }

  const now = new Date().toISOString();
  const account: StoredAccount = {
    id: `usr_${crypto.randomUUID().slice(0, 12)}`,
    email: rawEmail,
    username: rawUsername,
    usernameLower,
    displayName: rawDisplayName || rawUsername,
    role: resolveAccountRole({ email: rawEmail }),
    passwordHash: hashPassword(rawPassword),
    authProvider: "gmail_password",
    googleLinked: false,
    createdAt: now,
    updatedAt: now,
  };

  writeAccounts([...accounts, account]);
  const token = issueSessionToken(account);
  setSessionCookie(req, res, token);
  res.status(201).json({
    authenticated: true,
    user: toPublicUser(account),
    token,
  });
});

app.post("/api/auth/login", (req, res) => {
  const identifier =
    typeof req.body?.identifier === "string" ? req.body.identifier.trim().toLowerCase() : "";
  const password = typeof req.body?.password === "string" ? req.body.password : "";

  if (!identifier || !password) {
    res.status(400).json({ error: "Enter your username or Gmail and your password." });
    return;
  }

  const accounts = readAccounts();
  const cleanIdentifier = identifier.startsWith("@") ? identifier.slice(1) : identifier;
  const account = accounts.find(
    (a) => a.email === cleanIdentifier || a.usernameLower === cleanIdentifier
  );

  if (!account) {
    res.status(401).json({
      error: "No account matches that username/Gmail or password.",
    });
    return;
  }

  if (!account.passwordHash) {
    res.status(401).json({
      error: "Use Continue with Google or Forgot Username/Password to set a password for this account.",
    });
    return;
  }

  if (!verifyPasswordHash(password, account.passwordHash)) {
    res.status(401).json({
      error: "Incorrect username/Gmail or password.",
    });
    return;
  }

  const token = issueSessionToken(account);
  setSessionCookie(req, res, token);
  res.json({
    authenticated: true,
    user: toPublicUser(account),
    token,
  });
});

app.post("/api/auth/google", async (req, res) => {
  try {
    const idToken = typeof req.body?.idToken === "string" ? req.body.idToken.trim() : "";
    if (!idToken) {
      res.status(400).json({ error: "Missing Google authentication token." });
      return;
    }

    const verified = await verifyFirebaseIdToken(idToken);
    const accounts = readAccounts();
    const existingIdx = accounts.findIndex(
      (a) => a.googleUid === verified.uid || a.email === verified.email
    );

    if (existingIdx >= 0) {
      const existing = accounts[existingIdx];
      const nextRole = resolveAccountRole(existing);
      if (!existing.googleLinked || existing.googleUid !== verified.uid || existing.role !== nextRole) {
        accounts[existingIdx] = {
          ...existing,
          role: nextRole,
          googleUid: verified.uid,
          googleLinked: true,
          updatedAt: new Date().toISOString(),
        };
        writeAccounts(accounts);
      }
      const token = issueSessionToken(accounts[existingIdx]);
      setSessionCookie(req, res, token);
      res.json({
        authenticated: true,
        needsSetup: false,
        user: toPublicUser(accounts[existingIdx]),
        token,
      });
      return;
    }

    const setupToken = signHmacToken(
      {
        purpose: "google_setup",
        uid: verified.uid,
        email: verified.email,
        displayName: verified.displayName,
      },
      15 * 60 * 1000
    );

    res.json({
      authenticated: false,
      needsSetup: true,
      setupToken,
      email: verified.email,
      displayName: verified.displayName,
      suggestedUsername: buildSuggestedUsername(verified.email, accounts),
    });
  } catch (error) {
    const err = error as Error;
    res.status(401).json({
      error: err.message || "Google sign-in verification failed.",
    });
  }
});

app.post("/api/auth/complete-google-setup", (req, res) => {
  const setupToken = typeof req.body?.setupToken === "string" ? req.body.setupToken.trim() : "";
  const rawUsername = typeof req.body?.username === "string" ? req.body.username.trim() : "";
  const rawPassword = typeof req.body?.password === "string" ? req.body.password : "";

  const setup = verifyHmacToken<{
    purpose?: string;
    uid?: string;
    email?: string;
    displayName?: string;
  }>(setupToken);

  if (!setup || setup.purpose !== "google_setup" || !setup.uid || !setup.email) {
    res.status(401).json({ error: "Google setup session expired. Please click Continue with Google again." });
    return;
  }

  if (!isValidUsernameFormat(rawUsername)) {
    res.status(400).json({
      error: "Username must be 3-24 characters using only letters, numbers, and underscores (_).",
    });
    return;
  }
  if (rawPassword.length < 6 || rawPassword.length > 128) {
    res.status(400).json({ error: "Password must be between 6 and 128 characters." });
    return;
  }

  const accounts = readAccounts();
  const usernameLower = rawUsername.toLowerCase();
  if (accounts.some((a) => a.usernameLower === usernameLower && a.email !== setup.email)) {
    res.status(409).json({
      error: `Username "@${rawUsername}" is already taken. Please pick a different one.`,
    });
    return;
  }

  const now = new Date().toISOString();
  const existingIdx = accounts.findIndex((a) => a.email === setup.email || a.googleUid === setup.uid);

  let savedAccount: StoredAccount;
  if (existingIdx >= 0) {
    savedAccount = {
      ...accounts[existingIdx],
      username: rawUsername,
      usernameLower,
      role: resolveAccountRole(accounts[existingIdx]),
      passwordHash: hashPassword(rawPassword),
      googleUid: setup.uid,
      googleLinked: true,
      updatedAt: now,
    };
    accounts[existingIdx] = savedAccount;
  } else {
    savedAccount = {
      id: setup.uid,
      email: setup.email,
      username: rawUsername,
      usernameLower,
      displayName: setup.displayName || rawUsername,
      role: resolveAccountRole({ email: setup.email }),
      passwordHash: hashPassword(rawPassword),
      authProvider: "google",
      googleUid: setup.uid,
      googleLinked: true,
      createdAt: now,
      updatedAt: now,
    };
    accounts.push(savedAccount);
  }

  writeAccounts(accounts);
  const token = issueSessionToken(savedAccount);
  setSessionCookie(req, res, token);
  res.status(201).json({
    authenticated: true,
    user: toPublicUser(savedAccount),
    token,
  });
});

app.post("/api/auth/recover-with-google", async (req, res) => {
  try {
    const idToken = typeof req.body?.idToken === "string" ? req.body.idToken.trim() : "";
    const expectedEmail =
      typeof req.body?.expectedEmail === "string" ? req.body.expectedEmail.trim().toLowerCase() : "";
    const newPassword = typeof req.body?.newPassword === "string" ? req.body.newPassword : "";

    if (!idToken) {
      res.status(400).json({ error: "Verify your Gmail ownership with Google first." });
      return;
    }

    const verified = await verifyFirebaseIdToken(idToken);
    if (expectedEmail && expectedEmail !== verified.email) {
      res.status(400).json({
        error: `You verified "${verified.email}", which does not match "${expectedEmail}". Please pick the right Gmail account.`,
      });
      return;
    }

    const accounts = readAccounts();
    const idx = accounts.findIndex(
      (a) => a.email === verified.email || a.googleUid === verified.uid
    );
    if (idx < 0) {
      res.status(404).json({
        error: `No VoxClone account is registered under ${verified.email}. Please create an account first.`,
      });
      return;
    }

    const account = accounts[idx];

    if (newPassword) {
      if (newPassword.length < 6 || newPassword.length > 128) {
        res.status(400).json({ error: "New password must be between 6 and 128 characters." });
        return;
      }
      accounts[idx] = {
        ...account,
        passwordHash: hashPassword(newPassword),
        googleUid: verified.uid,
        googleLinked: true,
        updatedAt: new Date().toISOString(),
      };
      writeAccounts(accounts);
      const token = issueSessionToken(accounts[idx]);
      setSessionCookie(req, res, token);
      res.json({
        recovered: true,
        passwordUpdated: true,
        authenticated: true,
        username: accounts[idx].username,
        email: accounts[idx].email,
        user: toPublicUser(accounts[idx]),
        token,
      });
      return;
    }

    const recoveryToken = signHmacToken(
      {
        purpose: "recover_password",
        uid: account.id,
        email: account.email,
      },
      15 * 60 * 1000
    );

    res.json({
      recovered: true,
      passwordUpdated: false,
      authenticated: false,
      username: account.username,
      email: account.email,
      recoveryToken,
    });
  } catch (error) {
    const err = error as Error;
    res.status(401).json({
      error: err.message || "Could not verify Gmail ownership.",
    });
  }
});

app.post("/api/auth/reset-password", (req, res) => {
  const recoveryToken =
    typeof req.body?.recoveryToken === "string" ? req.body.recoveryToken.trim() : "";
  const newPassword = typeof req.body?.newPassword === "string" ? req.body.newPassword : "";

  const verified = verifyHmacToken<{ purpose?: string; uid?: string; email?: string }>(
    recoveryToken
  );
  if (!verified || verified.purpose !== "recover_password" || !verified.uid) {
    res.status(401).json({ error: "Recovery session expired. Please verify your Gmail again." });
    return;
  }
  if (newPassword.length < 6 || newPassword.length > 128) {
    res.status(400).json({ error: "New password must be between 6 and 128 characters." });
    return;
  }

  const accounts = readAccounts();
  const idx = accounts.findIndex((a) => a.id === verified.uid);
  if (idx < 0) {
    res.status(404).json({ error: "Account not found." });
    return;
  }

  accounts[idx] = {
    ...accounts[idx],
    passwordHash: hashPassword(newPassword),
    updatedAt: new Date().toISOString(),
  };
  writeAccounts(accounts);

  const token = issueSessionToken(accounts[idx]);
  setSessionCookie(req, res, token);
  res.json({
    recovered: true,
    passwordUpdated: true,
    authenticated: true,
    user: toPublicUser(accounts[idx]),
    token,
  });
});

app.post("/api/auth/logout", (req, res) => {
  clearSessionCookie(req, res);
  res.json({ ok: true });
});

// Admin console routes (strictly gated on server-verified admin role)
app.use("/api/admin", requireAuth, requireAdmin, express.json({ limit: "256kb" }));

app.get("/api/admin/users", (_req, res) => {
  const accounts = readAccounts();
  const users = accounts.map((acc) => {
    const publicUser = toPublicUser(acc);
    const sub = readSubscriptionState(acc.id, acc.email, publicUser.role);
    return {
      ...publicUser,
      planId: sub.planId,
      generationsUsed: sub.generationsUsed,
      wordsGenerated: sub.wordsGenerated,
      customVoicesCount: sub.customVoicesCount,
    };
  });

  res.json({
    users,
    bootstrapAdminEmails: Array.from(BOOTSTRAP_ADMIN_EMAILS),
    totals: {
      totalUsers: users.length,
      admins: users.filter((u) => u.role === "admin").length,
      proPlans: users.filter((u) => u.planId === "pro").length,
      standardPlans: users.filter((u) => u.planId === "standard").length,
      freePlans: users.filter((u) => u.planId === "free").length,
    },
  });
});

app.post("/api/admin/users/:id/plan", (req, res) => {
  const targetId = String(req.params.id || "").trim();
  const planId = req.body?.planId;
  if (planId !== "free" && planId !== "standard" && planId !== "pro") {
    res.status(400).json({ error: "Plan must be free, standard, or pro." });
    return;
  }

  const accounts = readAccounts();
  const target = accounts.find((a) => a.id === targetId);
  if (!target) {
    res.status(404).json({ error: "User account not found." });
    return;
  }

  const targetRole = resolveAccountRole(target);
  const currentSub = readSubscriptionState(target.id, target.email, targetRole);
  const now = new Date();
  const updatedSub: SubscriptionState = {
    ...currentSub,
    planId: targetRole === "admin" ? "pro" : planId,
    status: "active",
    cancelAtPeriodEnd: false,
    currentPeriodStart: now.toISOString(),
    currentPeriodEnd: addDaysIso(now, 30),
  };
  writeSubscriptionState(updatedSub, target.id);

  res.json({
    ok: true,
    user: {
      ...toPublicUser(target),
      planId: updatedSub.planId,
      generationsUsed: updatedSub.generationsUsed,
      wordsGenerated: updatedSub.wordsGenerated,
      customVoicesCount: updatedSub.customVoicesCount,
    },
  });
});

app.post("/api/admin/users/:id/role", (req, res) => {
  const targetId = String(req.params.id || "").trim();
  const nextRole = req.body?.role;
  if (nextRole !== "admin" && nextRole !== "user") {
    res.status(400).json({ error: "Role must be admin or user." });
    return;
  }

  const accounts = readAccounts();
  const idx = accounts.findIndex((a) => a.id === targetId);
  if (idx < 0) {
    res.status(404).json({ error: "User account not found." });
    return;
  }

  const target = accounts[idx];
  if (BOOTSTRAP_ADMIN_EMAILS.has(target.email.toLowerCase()) && nextRole !== "admin") {
    res.status(400).json({ error: "Primary owner admin account cannot be demoted." });
    return;
  }

  const actor = (req as AuthenticatedRequest).authUser;
  if (actor && actor.id === target.id && nextRole !== "admin") {
    res.status(400).json({ error: "You cannot remove your own admin role while signed in." });
    return;
  }

  accounts[idx] = {
    ...target,
    role: nextRole,
    updatedAt: new Date().toISOString(),
  };
  writeAccounts(accounts);

  const sub = readSubscriptionState(target.id, target.email, nextRole);
  res.json({
    ok: true,
    user: {
      ...toPublicUser(accounts[idx]),
      planId: sub.planId,
      generationsUsed: sub.generationsUsed,
      wordsGenerated: sub.wordsGenerated,
      customVoicesCount: sub.customVoicesCount,
    },
  });
});

// Protect all studio APIs behind authenticated session
app.use("/api/tts", requireAuth, express.json({ limit: "2mb" }));
app.use("/api/script", requireAuth, express.json({ limit: "2mb" }));
app.use("/api/subtitles", requireAuth, express.json({ limit: "25mb" }));
app.use("/api/audio", requireAuth, express.json({ limit: "25mb" }));
app.use("/api/subscription", requireAuth, express.json({ limit: "12mb" }));
app.use("/api/voice", requireAuth);
app.use("/api/voice/analyze-default", express.json({ limit: "1mb" }));
app.use("/api/voice/analyze-preset", express.json({ limit: "1mb" }));
app.use("/api/voice/analyze-youtube", express.json({ limit: "1mb" }));
app.use("/api/voice/reanalyze-upload", express.json({ limit: "1mb" }));

app.get("/api/subscription", (req, res) => {
  const authUser = (req as AuthenticatedRequest).authUser;
  const subscription = readSubscriptionState(authUser?.id, authUser?.email, authUser?.role);
  res.json({
    subscription,
    plans: SUBSCRIPTION_PLANS,
  });
});

app.post("/api/subscription/bkash-verify", async (req, res) => {
  try {
    const {
      planId,
      screenshotBase64,
      screenshotMimeType = "image/png",
      billingEmail,
      senderNumber = "",
      transactionId = "",
    } = req.body || {};

    if (planId !== "standard" && planId !== "pro") {
      res.status(400).json({ error: "Please select Standard (৳50) or Pro (৳200)." });
      return;
    }

    const allowedMimes = ["image/png", "image/jpeg", "image/jpg", "image/webp"];
    const mime = String(screenshotMimeType).toLowerCase();
    if (!allowedMimes.includes(mime)) {
      res.status(400).json({ error: "Upload a PNG, JPG, or WebP payment screenshot." });
      return;
    }

    if (typeof screenshotBase64 !== "string" || !screenshotBase64.trim()) {
      res.status(400).json({ error: "Please upload your bKash payment screenshot." });
      return;
    }

    const cleanBase64 = screenshotBase64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, "").trim();
    const imgBuffer = Buffer.from(cleanBase64, "base64");
    if (!isSupportedImageBuffer(imgBuffer, mime)) {
      res.status(400).json({
        error: "Invalid or corrupted image file. Please upload a clear bKash screenshot under 8 MB.",
      });
      return;
    }

    const authUser = (req as AuthenticatedRequest).authUser;
    const targetPlan = getPlanConfig(planId);
    const current = readSubscriptionState(authUser?.id, authUser?.email);
    const screenshotHash = crypto.createHash("sha256").update(imgBuffer).digest("hex");

    if (current.invoices.some((inv) => inv.screenshotHash === screenshotHash)) {
      res.status(409).json({
        verified: false,
        error: "This payment screenshot has already been verified and used.",
      });
      return;
    }

    const ai = getAiClient();
    const response = await ai.models.generateContent({
      model: "gemini-4-hydrogen",
      contents: {
        parts: [
          {
            inlineData: {
              mimeType: mime === "image/jpg" ? "image/jpeg" : mime,
              data: cleanBase64,
            },
          },
          {
            text: [
              "You are a payment verification auditor for Bangladeshi bKash transactions.",
              `Inspect this uploaded screenshot carefully to verify a payment sent to bKash number ${BKASH_MERCHANT_NUMBER} for ${targetPlan.priceBdt} Taka (${targetPlan.name} plan).`,
              "Check:",
              "1. Is this genuinely a bKash Send Money / Payment / Cash In / confirmation receipt screenshot (English or Bengali bKash app UI or bKash SMS confirmation)?",
              "2. Is the transaction status clearly completed/successful (not failed, pending, cancelled, or a random unrelated photo)?",
              `3. Extract the exact receiver/recipient bKash phone number shown (expected: ${BKASH_MERCHANT_NUMBER}).`,
              `4. Extract the exact numeric Taka/BDT amount sent (without fees if separate, or main transfer amount; expected at least ${targetPlan.priceBdt} BDT).`,
              "5. Extract the Transaction ID (TrxID) and sender phone number if visible.",
              "If the image is NOT a bKash payment receipt, or if the number/amount/status clearly does not match, explain why in rejectionReason.",
            ].join(" "),
          },
        ],
      },
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            isBkashPaymentScreen: { type: Type.BOOLEAN },
            transactionStatus: {
              type: Type.STRING,
              description: "One of: completed, failed, pending, unclear",
            },
            receiverNumberDetected: { type: Type.STRING },
            amountBdtDetected: { type: Type.NUMBER },
            transactionIdDetected: { type: Type.STRING },
            senderNumberDetected: { type: Type.STRING },
            rejectionReason: { type: Type.STRING },
          },
          required: [
            "isBkashPaymentScreen",
            "transactionStatus",
            "receiverNumberDetected",
            "amountBdtDetected",
            "transactionIdDetected",
            "senderNumberDetected",
            "rejectionReason",
          ],
        },
      },
    });

    const parsed = JSON.parse((response.text ?? "{}").trim()) as {
      isBkashPaymentScreen?: boolean;
      transactionStatus?: string;
      receiverNumberDetected?: string;
      amountBdtDetected?: number;
      transactionIdDetected?: string;
      senderNumberDetected?: string;
      rejectionReason?: string;
    };

    const receiverNorm = normalizeBdPhone(parsed.receiverNumberDetected || "");
    const detectedAmount = Number(parsed.amountBdtDetected) || 0;
    const statusNorm = String(parsed.transactionStatus || "").toLowerCase();
    const detectedTrx = String(parsed.transactionIdDetected || "").trim();
    const finalTrxId =
      detectedTrx || (typeof transactionId === "string" ? transactionId.trim() : "") || `BK-${screenshotHash.slice(0, 8).toUpperCase()}`;
    const finalSender =
      String(parsed.senderNumberDetected || "").trim() ||
      (typeof senderNumber === "string" ? senderNumber.trim() : "") ||
      "bKash User";

    if (!parsed.isBkashPaymentScreen) {
      res.status(422).json({
        verified: false,
        error:
          parsed.rejectionReason ||
          "The uploaded image does not appear to be a valid bKash payment confirmation screenshot.",
        verification: parsed,
      });
      return;
    }

    if (statusNorm !== "completed") {
      res.status(422).json({
        verified: false,
        error:
          parsed.rejectionReason ||
          `Screenshot shows transaction status "${statusNorm || "unclear"}". Please upload a completed bKash confirmation screenshot.`,
        verification: parsed,
      });
      return;
    }

    if (receiverNorm !== BKASH_MERCHANT_NUMBER) {
      res.status(422).json({
        verified: false,
        error: `Receiver number on screenshot (${parsed.receiverNumberDetected || "not detected"}) does not match bKash number ${BKASH_MERCHANT_NUMBER}.`,
        verification: parsed,
      });
      return;
    }

    if (detectedAmount < targetPlan.priceBdt) {
      res.status(422).json({
        verified: false,
        error: `Detected payment amount (৳${detectedAmount}) is less than the ${targetPlan.name} plan price of ৳${targetPlan.priceBdt}.`,
        verification: parsed,
      });
      return;
    }

    if (
      finalTrxId.length >= 6 &&
      current.invoices.some(
        (inv) => inv.transactionId.toUpperCase() === finalTrxId.toUpperCase()
      )
    ) {
      res.status(409).json({
        verified: false,
        error: `Transaction ID ${finalTrxId} has already been redeemed.`,
      });
      return;
    }

    const now = new Date();
    const invoice: SubscriptionInvoice = {
      id: `INV-${now.getFullYear()}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`,
      date: now.toISOString(),
      planId,
      planName: targetPlan.name,
      amountBdt: detectedAmount,
      status: "verified",
      paymentMethod: "bKash",
      bkashReceiver: BKASH_MERCHANT_NUMBER,
      bkashSender: finalSender,
      transactionId: finalTrxId,
      screenshotHash,
    };

    const updated: SubscriptionState = {
      ...current,
      planId,
      status: "active",
      cancelAtPeriodEnd: false,
      currentPeriodStart: now.toISOString(),
      currentPeriodEnd: addDaysIso(now, 30),
      billingEmail:
        typeof billingEmail === "string" && billingEmail.includes("@")
          ? billingEmail.trim()
          : current.billingEmail,
      bkashMerchantNumber: BKASH_MERCHANT_NUMBER,
      paymentMethod: {
        brand: "bKash",
        receiverNumber: BKASH_MERCHANT_NUMBER,
        senderNumber: finalSender,
        lastTrxId: finalTrxId,
      },
      invoices: [invoice, ...current.invoices].slice(0, 25),
    };

    writeSubscriptionState(updated, authUser?.id);
    res.json({
      verified: true,
      subscription: updated,
      plans: SUBSCRIPTION_PLANS,
      verification: {
        verified: true,
        receiverNumberDetected: receiverNorm,
        amountBdtDetected: detectedAmount,
        transactionIdDetected: finalTrxId,
        senderNumberDetected: finalSender,
        transactionStatus: statusNorm,
      },
    });
  } catch (error) {
    const err = error as Error & { status?: number };
    res.status(err.status || 500).json({
      verified: false,
      error: err.message || "Could not verify bKash payment screenshot.",
    });
  }
});

app.post("/api/subscription/checkout", (req, res) => {
  const { planId } = req.body || {};

  if (planId !== "free") {
    res.status(400).json({
      error: `Paid plans require bKash payment to ${BKASH_MERCHANT_NUMBER} and screenshot verification.`,
    });
    return;
  }

  const authUser = (req as AuthenticatedRequest).authUser;
  const current = readSubscriptionState(authUser?.id, authUser?.email);
  const now = new Date();
  const downgraded: SubscriptionState = {
    ...current,
    planId: "free",
    status: "active",
    cancelAtPeriodEnd: false,
    currentPeriodStart: now.toISOString(),
    currentPeriodEnd: addDaysIso(now, 30),
  };
  writeSubscriptionState(downgraded, authUser?.id);
  res.json({ subscription: downgraded, plans: SUBSCRIPTION_PLANS });
});

app.post("/api/subscription/cancel", (req, res) => {
  const immediate = Boolean(req.body?.immediate);
  const authUser = (req as AuthenticatedRequest).authUser;
  const current = readSubscriptionState(authUser?.id, authUser?.email);
  const now = new Date();

  const updated: SubscriptionState = immediate
    ? {
        ...current,
        planId: "free",
        status: "active",
        cancelAtPeriodEnd: false,
        currentPeriodStart: now.toISOString(),
        currentPeriodEnd: addDaysIso(now, 30),
      }
    : {
        ...current,
        cancelAtPeriodEnd: true,
      };

  writeSubscriptionState(updated, authUser?.id);
  res.json({ subscription: updated, plans: SUBSCRIPTION_PLANS });
});

app.post("/api/subscription/resume", (req, res) => {
  const authUser = (req as AuthenticatedRequest).authUser;
  const current = readSubscriptionState(authUser?.id, authUser?.email);
  const updated: SubscriptionState = {
    ...current,
    status: "active",
    cancelAtPeriodEnd: false,
  };
  writeSubscriptionState(updated, authUser?.id);
  res.json({ subscription: updated, plans: SUBSCRIPTION_PLANS });
});

app.get("/api/voice/default", (_req, res) => {
  res.json(DEFAULT_VOICE_PROFILE);
});

app.get("/api/voice/profiles", (_req, res) => {
  res.json(PRESET_VOICE_PROFILES);
});

async function ensurePresetPreviewFile(preset: VoiceProfile): Promise<string> {
  if (preset.referenceAudioUrl.startsWith("/assets/")) {
    const relativeAudio = preset.referenceAudioUrl.replace(/^\/+/, "");
    const staticPath = path.resolve("public", relativeAudio);
    if (fs.existsSync(staticPath)) {
      return staticPath;
    }
  }

  const cachePath = path.join(RUNTIME_UPLOADS_DIR, `preset-preview-${preset.id}.mp3`);
  if (fs.existsSync(cachePath)) {
    return cachePath;
  }

  const ttsAi = getTtsAiClient();
  const sampleText = preset.transcriptExcerpt || `Hello, this is a preview of ${preset.name}.`;
  let base64Audio: string | undefined;

  try {
    const resp = await ttsAi.models.generateContent({
      model: "gemini-3.8-flash-lite-tts",
      contents: [
        {
          role: "user",
          parts: [
            {
              text: sampleText,
              speechMetadata: { style: preset.stylePrompt },
            },
          ],
        },
      ],
      config: {
        responseModalities: ["AUDIO"],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: preset.recommendedBaseVoice },
          },
        },
      },
    });
    base64Audio = resp.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
  } catch (err) {
    const status = (err as { status?: number }).status;
    if (status === 401 || status === 403) throw err;
    const fallback = await ttsAi.models.generateContent({
      model: "gemini-3.8-flash-tts",
      contents: [
        {
          role: "user",
          parts: [
            {
              text: sampleText,
              speechMetadata: { style: preset.stylePrompt },
            },
          ],
        },
      ],
      config: {
        responseModalities: ["AUDIO"],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: preset.recommendedBaseVoice },
          },
        },
      },
    });
    base64Audio = fallback.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
  }

  if (!base64Audio) {
    throw new Error("Could not synthesize preset preview audio.");
  }

  const wavBuf = Buffer.from(base64Audio, "base64");
  const processed = await processAudioWithFfmpeg(wavBuf, {
    pace: preset.recommendedPace,
    pitchSemitones: preset.recommendedPitchSemitones,
    broadcastEq: preset.broadcastEq,
    outputFormat: resolveFfmpegBinary() ? "mp3" : "wav",
    channels: 1,
  });

  await fs.promises.writeFile(cachePath, processed.buffer);
  return cachePath;
}

function formatGeminiErrorMessage(error: unknown, fallback: string): string {
  const err = error as Error & { status?: number };
  const raw = String(err?.message || "");
  if (err?.status === 429 || raw.includes("RESOURCE_EXHAUSTED") || raw.includes("quota")) {
    return "Speech synthesis quota reached on the current Gemini API key. Wait briefly or add a billing-enabled key in Settings > Secrets.";
  }
  if (err?.status === 403 || raw.includes("PERMISSION_DENIED")) {
    return "Gemini API permission denied. Check your API key in Settings > Secrets.";
  }
  return raw || fallback;
}

app.get("/api/voice/preset-preview/:id", async (req, res) => {
  const preset = PRESET_VOICE_PROFILES.find((p) => p.id === req.params.id);
  if (!preset) {
    res.status(404).json({ error: "Voice preset not found." });
    return;
  }

  try {
    const filePath = await ensurePresetPreviewFile(preset);
    const buf = await fs.promises.readFile(filePath);
    const isWav = buf.length >= 4 && buf.subarray(0, 4).toString("ascii") === "RIFF";
    res.setHeader("Content-Type", isWav ? "audio/wav" : "audio/mpeg");
    res.setHeader("Cache-Control", "public, max-age=86400");
    res.send(buf);
  } catch (error) {
    const err = error as Error & { status?: number };
    res.status(err.status || 500).json({
      error: formatGeminiErrorMessage(error, "Could not load voice preview."),
    });
  }
});

app.post("/api/voice/analyze-preset/:id", async (req, res) => {
  const preset = PRESET_VOICE_PROFILES.find((p) => p.id === req.params.id);
  if (!preset) {
    res.status(404).json({ error: "Voice preset not found." });
    return;
  }

  const noiseReduction = req.body?.noiseReduction !== false;
  const clipPath = path.join(os.tmpdir(), `preset-clip-${crypto.randomUUID().slice(0, 8)}.mp3`);
  const denoisedPreviewName = `${preset.id}-nr.mp3`;
  const denoisedPreviewPath = path.join(RUNTIME_UPLOADS_DIR, denoisedPreviewName);

  try {
    const fullAudioPath = await ensurePresetPreviewFile(preset);
    let referenceAudioUrl = preset.referenceAudioUrl;
    let analysisTarget = fullAudioPath;
    const hasFfmpeg = Boolean(resolveFfmpegBinary());

    if (hasFfmpeg) {
      if (noiseReduction) {
        await execFfmpeg([
          "-y",
          "-i",
          fullAudioPath,
          "-vn",
          "-ac",
          "1",
          "-ar",
          "24000",
          "-af",
          REFERENCE_NOISE_REDUCTION_FILTER,
          "-b:a",
          "128k",
          denoisedPreviewPath,
        ]);
        referenceAudioUrl = `/api/runtime-media/${denoisedPreviewName}?v=${Date.now()}`;
      }

      const clipArgs = ["-y", "-i", fullAudioPath, "-t", "45", "-ac", "1", "-ar", "24000"];
      if (noiseReduction) {
        clipArgs.push("-af", REFERENCE_NOISE_REDUCTION_FILTER);
      }
      clipArgs.push("-b:a", "96k", clipPath);
      await execFfmpeg(clipArgs);
      analysisTarget = clipPath;
    }

    const analyzed = await analyzeAudioFileWithGemini(analysisTarget, {
      id: preset.id,
      sourceLabel: preset.sourceLabel,
      sourceVideoUrl: preset.sourceVideoUrl,
      referenceAudioUrl,
      durationSeconds: preset.durationSeconds,
      noiseReduced: hasFfmpeg && noiseReduction,
    });
    // Preserve preset display metadata
    res.json({
      ...analyzed,
      name: preset.name,
      language: preset.language,
      category: preset.category,
    });
  } catch (error) {
    const err = error as Error & { status?: number };
    res.status(err.status || 500).json({ error: err.message || "Failed to analyze voice." });
  } finally {
    await fs.promises.unlink(clipPath).catch(() => undefined);
  }
});

app.post("/api/voice/analyze-default", async (req, res) => {
  const noiseReduction = req.body?.noiseReduction !== false;
  const clipPath = path.join(os.tmpdir(), `default-clip-${crypto.randomUUID().slice(0, 8)}.mp3`);
  try {
    const refMp3 = path.resolve("public/assets/reference_voice.mp3");
    if (!fs.existsSync(refMp3)) {
      res.status(404).json({ error: "Reference voice audio file not found on server." });
      return;
    }

    let analysisTarget = refMp3;
    if (noiseReduction && resolveFfmpegBinary()) {
      await execFfmpeg([
        "-y",
        "-i",
        refMp3,
        "-ac",
        "1",
        "-ar",
        "24000",
        "-af",
        REFERENCE_NOISE_REDUCTION_FILTER,
        "-b:a",
        "96k",
        clipPath,
      ]);
      analysisTarget = clipPath;
    }

    const profile = await analyzeAudioFileWithGemini(analysisTarget, {
      id: DEFAULT_VOICE_PROFILE.id,
      sourceLabel: DEFAULT_VOICE_PROFILE.sourceLabel,
      sourceVideoUrl: DEFAULT_VOICE_PROFILE.sourceVideoUrl,
      referenceAudioUrl: DEFAULT_VOICE_PROFILE.referenceAudioUrl,
      durationSeconds: DEFAULT_VOICE_PROFILE.durationSeconds,
      noiseReduced: noiseReduction,
    });
    res.json(profile);
  } catch (error) {
    const err = error as Error & { status?: number };
    res.status(err.status || 500).json({ error: err.message || "Failed to analyze voice." });
  } finally {
    await fs.promises.unlink(clipPath).catch(() => undefined);
  }
});

app.post(
  "/api/voice/analyze-upload",
  express.raw({
    type: ["video/*", "audio/*", "application/octet-stream"],
    limit: "60mb",
  }),
  async (req, res) => {
    const rawBody = req.body as Buffer;
    if (!rawBody || !Buffer.isBuffer(rawBody) || rawBody.length === 0) {
      res.status(400).json({ error: "Empty media upload received." });
      return;
    }

    const authUser = (req as AuthenticatedRequest).authUser;
    const subState = readSubscriptionState(authUser?.id, authUser?.email, authUser?.role);
    const activePlan = getPlanConfig(subState.planId);
    if (authUser?.role !== "admin" && subState.customVoicesCount >= activePlan.maxCustomVoices) {
      res.status(402).json({
        error: `${activePlan.name} plan allows up to ${activePlan.maxCustomVoices} video/audio upload${activePlan.maxCustomVoices === 1 ? "" : "s"}. Upgrade via bKash (01972628525) to unlock more.`,
        upgradeRequired: true,
      });
      return;
    }

    const rawFilenameHeader = req.header("x-filename") || "uploaded_media.mp4";
    const noiseReduction = req.header("x-noise-reduction") !== "false";
    const originalFilename = decodeURIComponent(rawFilenameHeader).replace(/[^a-zA-Z0-9._-]/g, "_");
    const uploadId = crypto.randomUUID().slice(0, 12);
    const ext = path.extname(originalFilename) || ".mp4";
    const rawMediaPath = path.join(RUNTIME_UPLOADS_DIR, `${uploadId}-src${ext}`);
    const extractedMp3Path = path.join(RUNTIME_UPLOADS_DIR, `${uploadId}.mp3`);
    const analysisClipPath = path.join(RUNTIME_UPLOADS_DIR, `${uploadId}-clip.mp3`);

    try {
      await fs.promises.writeFile(rawMediaPath, rawBody);

      // Extract clean mono 24kHz MP3 for playback + waveform (with optional noise reduction)
      const extractArgs = ["-y", "-i", rawMediaPath, "-vn", "-ac", "1", "-ar", "24000"];
      if (noiseReduction) {
        extractArgs.push("-af", REFERENCE_NOISE_REDUCTION_FILTER);
      }
      extractArgs.push("-b:a", "128k", extractedMp3Path);
      await execFfmpeg(extractArgs);

      // Extract up to 45s clip for fast Gemini audio analysis
      await execFfmpeg([
        "-y",
        "-i",
        extractedMp3Path,
        "-t",
        "45",
        "-ac",
        "1",
        "-ar",
        "24000",
        "-b:a",
        "96k",
        analysisClipPath,
      ]);

      const durationSeconds = Number(
        (await probeAudioDurationSeconds(extractedMp3Path)).toFixed(1)
      );

      const isVideo = /\.(mp4|mov|webm|mkv|avi)$/i.test(originalFilename);
      const profile = await analyzeAudioFileWithGemini(analysisClipPath, {
        id: `custom-${uploadId}`,
        sourceLabel: originalFilename,
        sourceVideoUrl: isVideo ? `/api/runtime-media/${uploadId}-src${ext}` : null,
        referenceAudioUrl: `/api/runtime-media/${uploadId}.mp3`,
        durationSeconds,
        noiseReduced: noiseReduction,
      });

      const latestSub = readSubscriptionState(authUser?.id, authUser?.email);
      writeSubscriptionState(
        {
          ...latestSub,
          customVoicesCount: latestSub.customVoicesCount + 1,
        },
        authUser?.id
      );

      res.json(profile);
    } catch (error) {
      const err = error as Error & { status?: number };
      res.status(err.status || 500).json({
        error: err.message || "Could not extract and analyze audio from the uploaded file.",
      });
    } finally {
      await fs.promises.unlink(analysisClipPath).catch(() => undefined);
    }
  }
);

app.post("/api/voice/reanalyze-upload/:id", async (req, res) => {
  const rawId = req.params.id.replace(/^custom-/, "").replace(/[^a-zA-Z0-9_-]/g, "");
  if (!rawId) {
    res.status(400).json({ error: "Invalid custom voice ID." });
    return;
  }

  const noiseReduction = req.body?.noiseReduction !== false;
  const sourceLabel =
    typeof req.body?.sourceLabel === "string" && req.body.sourceLabel.trim()
      ? req.body.sourceLabel.trim()
      : `${rawId}.mp3`;

  const files = await fs.promises.readdir(RUNTIME_UPLOADS_DIR).catch(() => [] as string[]);
  const srcMatch = files.find((f) => f.startsWith(`${rawId}-src`));
  if (!srcMatch) {
    res.status(404).json({ error: "Original uploaded media file is no longer cached on server." });
    return;
  }

  const rawMediaPath = path.join(RUNTIME_UPLOADS_DIR, srcMatch);
  const extractedMp3Path = path.join(RUNTIME_UPLOADS_DIR, `${rawId}.mp3`);
  const analysisClipPath = path.join(RUNTIME_UPLOADS_DIR, `${rawId}-reclip.mp3`);

  try {
    const extractArgs = ["-y", "-i", rawMediaPath, "-vn", "-ac", "1", "-ar", "24000"];
    if (noiseReduction) {
      extractArgs.push("-af", REFERENCE_NOISE_REDUCTION_FILTER);
    }
    extractArgs.push("-b:a", "128k", extractedMp3Path);
    await execFfmpeg(extractArgs);

    await execFfmpeg([
      "-y",
      "-i",
      extractedMp3Path,
      "-t",
      "45",
      "-ac",
      "1",
      "-ar",
      "24000",
      "-b:a",
      "96k",
      analysisClipPath,
    ]);

    const durationSeconds = Number(
      (await probeAudioDurationSeconds(extractedMp3Path)).toFixed(1)
    );
    const isVideo = /\.(mp4|mov|webm|mkv|avi)$/i.test(srcMatch);

    const profile = await analyzeAudioFileWithGemini(analysisClipPath, {
      id: `custom-${rawId}`,
      sourceLabel,
      sourceVideoUrl: isVideo ? `/api/runtime-media/${srcMatch}` : null,
      referenceAudioUrl: `/api/runtime-media/${rawId}.mp3?v=${Date.now()}`,
      durationSeconds,
      noiseReduced: noiseReduction,
    });

    res.json(profile);
  } catch (error) {
    const err = error as Error & { status?: number };
    res.status(err.status || 500).json({
      error: err.message || "Failed to re-analyze uploaded reference audio.",
    });
  } finally {
    await fs.promises.unlink(analysisClipPath).catch(() => undefined);
  }
});

const ALLOWED_YOUTUBE_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "music.youtube.com",
  "youtu.be",
  "www.youtu.be",
  "youtube-nocookie.com",
  "www.youtube-nocookie.com",
]);

function extractYouTubeVideoId(rawInput: string): string | null {
  const trimmed = String(rawInput || "").trim();
  if (!trimmed || trimmed.length > 500) return null;

  const candidate = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return null;
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return null;
  }

  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_YOUTUBE_HOSTS.has(host)) {
    return null;
  }

  let videoId: string | null = null;
  if (host === "youtu.be" || host === "www.youtu.be") {
    videoId = parsed.pathname.split("/").filter(Boolean)[0] || null;
  } else if (parsed.pathname === "/watch") {
    videoId = parsed.searchParams.get("v");
  } else if (
    parsed.pathname.startsWith("/shorts/") ||
    parsed.pathname.startsWith("/embed/") ||
    parsed.pathname.startsWith("/live/") ||
    parsed.pathname.startsWith("/v/")
  ) {
    videoId = parsed.pathname.split("/").filter(Boolean)[1] || null;
  }

  if (!videoId || !/^[a-zA-Z0-9_-]{11}$/.test(videoId)) {
    return null;
  }
  return videoId;
}

app.post("/api/voice/analyze-youtube", async (req, res) => {
  try {
    const {
      youtubeUrl,
      customName = "",
      reanalyzeId = "",
    } = req.body || {};

    const videoId = extractYouTubeVideoId(youtubeUrl);
    if (!videoId) {
      res.status(400).json({
        error:
          "Please enter a valid public YouTube video or Shorts link (e.g. youtube.com/watch?v=... or youtu.be/...).",
      });
      return;
    }

    const isReanalyze =
      typeof reanalyzeId === "string" && reanalyzeId.startsWith(`yt-${videoId}`);

    const authUser = (req as AuthenticatedRequest).authUser;
    if (!isReanalyze) {
      const subState = readSubscriptionState(authUser?.id, authUser?.email, authUser?.role);
      const activePlan = getPlanConfig(subState.planId);
      if (authUser?.role !== "admin" && subState.customVoicesCount >= activePlan.maxCustomVoices) {
        res.status(402).json({
          error: `${activePlan.name} plan allows up to ${activePlan.maxCustomVoices} custom voice clone${activePlan.maxCustomVoices === 1 ? "" : "s"}. Upgrade via bKash (01972628525) to add more.`,
          upgradeRequired: true,
        });
        return;
      }
    }

    const canonicalWatchUrl = `https://www.youtube.com/watch?v=${videoId}`;
    const embedUrl = `https://www.youtube-nocookie.com/embed/${videoId}`;

    let videoTitle = "";
    let authorName = "";
    try {
      const oembedRes = await fetch(
        `https://www.youtube.com/oembed?url=${encodeURIComponent(canonicalWatchUrl)}&format=json`,
        { signal: AbortSignal.timeout(6000) }
      );
      if (oembedRes.status === 401 || oembedRes.status === 403 || oembedRes.status === 404) {
        res.status(400).json({
          error:
            "This YouTube video is private, unavailable, or does not exist. Please use a public YouTube video link.",
        });
        return;
      }
      if (oembedRes.ok) {
        const meta = (await oembedRes.json()) as { title?: string; author_name?: string };
        videoTitle = String(meta.title || "").trim();
        authorName = String(meta.author_name || "").trim();
      }
    } catch {
      // Proceed to Gemini check if oEmbed metadata lookup timed out
    }

    const ai = getAiClient();
    let response;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        response = await ai.models.generateContent({
          model: "gemini-4-hydrogen",
          contents: {
            parts: [
              {
                fileData: {
                  fileUri: canonicalWatchUrl,
                },
              },
              {
                text: [
                  "Listen carefully to the primary speaker's voice in this public YouTube video and perform a forensic vocal analysis so a TTS system can reproduce their exact speaking style, tone, cadence, and timbre.",
                  videoTitle ? `Video title: ${videoTitle}.` : "",
                  authorName ? `Channel: ${authorName}.` : "",
                  "Identify the primary spoken language (e.g. English, Hindi, Bengali, Japanese, Spanish, Urdu, Arabic, etc.).",
                  "Choose the single closest prebuilt base voice from: Puck (energetic bright young male), Fenrir (deeper bold male), Charon (calm authoritative male), Kore (clear warm female), Zephyr (bright expressive female).",
                  "Estimate recommendedPace (between 0.85 and 1.35 where 1.0 is normal conversational speed and ~1.15-1.22 is fast Shorts narration) and recommendedPitchSemitones (between -3.0 and +3.0 relative to the chosen base voice).",
                  "Estimate estimatedDurationSeconds of the video in seconds.",
                  "Write a detailed stylePrompt for Gemini Voice Design describing vocal placement, tone, speed, articulation, breath control, and inflection patterns.",
                  "Include a verbatim transcriptExcerpt of the speaker's opening 1-2 sentences.",
                ]
                  .filter(Boolean)
                  .join(" "),
              },
            ],
          },
          config: {
            responseMimeType: "application/json",
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                name: {
                  type: Type.STRING,
                  description: "Short 2-4 word voice model name based on the speaker/style.",
                },
                language: {
                  type: Type.STRING,
                  description: "Primary spoken language name (e.g. English, Hindi, Bengali, Japanese).",
                },
                recommendedBaseVoice: {
                  type: Type.STRING,
                  description: "One of: Puck, Charon, Kore, Fenrir, Zephyr",
                },
                stylePrompt: { type: Type.STRING },
                recommendedPace: { type: Type.NUMBER },
                recommendedPitchSemitones: { type: Type.NUMBER },
                broadcastEq: { type: Type.BOOLEAN },
                estimatedDurationSeconds: { type: Type.NUMBER },
                transcriptExcerpt: { type: Type.STRING },
                characteristics: {
                  type: Type.OBJECT,
                  properties: {
                    genderAge: { type: Type.STRING },
                    accent: { type: Type.STRING },
                    cadence: { type: Type.STRING },
                    timbre: { type: Type.STRING },
                    emotion: { type: Type.STRING },
                  },
                  required: ["genderAge", "accent", "cadence", "timbre", "emotion"],
                },
              },
              required: [
                "name",
                "language",
                "recommendedBaseVoice",
                "stylePrompt",
                "recommendedPace",
                "recommendedPitchSemitones",
                "broadcastEq",
                "estimatedDurationSeconds",
                "transcriptExcerpt",
                "characteristics",
              ],
            },
          },
        });
        break;
      } catch (err) {
        const status = (err as { status?: number }).status;
        if (attempt === 0 && (status === 503 || status === 429)) {
          await new Promise((r) => setTimeout(r, 1200));
          continue;
        }
        throw err;
      }
    }

    const parsed = JSON.parse((response?.text ?? "{}").trim());
    const validVoice = ALLOWED_VOICES.includes(parsed.recommendedBaseVoice)
      ? (parsed.recommendedBaseVoice as AllowedVoice)
      : "Puck";

    const cleanCustomName = typeof customName === "string" ? customName.trim().slice(0, 60) : "";
    const resolvedName =
      cleanCustomName ||
      parsed.name ||
      (authorName ? `${authorName} Voice` : "YouTube Voice Model");

    const profile: VoiceProfile = {
      id: isReanalyze ? reanalyzeId : `yt-${videoId}-${crypto.randomUUID().slice(0, 6)}`,
      name: resolvedName,
      language: String(parsed.language || "English").trim(),
      category: "Custom",
      sourceLabel: videoTitle ? `${videoTitle} (YouTube)` : `YouTube · ${videoId}`,
      sourceVideoUrl: canonicalWatchUrl,
      youtubeEmbedUrl: embedUrl,
      referenceAudioUrl: "",
      durationSeconds: Math.max(1, Number(parsed.estimatedDurationSeconds) || 30),
      sampleRate: 24000,
      recommendedBaseVoice: validVoice,
      stylePrompt: parsed.stylePrompt || DEFAULT_VOICE_PROFILE.stylePrompt,
      recommendedPace: Math.max(0.85, Math.min(1.4, Number(parsed.recommendedPace) || 1.15)),
      recommendedPitchSemitones: Math.max(
        -5,
        Math.min(5, Number(parsed.recommendedPitchSemitones) || 0)
      ),
      broadcastEq: typeof parsed.broadcastEq === "boolean" ? parsed.broadcastEq : true,
      noiseReduced: false,
      transcriptExcerpt: parsed.transcriptExcerpt || "",
      characteristics: parsed.characteristics || DEFAULT_VOICE_PROFILE.characteristics,
    };

    if (!isReanalyze) {
      const latestSub = readSubscriptionState(authUser?.id, authUser?.email);
      writeSubscriptionState(
        {
          ...latestSub,
          customVoicesCount: latestSub.customVoicesCount + 1,
        },
        authUser?.id
      );
    }

    res.json(profile);
  } catch (error) {
    const err = error as Error & { status?: number };
    res.status(err.status || 500).json({
      error:
        err.message ||
        "Could not listen to or analyze that YouTube link. Make sure the video is public and has clear speech.",
    });
  }
});

function splitTextIntoTtsChunks(text: string, maxChars = 3500): string[] {
  const trimmed = text.trim();
  if (trimmed.length <= maxChars) return [trimmed];

  const chunks: string[] = [];
  let remaining = trimmed;
  while (remaining.length > maxChars) {
    const slice = remaining.slice(0, maxChars);
    let splitIdx = Math.max(
      slice.lastIndexOf(". "),
      slice.lastIndexOf("! "),
      slice.lastIndexOf("? "),
      slice.lastIndexOf("\n")
    );
    if (splitIdx < maxChars * 0.4) {
      splitIdx = slice.lastIndexOf(" ");
    }
    if (splitIdx < 100) {
      splitIdx = maxChars;
    } else {
      splitIdx += 1;
    }
    chunks.push(remaining.slice(0, splitIdx).trim());
    remaining = remaining.slice(splitIdx).trim();
  }
  if (remaining) chunks.push(remaining);
  return chunks.filter(Boolean);
}

async function synthesizeTtsWavChunk(
  ai: GoogleGenAI,
  textChunk: string,
  chosenVoice: AllowedVoice,
  stylePrompt: string
): Promise<{ wavBuffer: Buffer; modelUsed: string }> {
  let base64Audio: string | undefined;
  let modelUsed = "gemini-3.8-flash-tts";

  try {
    const response = await ai.models.generateContent({
      model: "gemini-3.8-flash-tts",
      contents: [
        {
          role: "user",
          parts: [
            {
              text: textChunk,
              speechMetadata: {
                style: stylePrompt,
              },
            },
          ],
        },
      ],
      config: {
        responseModalities: ["AUDIO"],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: {
              voiceName: chosenVoice,
            },
          },
        },
      },
    });
    base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
  } catch (primaryErr) {
    const status = (primaryErr as { status?: number }).status;
    if (status === 401 || status === 403) {
      throw primaryErr;
    }
    modelUsed = "gemini-3.8-flash-lite-tts";
    const fallbackResponse = await ai.models.generateContent({
      model: "gemini-3.8-flash-lite-tts",
      contents: [
        {
          role: "user",
          parts: [
            {
              text: textChunk,
              speechMetadata: {
                style: stylePrompt,
              },
            },
          ],
        },
      ],
      config: {
        responseModalities: ["AUDIO"],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: {
              voiceName: chosenVoice,
            },
          },
        },
      },
    });
    base64Audio = fallbackResponse.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
  }

  if (!base64Audio) {
    const err = new Error("Speech model returned no audio data.") as Error & { status?: number };
    err.status = 502;
    throw err;
  }

  return { wavBuffer: Buffer.from(base64Audio, "base64"), modelUsed };
}

async function concatWavBuffersWithFfmpeg(wavBuffers: Buffer[]): Promise<Buffer> {
  if (wavBuffers.length === 1) return wavBuffers[0];
  const firstMeta = parseWavMeta(wavBuffers[0]);
  const pcmChunks = wavBuffers.map((buf) => {
    const meta = parseWavMeta(buf);
    return buf.subarray(meta.dataOffset, meta.dataOffset + meta.dataLength);
  });
  return buildWavBuffer(
    Buffer.concat(pcmChunks),
    firstMeta.sampleRate,
    firstMeta.channels,
    firstMeta.bitsPerSample
  );
}

app.post("/api/tts/generate", async (req, res) => {
  try {
    const {
      text,
      voiceName = "Puck",
      stylePrompt = DEFAULT_VOICE_PROFILE.stylePrompt,
      pace = 1.16,
      pitchSemitones = 1.0,
      broadcastEq = true,
      outputFormat = "wav",
      channels = "mono",
      stereo = false,
    } = req.body || {};

    if (typeof text !== "string" || !text.trim()) {
      res.status(400).json({ error: "Please enter text to generate speech." });
      return;
    }

    const cleanText = text.trim();
    const wordCount = countWords(cleanText);
    const chosenVoice: AllowedVoice = ALLOWED_VOICES.includes(voiceName) ? voiceName : "Puck";
    const fmt: AudioOutputFormat =
      outputFormat === "mp3" ? "mp3" : outputFormat === "ogg" ? "ogg" : "wav";
    const channelCount: 1 | 2 = stereo === true || channels === "stereo" ? 2 : 1;

    const authUser = (req as AuthenticatedRequest).authUser;
    const subState = readSubscriptionState(authUser?.id, authUser?.email, authUser?.role);
    const activePlan = getPlanConfig(subState.planId);

    if (
      authUser?.role !== "admin" &&
      activePlan.maxWordsPerGeneration !== null &&
      wordCount > activePlan.maxWordsPerGeneration
    ) {
      res.status(402).json({
        error: `Script has ${wordCount.toLocaleString()} words, exceeding the ${activePlan.name} plan limit of ${activePlan.maxWordsPerGeneration.toLocaleString()} words. Upgrade via bKash to unlock more.`,
        upgradeRequired: true,
      });
      return;
    }

    if (fmt === "ogg" && !activePlan.allowOgg) {
      res.status(402).json({
        error: `OGG audio export requires the Standard (৳50) or Pro (৳200) plan.`,
        upgradeRequired: true,
      });
      return;
    }

    if (channelCount === 2 && !activePlan.allowStereo) {
      res.status(402).json({
        error: `Stereo audio output requires the Standard (৳50) or Pro (৳200) plan.`,
        upgradeRequired: true,
      });
      return;
    }

    const ttsAi = getTtsAiClient();
    const resolvedStylePrompt = String(stylePrompt || DEFAULT_VOICE_PROFILE.stylePrompt);
    const textChunks = splitTextIntoTtsChunks(cleanText, 3500);
    const wavChunks: Buffer[] = [];
    let modelUsed = "gemini-3.8-flash-tts";

    for (const chunk of textChunks) {
      const synth = await synthesizeTtsWavChunk(ttsAi, chunk, chosenVoice, resolvedStylePrompt);
      wavChunks.push(synth.wavBuffer);
      modelUsed = synth.modelUsed;
    }

    const rawWav = await concatWavBuffersWithFfmpeg(wavChunks);
    const processed = await processAudioWithFfmpeg(rawWav, {
      pace: Number(pace) || 1.0,
      pitchSemitones: Number(pitchSemitones) || 0,
      broadcastEq: Boolean(broadcastEq),
      outputFormat: fmt,
      channels: channelCount,
    });

    const mimeType =
      fmt === "mp3" ? "audio/mpeg" : fmt === "ogg" ? "audio/ogg" : "audio/wav";

    const latestSub = readSubscriptionState(authUser?.id, authUser?.email);
    const nextSub: SubscriptionState = {
      ...latestSub,
      generationsUsed: latestSub.generationsUsed + 1,
      wordsGenerated: latestSub.wordsGenerated + wordCount,
    };
    writeSubscriptionState(nextSub, authUser?.id);

    res.json({
      audioBase64: processed.buffer.toString("base64"),
      mimeType,
      channels: channelCount === 2 ? "stereo" : "mono",
      durationSeconds: processed.durationSeconds,
      modelUsed,
      voiceUsed: chosenVoice,
      subscription: nextSub,
    });
  } catch (error) {
    const err = error as Error & { status?: number };
    const status = err.status || 500;
    res.status(status).json({
      error: formatGeminiErrorMessage(error, "Failed to generate speech."),
    });
  }
});

app.post("/api/audio/trim", async (req, res) => {
  const { audioBase64, mimeType = "audio/wav", startSeconds = 0, endSeconds } = req.body || {};

  if (typeof audioBase64 !== "string" || !audioBase64) {
    res.status(400).json({ error: "Missing audio data to trim." });
    return;
  }

  const start = Math.max(0, Number(startSeconds) || 0);
  const end = Number(endSeconds);
  if (!Number.isFinite(end) || end <= start + 0.1) {
    res.status(400).json({ error: "Invalid trim range: end must be greater than start." });
    return;
  }

  const ext: AudioOutputFormat =
    mimeType === "audio/mpeg" ? "mp3" : mimeType === "audio/ogg" ? "ogg" : "wav";
  const jobId = crypto.randomUUID();
  const inputPath = path.join(os.tmpdir(), `vox-trim-in-${jobId}.${ext}`);
  const outputPath = path.join(os.tmpdir(), `vox-trim-out-${jobId}.${ext}`);

  try {
    const rawBuffer = Buffer.from(audioBase64, "base64");

    if (ext === "wav" && !resolveFfmpegBinary()) {
      const trimmed = trimWavPureNode(rawBuffer, start, end);
      res.json({
        audioBase64: trimmed.buffer.toString("base64"),
        mimeType: "audio/wav",
        durationSeconds: trimmed.durationSeconds,
      });
      return;
    }

    await fs.promises.writeFile(inputPath, rawBuffer);

    const args = [
      "-y",
      "-i",
      inputPath,
      "-ss",
      start.toFixed(3),
      "-to",
      end.toFixed(3),
    ];

    if (ext === "mp3") {
      args.push("-ar", "24000", "-b:a", "192k", outputPath);
    } else if (ext === "ogg") {
      args.push("-ar", "24000", "-c:a", "libvorbis", "-q:a", "5", outputPath);
    } else {
      args.push("-ar", "24000", "-sample_fmt", "s16", outputPath);
    }

    await execFfmpeg(args);
    const outBuffer = await fs.promises.readFile(outputPath);

    let durationSeconds = Number((end - start).toFixed(2));
    if (ext === "wav") {
      durationSeconds = parseWavMeta(outBuffer).durationSeconds;
    } else {
      const probed = await probeAudioDurationSeconds(outputPath);
      if (probed > 0) {
        durationSeconds = probed;
      }
    }

    const outMime =
      ext === "mp3" ? "audio/mpeg" : ext === "ogg" ? "audio/ogg" : "audio/wav";

    res.json({
      audioBase64: outBuffer.toString("base64"),
      mimeType: outMime,
      durationSeconds,
    });
  } catch (error) {
    const err = error as Error & { status?: number };
    res.status(err.status || 500).json({
      error: err.message || "Failed to trim audio.",
    });
  } finally {
    await fs.promises.unlink(inputPath).catch(() => undefined);
    await fs.promises.unlink(outputPath).catch(() => undefined);
  }
});

app.post("/api/script/adapt", async (req, res) => {
  try {
    const { text, stylePrompt } = req.body || {};
    if (typeof text !== "string" || !text.trim()) {
      res.status(400).json({ error: "Please enter text to adapt." });
      return;
    }

    const ai = getAiClient();
    const response = await ai.models.generateContent({
      model: "gemini-4-hydrogen",
      contents: [
        "Rewrite the user's text so its phrasing, sentence length, hooks, and rhythm match the narrator style described below — ready to be spoken aloud by TTS.",
        "Keep the exact meaning and story events (and if the user wrote in Bengali/Banglish or requested a specific language, translate/adapt naturally into crisp English Shorts narration unless they explicitly kept Bengali words).",
        "You may lightly insert natural punctuation or at most 1-2 subtle vocal cues like <breath> or <gasp> only if dramatically appropriate. Return ONLY the narration script text, no quotes or commentary.",
        "",
        `Target Narrator Style: ${stylePrompt || DEFAULT_VOICE_PROFILE.stylePrompt}`,
        "",
        `User Text: ${text.trim()}`,
      ].join("\n"),
    });

    res.json({ adaptedText: (response.text ?? text).trim() });
  } catch (error) {
    const err = error as Error & { status?: number };
    res.status(err.status || 500).json({ error: err.message || "Failed to adapt script." });
  }
});

interface SubtitleCue {
  index: number;
  word: string;
  start: number;
  end: number;
}

function formatSrtTime(sec: number): string {
  const totalMs = Math.max(0, Math.round(sec * 1000));
  const hours = Math.floor(totalMs / 3600000);
  const minutes = Math.floor((totalMs % 3600000) / 60000);
  const seconds = Math.floor((totalMs % 60000) / 1000);
  const ms = totalMs % 1000;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(
    seconds
  ).padStart(2, "0")},${String(ms).padStart(3, "0")}`;
}

function formatAssTime(sec: number): string {
  const totalCs = Math.max(0, Math.round(sec * 100));
  const hours = Math.floor(totalCs / 360000);
  const minutes = Math.floor((totalCs % 360000) / 6000);
  const seconds = Math.floor((totalCs % 6000) / 100);
  const cs = totalCs % 100;
  return `${hours}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(
    2,
    "0"
  )}.${String(cs).padStart(2, "0")}`;
}

function extractSpokenWords(rawText: string, cleanPunctuation: boolean): string[] {
  const cleaned = rawText
    .replace(/<[a-zA-Z0-9_-]+>/g, " ")
    .replace(/\|([^|]+)\|/g, "$1")
    .trim();
  const rawTokens = cleaned.split(/\s+/).filter(Boolean);
  if (!cleanPunctuation) return rawTokens;
  return rawTokens
    .map((tok) => tok.replace(/^["'“”‘’(\[]+|["'“”‘’.,!?;:)\]]+$/g, ""))
    .filter(Boolean);
}

function groupCues(wordCues: SubtitleCue[], wordsPerCue: number): SubtitleCue[] {
  if (wordsPerCue <= 1) {
    return wordCues.map((c, idx) => ({ ...c, index: idx + 1 }));
  }
  const grouped: SubtitleCue[] = [];
  for (let i = 0; i < wordCues.length; i += wordsPerCue) {
    const slice = wordCues.slice(i, i + wordsPerCue);
    grouped.push({
      index: grouped.length + 1,
      word: slice.map((s) => s.word).join(" "),
      start: slice[0].start,
      end: slice[slice.length - 1].end,
    });
  }
  return grouped;
}

function buildSrt(cues: SubtitleCue[]): string {
  return cues
    .map(
      (cue) =>
        `${cue.index}\n${formatSrtTime(cue.start)} --> ${formatSrtTime(cue.end)}\n${cue.word}\n`
    )
    .join("\n");
}

function buildAss(cues: SubtitleCue[]): string {
  const header = [
    "[Script Info]",
    "Title: VoxClone Shorts Subtitles",
    "ScriptType: v4.00+",
    "WrapStyle: 0",
    "ScaledBorderAndShadow: yes",
    "PlayResX: 1080",
    "PlayResY: 1920",
    "",
    "[V4+ Styles]",
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
    "Style: ShortsPop,Arial,92,&H00FFFFFF,&H000000FF,&H00000000,&H80000000,-1,0,0,0,100,100,0,0,1,7,2,2,60,60,460,1",
    "",
    "[Events]",
    "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
  ].join("\n");

  const events = cues
    .map((cue) => {
      const safeWord = cue.word.replace(/[{}]/g, "");
      const popTag = "{\\an2\\pos(540,1420)\\t(0,65,\\fscx110\\fscy110)\\t(65,130,\\fscx100\\fscy100)}";
      return `Dialogue: 0,${formatAssTime(cue.start)},${formatAssTime(
        cue.end
      )},ShortsPop,,0,0,0,,${popTag}${safeWord}`;
    })
    .join("\n");

  return `${header}\n${events}\n`;
}

app.post("/api/subtitles/generate", async (req, res) => {
  try {
    const {
      audioBase64,
      mimeType = "audio/wav",
      text,
      durationSeconds,
      wordsPerCue = 1,
      cleanPunctuation = true,
    } = req.body || {};

    if (typeof audioBase64 !== "string" || !audioBase64) {
      res.status(400).json({ error: "Missing generated audio data for subtitle alignment." });
      return;
    }
    if (typeof text !== "string" || !text.trim()) {
      res.status(400).json({ error: "Missing script text for subtitle alignment." });
      return;
    }

    const totalDuration = Math.max(0.4, Number(durationSeconds) || 3.0);
    const spokenWords = extractSpokenWords(text, Boolean(cleanPunctuation));
    if (spokenWords.length === 0) {
      res.status(400).json({ error: "No spoken words found in script text." });
      return;
    }

    const ai = getAiClient();
    const response = await ai.models.generateContent({
      model: "gemini-4-hydrogen",
      contents: {
        parts: [
          {
            inlineData: {
              mimeType:
                mimeType === "audio/mpeg"
                  ? "audio/mp3"
                  : mimeType === "audio/ogg"
                    ? "audio/ogg"
                    : "audio/wav",
              data: audioBase64,
            },
          },
          {
            text: [
              `Align each of these exact ${spokenWords.length} spoken words to the exact timing in this ${totalDuration.toFixed(
                2
              )}s audio clip.`,
              "Return one entry per word in the exact same order, with accurate start and end timestamps in seconds (e.g. 0.08 to 0.34).",
              "Do not skip or merge words.",
              `Words list: ${JSON.stringify(spokenWords)}`,
            ].join(" "),
          },
        ],
      },
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              word: { type: Type.STRING },
              start: { type: Type.NUMBER },
              end: { type: Type.NUMBER },
            },
            required: ["word", "start", "end"],
          },
        },
      },
    });

    let alignedRaw: Array<{ word?: string; start?: number; end?: number }> = [];
    try {
      const parsed = JSON.parse((response.text ?? "[]").trim());
      if (Array.isArray(parsed)) alignedRaw = parsed;
    } catch {
      alignedRaw = [];
    }

    // Build normalized monotonic word-level cues matched to spokenWords
    const wordCues: SubtitleCue[] = [];
    const usableCount = alignedRaw.length === spokenWords.length;

    if (usableCount) {
      let cursor = 0;
      for (let i = 0; i < spokenWords.length; i++) {
        const rawStart = Number(alignedRaw[i]?.start);
        const rawEnd = Number(alignedRaw[i]?.end);
        let start = Number.isFinite(rawStart) ? Math.max(cursor, Math.min(totalDuration - 0.06, rawStart)) : cursor;
        let end = Number.isFinite(rawEnd) ? Math.max(start + 0.06, Math.min(totalDuration, rawEnd)) : start + 0.2;
        if (i === spokenWords.length - 1 && end > totalDuration) {
          end = totalDuration;
        }
        cursor = end;
        wordCues.push({
          index: i + 1,
          word: spokenWords[i],
          start: Number(start.toFixed(3)),
          end: Number(end.toFixed(3)),
        });
      }
    } else {
      // Proportional character-weighted alignment fallback if array lengths differ
      const weights = spokenWords.map((w) => Math.max(2, w.length));
      const totalWeight = weights.reduce((acc, v) => acc + v, 0);
      const leadIn = Math.min(0.06, totalDuration * 0.03);
      const activeSpan = Math.max(0.2, totalDuration - leadIn);
      let cursor = leadIn;
      for (let i = 0; i < spokenWords.length; i++) {
        const seg = (weights[i] / totalWeight) * activeSpan;
        const start = cursor;
        const end = i === spokenWords.length - 1 ? totalDuration : Math.min(totalDuration, start + seg);
        cursor = end;
        wordCues.push({
          index: i + 1,
          word: spokenWords[i],
          start: Number(start.toFixed(3)),
          end: Number(end.toFixed(3)),
        });
      }
    }

    const groupSize = Math.max(1, Math.min(4, Math.round(Number(wordsPerCue) || 1)));
    const finalCues = groupCues(wordCues, groupSize);
    const srt = buildSrt(finalCues);
    const ass = buildAss(finalCues);

    const authUser = (req as AuthenticatedRequest).authUser;
    const latestSub = readSubscriptionState(authUser?.id, authUser?.email);
    writeSubscriptionState(
      {
        ...latestSub,
        subtitleAlignmentsUsed: latestSub.subtitleAlignmentsUsed + 1,
      },
      authUser?.id
    );

    res.json({
      cues: finalCues,
      wordCues,
      srt,
      ass,
      wordsPerCue: groupSize,
    });
  } catch (error) {
    const err = error as Error & { status?: number };
    res.status(err.status || 500).json({
      error: err.message || "Failed to generate subtitles.",
    });
  }
});

async function startServer() {
  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve("dist");
    app.use(express.static(distDir));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distDir, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`VoxClone Studio server listening on http://localhost:${PORT}`);
  });
}

startServer();

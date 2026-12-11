export type AllowedVoice = "Puck" | "Charon" | "Kore" | "Fenrir" | "Zephyr";

export type AudioOutputFormat = "wav" | "mp3" | "ogg";

export type AudioChannels = "mono" | "stereo";

export interface VoiceCharacteristics {
  genderAge: string;
  accent: string;
  cadence: string;
  timbre: string;
  emotion: string;
}

export type VoiceCategory =
  | "Narrator"
  | "Cartoon"
  | "Celebrity"
  | "Politician"
  | "Famous"
  | "Custom";

export interface VoiceProfile {
  id: string;
  name: string;
  language?: string;
  category?: VoiceCategory;
  groupHeading?: string;
  sourceLabel: string;
  sourceVideoUrl: string | null;
  youtubeEmbedUrl?: string;
  referenceAudioUrl: string;
  durationSeconds: number;
  sampleRate: number;
  recommendedBaseVoice: AllowedVoice;
  stylePrompt: string;
  recommendedPace: number;
  recommendedPitchSemitones: number;
  broadcastEq: boolean;
  noiseReduced?: boolean;
  transcriptExcerpt: string;
  characteristics: VoiceCharacteristics;
}

export interface SubtitleCue {
  index: number;
  word: string;
  start: number;
  end: number;
}

export interface SubtitleBundle {
  wordCues: SubtitleCue[];
  cues: SubtitleCue[];
  srt: string;
  ass: string;
  wordsPerCue: number;
}

export interface GeneratedTake {
  id: string;
  title?: string;
  text: string;
  audioUrl: string;
  audioBase64: string;
  mimeType: "audio/wav" | "audio/mpeg" | "audio/ogg";
  channels?: AudioChannels;
  durationSeconds: number;
  voiceUsed: AllowedVoice;
  modelUsed: string;
  pace: number;
  pitchSemitones: number;
  broadcastEq: boolean;
  voiceInstruction?: string;
  aiInstructionSummary?: string;
  createdAt: string;
  subtitles?: SubtitleBundle;
}

export type BatchItemStatus = "queued" | "generating" | "aligning" | "done" | "error";

export interface BatchItem {
  id: string;
  title: string;
  text: string;
  sourceFilename: string;
  status: BatchItemStatus;
  error?: string;
  take?: GeneratedTake;
}

export interface SavedScript {
  id: string;
  title: string;
  category: string;
  text: string;
  createdAt: string;
  isStarter?: boolean;
}

export type PlanTier = "free" | "standard" | "pro";

export interface SubscriptionPlan {
  id: PlanTier;
  name: string;
  audience: string;
  priceBdt: number;
  quotaPeriod: "daily" | "monthly";
  maxWordsPerGeneration: number | null;
  maxWordsPerDay: number | null;
  maxBatchItems: number | null;
  maxCustomVoices: number;
  maxSubtitlesPerDay: number | null;
  allowOgg: boolean;
  allowStereo: boolean;
  allowNoiseReduction: boolean;
  allowSubtitles: boolean;
  features: string[];
}

export interface SubscriptionInvoice {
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

export interface BkashVerificationResult {
  verified: boolean;
  reason?: string;
  receiverNumberDetected: string;
  amountBdtDetected: number;
  transactionIdDetected: string;
  senderNumberDetected: string;
  transactionStatus: string;
}

export interface SubscriptionState {
  planId: PlanTier;
  status: "active" | "canceled";
  currentPeriodStart: string;
  currentPeriodEnd: string;
  cancelAtPeriodEnd: boolean;
  dailyResetDate: string;
  nextDailyResetAt: string;
  dailyWordsUsed: number;
  dailyGenerationsUsed: number;
  dailyBatchItemsUsed: number;
  dailySubtitlesUsed: number;
  dailyCustomVoicesUsed: number;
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

export type UserRole = "user" | "admin";

export interface AuthUser {
  id: string;
  email: string;
  username: string;
  displayName: string;
  role: UserRole;
  authProvider: "google" | "gmail_password";
  googleLinked: boolean;
  createdAt: string;
}

export interface AdminUserSummary extends AuthUser {
  planId: PlanTier;
  generationsUsed: number;
  wordsGenerated: number;
  customVoicesCount: number;
}


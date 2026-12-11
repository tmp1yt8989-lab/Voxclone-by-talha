/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useRef, useState } from "react";
import { onAuthStateChanged, signOut } from "firebase/auth";
import { Compass, CreditCard, Loader2, LogOut, Menu, ShieldCheck, Upload, User, X } from "lucide-react";
import AdminModal from "./components/AdminModal";
import AuthGate from "./components/AuthGate";
import BatchProcessor from "./components/BatchProcessor";
import LibraryPanel from "./components/LibraryPanel";
import OnboardingModal from "./components/OnboardingModal";
import ScriptStudio from "./components/ScriptStudio";
import SubscriptionModal, { BkashVerifyPayload } from "./components/SubscriptionModal";
import TakesHistory from "./components/TakesHistory";
import VoiceProfilePanel from "./components/VoiceProfilePanel";
import { auth } from "./firebase";
import {
  AllowedVoice,
  AudioOutputFormat,
  AuthUser,
  BatchItem,
  BkashVerificationResult,
  GeneratedTake,
  PlanTier,
  SavedScript,
  SubscriptionPlan,
  SubscriptionState,
  SubtitleBundle,
  VoiceProfile,
} from "./types";
import { trimTakeAudio } from "./utils/audioTrim";
import { apiFetch, setAuthToken } from "./utils/authSession";
import {
  CURATED_LIBRARY_VOICES,
  STARTER_SCRIPTS,
  loadSavedScripts,
  loadSavedTakes,
  loadSavedVoices,
  removeScriptFromLibrary,
  removeTakeFromLibrary,
  removeVoiceFromLibrary,
  saveScriptToLibrary,
  saveTakeToLibrary,
  saveVoiceToLibrary,
} from "./utils/libraryStorage";
import { DEFAULT_VOICE_PROFILE, PRESET_VOICE_PROFILES } from "./data/voicePresets";
import { rebuildSubtitleBundle, trimSubtitleBundle } from "./utils/subtitles";

const INITIAL_PROFILE: VoiceProfile = PRESET_VOICE_PROFILES[0] || DEFAULT_VOICE_PROFILE;
const INITIAL_PROFILES: VoiceProfile[] = PRESET_VOICE_PROFILES;

const INITIAL_SCRIPT =
  "এই সাতজন একসাথে হলে মানুষ শুধু একটাই কথা বলে। আমি তালহা। একা থাকলে একদম চুপ, আর বন্ধুরা পাশে থাকলে কনফিডেন্স আসমানে।";

const FALLBACK_PLANS: SubscriptionPlan[] = [
  {
    id: "free",
    name: "Free",
    audience: "Daily free quota · Auto-restores every day",
    priceBdt: 0,
    quotaPeriod: "daily",
    maxWordsPerGeneration: 300,
    maxWordsPerDay: 300,
    maxBatchItems: 5,
    maxCustomVoices: 1,
    maxSubtitlesPerDay: 5,
    allowOgg: false,
    allowStereo: false,
    allowNoiseReduction: true,
    allowSubtitles: true,
    features: [
      "Up to 300 words per day (restores daily)",
      "1 video / audio or YouTube voice clone per day",
      "Up to 5 batch scripts & 5 subtitles per day",
      "WAV & MP3 mono audio export + Noise Reduction",
      "All daily limits restore automatically next day",
    ],
  },
  {
    id: "standard",
    name: "Standard",
    audience: "For daily YouTube Shorts & Reels creators",
    priceBdt: 50,
    quotaPeriod: "monthly",
    maxWordsPerGeneration: 1000,
    maxWordsPerDay: null,
    maxBatchItems: 30,
    maxCustomVoices: 10,
    maxSubtitlesPerDay: null,
    allowOgg: true,
    allowStereo: true,
    allowNoiseReduction: true,
    allowSubtitles: true,
    features: [
      "Up to 1,000 words per script (no daily word cap)",
      "10 video / audio or YouTube clones / month",
      "Batch queue up to 30 scripts / run",
      "WAV, MP3 & OGG + Stereo output",
      "Noise Reduction + unlimited .SRT/.ASS subtitles",
    ],
  },
  {
    id: "pro",
    name: "Pro",
    audience: "For high-volume channels & long-form narration",
    priceBdt: 200,
    quotaPeriod: "monthly",
    maxWordsPerGeneration: null,
    maxWordsPerDay: null,
    maxBatchItems: null,
    maxCustomVoices: 30,
    maxSubtitlesPerDay: null,
    allowOgg: true,
    allowStereo: true,
    allowNoiseReduction: true,
    allowSubtitles: true,
    features: [
      "Unlimited words per generation",
      "30 video / audio or YouTube clones / month",
      "Unlimited batch queue scripts / run",
      "All formats (WAV, MP3, OGG) + Stereo output",
      "Full ZIP batch export + unlimited .SRT/.ASS subtitles",
    ],
  },
];

const FALLBACK_SUBSCRIPTION: SubscriptionState = {
  planId: "free",
  status: "active",
  currentPeriodStart: new Date().toISOString(),
  currentPeriodEnd: new Date(Date.now() + 86400000).toISOString(),
  cancelAtPeriodEnd: false,
  dailyResetDate: new Date().toISOString().slice(0, 10),
  nextDailyResetAt: new Date(Date.now() + 86400000).toISOString(),
  dailyWordsUsed: 0,
  dailyGenerationsUsed: 0,
  dailyBatchItemsUsed: 0,
  dailySubtitlesUsed: 0,
  dailyCustomVoicesUsed: 0,
  generationsUsed: 0,
  wordsGenerated: 0,
  subtitleAlignmentsUsed: 0,
  customVoicesCount: 0,
  billingEmail: "creator@harclone.studio",
  bkashMerchantNumber: "01972628525",
  paymentMethod: null,
  invoices: [],
};

export default function App() {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [profiles, setProfiles] = useState<VoiceProfile[]>(INITIAL_PROFILES);
  const [profile, setProfile] = useState<VoiceProfile>(INITIAL_PROFILE);
  const [scriptText, setScriptText] = useState<string>(INITIAL_SCRIPT);
  const [voiceName, setVoiceName] = useState<AllowedVoice>(INITIAL_PROFILE.recommendedBaseVoice);
  const [stylePrompt, setStylePrompt] = useState<string>(INITIAL_PROFILE.stylePrompt);
  const [voiceInstruction, setVoiceInstruction] = useState<string>("");
  const [pace, setPace] = useState<number>(INITIAL_PROFILE.recommendedPace);
  const [pitchSemitones, setPitchSemitones] = useState<number>(
    INITIAL_PROFILE.recommendedPitchSemitones
  );
  const [broadcastEq, setBroadcastEq] = useState<boolean>(INITIAL_PROFILE.broadcastEq);
  const [autoSubtitles, setAutoSubtitles] = useState<boolean>(true);
  const [outputFormat, setOutputFormat] = useState<AudioOutputFormat>("wav");
  const [isStereo, setIsStereo] = useState<boolean>(false);
  const [noiseReduction, setNoiseReduction] = useState<boolean>(true);

  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [isImportingYoutube, setIsImportingYoutube] = useState(false);
  const [youtubeError, setYoutubeError] = useState<string | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isAdapting, setIsAdapting] = useState(false);
  const [subtitleLoadingId, setSubtitleLoadingId] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [takes, setTakes] = useState<GeneratedTake[]>([]);
  const [referencePlaySignal, setReferencePlaySignal] = useState(0);

  const [studioMode, setStudioMode] = useState<"single" | "batch">("single");
  const [isGuideOpen, setIsGuideOpen] = useState(false);
  const [batchItems, setBatchItems] = useState<BatchItem[]>([]);
  const [isBatchRunning, setIsBatchRunning] = useState(false);
  const batchAbortRef = useRef(false);
  const batchItemsRef = useRef<BatchItem[]>(batchItems);
  batchItemsRef.current = batchItems;

  const [libraryScripts, setLibraryScripts] = useState<SavedScript[]>(STARTER_SCRIPTS);
  const [customLibraryVoices, setCustomLibraryVoices] = useState<VoiceProfile[]>([]);
  const [savedTakes, setSavedTakes] = useState<GeneratedTake[]>([]);

  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [authChecking, setAuthChecking] = useState<boolean>(true);
  const [isLoggingOut, setIsLoggingOut] = useState<boolean>(false);
  const [isAdminOpen, setIsAdminOpen] = useState<boolean>(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState<boolean>(false);

  const [subscription, setSubscription] = useState<SubscriptionState>(FALLBACK_SUBSCRIPTION);
  const [plans, setPlans] = useState<SubscriptionPlan[]>(FALLBACK_PLANS);
  const [isSubscriptionOpen, setIsSubscriptionOpen] = useState(false);
  const [subscriptionTab, setSubscriptionTab] = useState<"plans" | "billing">("plans");
  const [highlightedPlan, setHighlightedPlan] = useState<PlanTier | null>(null);
  const [isSubscriptionBusy, setIsSubscriptionBusy] = useState(false);
  const [subscriptionError, setSubscriptionError] = useState<string | null>(null);

  useEffect(() => {
    const canonicalUrl = `${window.location.origin}${window.location.pathname}`;
    const ogImageUrl = `${window.location.origin}/og-image.jpg`;

    const canonicalLink = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (canonicalLink) {
      canonicalLink.href = canonicalUrl;
    }

    const ogUrlMeta = document.querySelector<HTMLMetaElement>('meta[property="og:url"]');
    if (ogUrlMeta) {
      ogUrlMeta.content = canonicalUrl;
    }

    const ogImageMeta = document.querySelector<HTMLMetaElement>('meta[property="og:image"]');
    if (ogImageMeta) {
      ogImageMeta.content = ogImageUrl;
    }

    const twitterImageMeta = document.querySelector<HTMLMetaElement>('meta[name="twitter:image"]');
    if (twitterImageMeta) {
      twitterImageMeta.content = ogImageUrl;
    }

    const jsonLdEl = document.getElementById("harclone-jsonld");
    if (jsonLdEl && jsonLdEl.textContent) {
      try {
        const parsed = JSON.parse(jsonLdEl.textContent) as Record<string, unknown>;
        parsed.url = canonicalUrl;
        parsed.image = ogImageUrl;
        jsonLdEl.textContent = JSON.stringify(parsed);
      } catch {
        // Ignore malformed JSON-LD
      }
    }
  }, []);

  useEffect(() => {
    let active = true;
    let meCompleted = false;
    let currentAuthUser: AuthUser | null = null;
    let restoredFromFirebase = false;

    const tryRestoreFromFirebase = async (fbUser: { getIdToken: () => Promise<string> } | null) => {
      if (!active || !fbUser || currentAuthUser || restoredFromFirebase) return;
      restoredFromFirebase = true;
      try {
        const idToken = await fbUser.getIdToken();
        const res = await apiFetch("/api/auth/google", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ idToken, rememberMe: true }),
        });
        if (!res.ok || !active) return;
        const data = (await res.json()) as {
          authenticated?: boolean;
          user?: AuthUser;
          token?: string;
        };
        if (data.authenticated && data.user && data.token && active) {
          currentAuthUser = data.user;
          setAuthToken(data.token);
          setAuthUser(data.user);
        }
      } catch {
        // User will see sign-in gate
      } finally {
        if (active && meCompleted) {
          setAuthChecking(false);
        }
      }
    };

    const unsubscribe = onAuthStateChanged(auth, (fbUser) => {
      if (meCompleted && !currentAuthUser && fbUser) {
        void tryRestoreFromFirebase(fbUser);
      }
    });

    apiFetch("/api/auth/me")
      .then(async (res) => {
        if (!res.ok) return null;
        return (await res.json()) as { authenticated?: boolean; user?: AuthUser };
      })
      .then(async (data) => {
        if (!active) return;
        meCompleted = true;
        if (data?.authenticated && data.user) {
          currentAuthUser = data.user;
          setAuthUser(data.user);
        } else if (auth.currentUser) {
          await tryRestoreFromFirebase(auth.currentUser);
        } else {
          setAuthUser(null);
          setAuthToken(null);
        }
      })
      .catch(() => {
        if (!active) return;
        meCompleted = true;
        setAuthUser(null);
        setAuthToken(null);
      })
      .finally(() => {
        if (active) setAuthChecking(false);
      });

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  const handleAuthenticated = (user: AuthUser, token: string) => {
    setAuthToken(token);
    setAuthUser(user);
    setErrorMessage(null);
  };

  const handleSignOut = async () => {
    setIsLoggingOut(true);
    try {
      await apiFetch("/api/auth/logout", { method: "POST" });
    } catch {
      // Proceed with local sign-out
    }
    try {
      await signOut(auth);
    } catch {
      // Ignore Firebase sign-out errors
    }
    setAuthToken(null);
    setAuthUser(null);
    setSubscription(FALLBACK_SUBSCRIPTION);
    setIsLoggingOut(false);
  };

  const refreshSubscription = async () => {
    try {
      const res = await apiFetch("/api/subscription");
      if (res.status === 401) {
        setAuthToken(null);
        setAuthUser(null);
        return;
      }
      if (!res.ok) return;
      const data = (await res.json()) as {
        subscription?: SubscriptionState;
        plans?: SubscriptionPlan[];
      };
      if (data.subscription) setSubscription(data.subscription);
      if (Array.isArray(data.plans) && data.plans.length > 0) setPlans(data.plans);
    } catch {
      // Ignore background subscription refresh error
    }
  };

  useEffect(() => {
    if (!authUser) return;
    void refreshSubscription();
  }, [authUser?.id]);

  // Load persisted library items (scripts, custom voices, saved takes)
  useEffect(() => {
    if (!authUser) return;
    let active = true;
    Promise.all([loadSavedScripts(), loadSavedVoices(), loadSavedTakes()]).then(
      ([userScripts, userVoices, archivedTakes]) => {
        if (!active) return;
        if (userScripts.length > 0) {
          setLibraryScripts([
            ...userScripts,
            ...STARTER_SCRIPTS.filter((s) => !userScripts.some((u) => u.id === s.id)),
          ]);
        }
        if (userVoices.length > 0) {
          setCustomLibraryVoices(userVoices);
          setProfiles((prev) => [
            ...prev,
            ...userVoices.filter((uv) => !prev.some((p) => p.id === uv.id)),
          ]);
        }
        if (archivedTakes.length > 0) {
          setSavedTakes(archivedTakes);
        }
      }
    );
    return () => {
      active = false;
    };
  }, [authUser?.id]);

  // Sync preset voice models from server after sign-in
  useEffect(() => {
    if (!authUser) return;
    let active = true;
    apiFetch("/api/voice/profiles")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: VoiceProfile[] | null) => {
        if (!active || !Array.isArray(data) || data.length === 0) return;
        setProfiles((prev) => {
          const customOnes = prev.filter((p) => !p.id.startsWith("preset-"));
          return [...data, ...customOnes];
        });
        setProfile(data[0]);
        setVoiceName(data[0].recommendedBaseVoice);
        setStylePrompt(data[0].stylePrompt);
        setPace(data[0].recommendedPace);
        setPitchSemitones(data[0].recommendedPitchSemitones);
        setBroadcastEq(data[0].broadcastEq);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [authUser?.id]);

  const applyProfileTuning = (nextProfile: VoiceProfile) => {
    setProfile(nextProfile);
    setVoiceName(nextProfile.recommendedBaseVoice);
    setStylePrompt(nextProfile.stylePrompt);
    setPace(nextProfile.recommendedPace);
    setPitchSemitones(nextProfile.recommendedPitchSemitones);
    setBroadcastEq(nextProfile.broadcastEq);
  };

  const handleSelectProfile = (id: string) => {
    const found = profiles.find((p) => p.id === id);
    if (found) {
      applyProfileTuning(found);
      setErrorMessage(null);
    }
  };

  const handleReanalyzeActive = async () => {
    setErrorMessage(null);
    setYoutubeError(null);
    setIsAnalyzing(true);
    try {
      let res: Response;
      if (profile.id.startsWith("yt-") && profile.sourceVideoUrl) {
        res = await apiFetch("/api/voice/analyze-youtube", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            youtubeUrl: profile.sourceVideoUrl,
            customName: profile.name,
            reanalyzeId: profile.id,
          }),
        });
      } else {
        const endpoint = profile.id.startsWith("preset-")
          ? `/api/voice/analyze-preset/${encodeURIComponent(profile.id)}`
          : profile.id.startsWith("custom-")
            ? `/api/voice/reanalyze-upload/${encodeURIComponent(profile.id)}`
            : "/api/voice/analyze-default";
        res = await apiFetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            noiseReduction,
            sourceLabel: profile.sourceLabel,
          }),
        });
      }
      const data = (await res.json()) as VoiceProfile & { error?: string };
      if (!res.ok) {
        throw new Error(data.error || "Voice analysis failed.");
      }
      setProfiles((prev) => prev.map((p) => (p.id === data.id ? data : p)));
      applyProfileTuning(data);
      if (data.id.startsWith("yt-") || data.id.startsWith("custom-")) {
        setCustomLibraryVoices((prev) => prev.map((v) => (v.id === data.id ? data : v)));
        void saveVoiceToLibrary(data);
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Voice analysis failed.");
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleAnalyzeYoutube = async (
    youtubeUrl: string,
    customName?: string
  ): Promise<boolean> => {
    setErrorMessage(null);
    setYoutubeError(null);
    setIsImportingYoutube(true);
    setIsUploading(true);
    setIsAnalyzing(true);

    try {
      const res = await apiFetch("/api/voice/analyze-youtube", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ youtubeUrl, customName }),
      });
      const data = (await res.json()) as VoiceProfile & {
        error?: string;
        upgradeRequired?: boolean;
      };
      if (!res.ok) {
        if (data.upgradeRequired) {
          openSubscriptionModal("plans", subscription.planId === "free" ? "standard" : "pro");
        }
        throw new Error(data.error || "Could not analyze this YouTube video.");
      }
      setProfiles((prev) => [...prev, data]);
      setCustomLibraryVoices((prev) => [data, ...prev.filter((v) => v.id !== data.id)]);
      void saveVoiceToLibrary(data);
      applyProfileTuning(data);
      void refreshSubscription();
      return true;
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Could not extract voice from YouTube link.";
      setYoutubeError(msg);
      setErrorMessage(msg);
      return false;
    } finally {
      setIsImportingYoutube(false);
      setIsUploading(false);
      setIsAnalyzing(false);
    }
  };

  const handleFileUpload = async (file: File | undefined): Promise<boolean> => {
    if (!file) return false;
    setErrorMessage(null);
    setIsUploading(true);
    setIsAnalyzing(true);

    try {
      const res = await apiFetch("/api/voice/analyze-upload", {
        method: "POST",
        headers: {
          "Content-Type": file.type || "application/octet-stream",
          "X-Filename": encodeURIComponent(file.name),
          "X-Noise-Reduction": noiseReduction ? "true" : "false",
        },
        body: file,
      });
      const data = (await res.json()) as VoiceProfile & {
        error?: string;
        upgradeRequired?: boolean;
      };
      if (!res.ok) {
        if (data.upgradeRequired) {
          openSubscriptionModal("plans", subscription.planId === "free" ? "standard" : "pro");
        }
        throw new Error(data.error || "Failed to extract and analyze uploaded voice.");
      }
      setProfiles((prev) => [...prev, data]);
      setCustomLibraryVoices((prev) => [data, ...prev.filter((v) => v.id !== data.id)]);
      void saveVoiceToLibrary(data);
      applyProfileTuning(data);
      void refreshSubscription();
      return true;
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Could not process uploaded media file."
      );
      return false;
    } finally {
      setIsUploading(false);
      setIsAnalyzing(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleApplyProfileToStudio = () => {
    setVoiceName(profile.recommendedBaseVoice);
    setPace(profile.recommendedPace);
    setPitchSemitones(profile.recommendedPitchSemitones);
    setBroadcastEq(profile.broadcastEq);
    setStudioMode("single");
    setErrorMessage(null);
  };

  const handleResetProfile = () => {
    applyProfileTuning(profiles[0] || INITIAL_PROFILE);
    setErrorMessage(null);
  };

  const handleResetTuning = () => {
    setVoiceName(profile.recommendedBaseVoice);
    setStylePrompt(profile.stylePrompt);
    setPace(profile.recommendedPace);
    setPitchSemitones(profile.recommendedPitchSemitones);
    setBroadcastEq(profile.broadcastEq);
  };

  const handleAdaptScript = async () => {
    if (!scriptText.trim()) return;
    setErrorMessage(null);
    setIsAdapting(true);
    try {
      const res = await apiFetch("/api/script/adapt", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: scriptText,
          stylePrompt,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to adapt script pacing.");
      }
      if (data.adaptedText) {
        setScriptText(data.adaptedText);
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Failed to adapt script.");
    } finally {
      setIsAdapting(false);
    }
  };

  const handleGenerate = async (): Promise<boolean> => {
    if (!scriptText.trim()) return false;
    setErrorMessage(null);
    setIsGenerating(true);
    try {
      const res = await apiFetch("/api/tts/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: scriptText,
          voiceName,
          stylePrompt,
          voiceInstruction: voiceInstruction.trim() || undefined,
          pace,
          pitchSemitones,
          broadcastEq,
          outputFormat,
          channels: isStereo ? "stereo" : "mono",
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (data.upgradeRequired) {
          openSubscriptionModal("plans", subscription.planId === "free" ? "standard" : "pro");
        }
        throw new Error(data.error || "Audio generation failed.");
      }

      if (data.subscription) {
        setSubscription(data.subscription);
      } else {
        void refreshSubscription();
      }

      const byteChars = atob(data.audioBase64);
      const byteArray = new Uint8Array(byteChars.length);
      for (let i = 0; i < byteChars.length; i++) {
        byteArray[i] = byteChars.charCodeAt(i);
      }
      const blob = new Blob([byteArray], { type: data.mimeType });
      const audioUrl = URL.createObjectURL(blob);

      const takeId = crypto.randomUUID();
      const newTake: GeneratedTake = {
        id: takeId,
        text: scriptText.trim(),
        audioUrl,
        audioBase64: data.audioBase64,
        mimeType: data.mimeType,
        channels: data.channels || (isStereo ? "stereo" : "mono"),
        durationSeconds: Number(data.durationSeconds) || 0,
        voiceUsed: data.voiceUsed || voiceName,
        modelUsed: data.modelUsed || "gemini-3.8-flash-tts",
        pace: typeof data.paceUsed === "number" ? data.paceUsed : pace,
        pitchSemitones: typeof data.pitchUsed === "number" ? data.pitchUsed : pitchSemitones,
        broadcastEq: typeof data.broadcastEqUsed === "boolean" ? data.broadcastEqUsed : broadcastEq,
        voiceInstruction: voiceInstruction.trim() || undefined,
        aiInstructionSummary:
          typeof data.aiInstructionSummary === "string" && data.aiInstructionSummary
            ? data.aiInstructionSummary
            : undefined,
        createdAt: new Date().toISOString(),
      };

      setTakes((prev) => [newTake, ...prev]);

      if (autoSubtitles) {
        void generateSubtitlesForTake(newTake);
      }
      return true;
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Audio generation failed.");
      return false;
    } finally {
      setIsGenerating(false);
    }
  };

  const generateSubtitlesForTake = async (take: GeneratedTake) => {
    setSubtitleLoadingId(take.id);
    setErrorMessage(null);
    try {
      const res = await apiFetch("/api/subtitles/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          audioBase64: take.audioBase64,
          mimeType: take.mimeType,
          text: take.text,
          durationSeconds: take.durationSeconds,
          wordsPerCue: 1,
          cleanPunctuation: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to generate subtitles.");
      }

      const bundle: SubtitleBundle = {
        wordCues: data.wordCues,
        cues: data.cues,
        srt: data.srt,
        ass: data.ass,
        wordsPerCue: data.wordsPerCue || 1,
      };

      setTakes((prev) =>
        prev.map((t) => (t.id === take.id ? { ...t, subtitles: bundle } : t))
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Failed to generate subtitles.");
    } finally {
      setSubtitleLoadingId((current) => (current === take.id ? null : current));
    }
  };

  const handleGenerateSubtitlesById = (takeId: string) => {
    const target = takes.find((t) => t.id === takeId);
    if (target) {
      void generateSubtitlesForTake(target);
    }
  };

  const handleChangeWordsPerCue = (takeId: string, wordsPerCue: number) => {
    setTakes((prev) =>
      prev.map((t) => {
        if (t.id !== takeId || !t.subtitles) return t;
        return {
          ...t,
          subtitles: rebuildSubtitleBundle(t.subtitles.wordCues, wordsPerCue),
        };
      })
    );
  };

  const handleDeleteTake = (id: string) => {
    setTakes((prev) => {
      const target = prev.find((t) => t.id === id);
      if (target) {
        URL.revokeObjectURL(target.audioUrl);
      }
      return prev.filter((t) => t.id !== id);
    });
  };

  const handleApplyTrimTake = async (
    takeId: string,
    startSeconds: number,
    endSeconds: number
  ) => {
    const target = takes.find((t) => t.id === takeId);
    if (!target) return;

    const trimmed = await trimTakeAudio(target, startSeconds, endSeconds);
    const nextAudioUrl = URL.createObjectURL(trimmed.blob);

    URL.revokeObjectURL(target.audioUrl);

    setTakes((prev) =>
      prev.map((t) => {
        if (t.id !== takeId) return t;
        return {
          ...t,
          audioUrl: nextAudioUrl,
          audioBase64: trimmed.base64,
          mimeType: trimmed.mimeType,
          durationSeconds: trimmed.durationSeconds,
          subtitles: t.subtitles
            ? trimSubtitleBundle(t.subtitles, startSeconds, endSeconds)
            : undefined,
        };
      })
    );
  };

  const synthesizeTake = async (
    text: string,
    title?: string
  ): Promise<GeneratedTake> => {
    const res = await apiFetch("/api/tts/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text,
        voiceName,
        stylePrompt,
        voiceInstruction: voiceInstruction.trim() || undefined,
        pace,
        pitchSemitones,
        broadcastEq,
        outputFormat,
        channels: isStereo ? "stereo" : "mono",
        isBatch: true,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      if (data.upgradeRequired) {
        openSubscriptionModal("plans", subscription.planId === "free" ? "standard" : "pro");
      }
      throw new Error(data.error || "Audio generation failed.");
    }

    if (data.subscription) {
      setSubscription(data.subscription);
    }

    const byteChars = atob(data.audioBase64);
    const byteArray = new Uint8Array(byteChars.length);
    for (let i = 0; i < byteChars.length; i++) {
      byteArray[i] = byteChars.charCodeAt(i);
    }
    const blob = new Blob([byteArray], { type: data.mimeType });
    const audioUrl = URL.createObjectURL(blob);

    return {
      id: crypto.randomUUID(),
      title,
      text: text.trim(),
      audioUrl,
      audioBase64: data.audioBase64,
      mimeType: data.mimeType,
      channels: data.channels || (isStereo ? "stereo" : "mono"),
      durationSeconds: Number(data.durationSeconds) || 0,
      voiceUsed: data.voiceUsed || voiceName,
      modelUsed: data.modelUsed || "gemini-3.8-flash-tts",
      pace: typeof data.paceUsed === "number" ? data.paceUsed : pace,
      pitchSemitones: typeof data.pitchUsed === "number" ? data.pitchUsed : pitchSemitones,
      broadcastEq: typeof data.broadcastEqUsed === "boolean" ? data.broadcastEqUsed : broadcastEq,
      voiceInstruction: voiceInstruction.trim() || undefined,
      aiInstructionSummary:
        typeof data.aiInstructionSummary === "string" && data.aiInstructionSummary
          ? data.aiInstructionSummary
          : undefined,
      createdAt: new Date().toISOString(),
    };
  };

  const alignSubtitles = async (take: GeneratedTake): Promise<SubtitleBundle> => {
    const res = await apiFetch("/api/subtitles/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        audioBase64: take.audioBase64,
        mimeType: take.mimeType,
        text: take.text,
        durationSeconds: take.durationSeconds,
        wordsPerCue: 1,
        cleanPunctuation: true,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || "Failed to generate subtitles.");
    }
    return {
      wordCues: data.wordCues,
      cues: data.cues,
      srt: data.srt,
      ass: data.ass,
      wordsPerCue: data.wordsPerCue || 1,
    };
  };

  const handleAddBatchItems = (
    entries: Array<{ title: string; text: string; sourceFilename: string }>
  ) => {
    const mapped: BatchItem[] = entries.map((entry) => ({
      id: crypto.randomUUID(),
      title: entry.title,
      text: entry.text,
      sourceFilename: entry.sourceFilename,
      status: "queued",
    }));
    setBatchItems((prev) => [...prev, ...mapped]);
  };

  const handleUpdateBatchItem = (id: string, patch: Partial<BatchItem>) => {
    setBatchItems((prev) =>
      prev.map((item) => (item.id === id ? { ...item, ...patch } : item))
    );
  };

  const handleRemoveBatchItem = (id: string) => {
    setBatchItems((prev) => prev.filter((item) => item.id !== id));
  };

  const handleClearAllBatch = () => {
    setBatchItems([]);
  };

  const handleClearDoneBatch = () => {
    setBatchItems((prev) => prev.filter((item) => item.status !== "done"));
  };

  const processBatchIds = async (targetIds: string[]) => {
    if (targetIds.length === 0) return;
    batchAbortRef.current = false;
    setIsBatchRunning(true);
    setErrorMessage(null);

    for (const id of targetIds) {
      if (batchAbortRef.current) break;

      const latest = batchItemsRef.current.find((item) => item.id === id);
      if (!latest) continue;

      if (!latest.text.trim()) {
        handleUpdateBatchItem(id, {
          status: "error",
          error: "Script text is empty.",
        });
        continue;
      }

      try {
        handleUpdateBatchItem(id, { status: "generating", error: undefined });
        let take = await synthesizeTake(latest.text, latest.title);

        if (autoSubtitles && !batchAbortRef.current) {
          handleUpdateBatchItem(id, { status: "aligning" });
          try {
            const subtitles = await alignSubtitles(take);
            take = { ...take, subtitles };
          } catch {
            // Keep generated audio even if subtitle alignment fails
          }
        }

        handleUpdateBatchItem(id, { status: "done", take, error: undefined });
        setTakes((prev) => [take, ...prev]);
      } catch (err) {
        handleUpdateBatchItem(id, {
          status: "error",
          error: err instanceof Error ? err.message : "Generation failed.",
        });
      }
    }

    setIsBatchRunning(false);
  };

  const handleStartBatch = (includeFailed = true) => {
    const targetIds = batchItemsRef.current
      .filter(
        (item) =>
          item.status === "queued" || (includeFailed && item.status === "error")
      )
      .map((item) => item.id);
    void processBatchIds(targetIds);
  };

  const handleRetryBatchItem = (id: string) => {
    void processBatchIds([id]);
  };

  const handleStopBatch = () => {
    batchAbortRef.current = true;
  };

  const handleSaveCurrentScriptToLibrary = () => {
    const clean = scriptText.trim();
    if (!clean) return;
    const words = clean.split(/\s+/);
    const title = words.slice(0, 5).join(" ") + (words.length > 5 ? "..." : "");
    const item: SavedScript = {
      id: `script-${crypto.randomUUID().slice(0, 8)}`,
      title,
      category: "Saved",
      text: clean,
      createdAt: new Date().toISOString(),
    };
    setLibraryScripts((prev) => [item, ...prev]);
    void saveScriptToLibrary(item);
  };

  const handleCreateLibraryScript = (title: string, category: string, text: string) => {
    const item: SavedScript = {
      id: `script-${crypto.randomUUID().slice(0, 8)}`,
      title,
      category,
      text,
      createdAt: new Date().toISOString(),
    };
    setLibraryScripts((prev) => [item, ...prev]);
    void saveScriptToLibrary(item);
  };

  const handleDeleteLibraryScript = (id: string) => {
    setLibraryScripts((prev) => prev.filter((s) => s.id !== id));
    void removeScriptFromLibrary(id);
  };

  const handleLoadLibraryScript = (text: string) => {
    setScriptText(text);
    setStudioMode("single");
    document.getElementById("script-studio")?.scrollIntoView({ behavior: "smooth" });
  };

  const handleAddLibraryScriptToBatch = (title: string, text: string) => {
    handleAddBatchItems([{ title, text, sourceFilename: "library" }]);
    setStudioMode("batch");
    document.getElementById("script-studio")?.scrollIntoView({ behavior: "smooth" });
  };

  const handleSelectLibraryVoice = (selected: VoiceProfile) => {
    setProfiles((prev) =>
      prev.some((p) => p.id === selected.id) ? prev : [...prev, selected]
    );
    applyProfileTuning(selected);
    setErrorMessage(null);
  };

  const handleSaveCurrentTuningAsVoice = (name: string) => {
    const customVoice: VoiceProfile = {
      ...profile,
      id: `custom-lib-${crypto.randomUUID().slice(0, 8)}`,
      name,
      sourceLabel: `Saved from ${profile.name}`,
      recommendedBaseVoice: voiceName,
      stylePrompt,
      recommendedPace: pace,
      recommendedPitchSemitones: pitchSemitones,
      broadcastEq,
    };
    setCustomLibraryVoices((prev) => [customVoice, ...prev]);
    setProfiles((prev) => [...prev, customVoice]);
    applyProfileTuning(customVoice);
    void saveVoiceToLibrary(customVoice);
  };

  const createAudioBlobUrl = (base64: string, mimeType: string) => {
    const byteChars = atob(base64);
    const byteArray = new Uint8Array(byteChars.length);
    for (let i = 0; i < byteChars.length; i++) {
      byteArray[i] = byteChars.charCodeAt(i);
    }
    return URL.createObjectURL(new Blob([byteArray], { type: mimeType }));
  };

  const handleDeleteLibraryVoice = (id: string) => {
    setCustomLibraryVoices((prev) => prev.filter((v) => v.id !== id));
    setProfiles((prev) => {
      const next = prev.filter((p) => p.id !== id);
      if (profile.id === id && next[0]) {
        applyProfileTuning(next[0]);
      }
      return next;
    });
    void removeVoiceFromLibrary(id);
  };

  const handleSaveTakeToLibrary = (take: GeneratedTake) => {
    if (savedTakes.some((t) => t.id === take.id)) return;
    const archivedTake: GeneratedTake = {
      ...take,
      audioUrl: createAudioBlobUrl(take.audioBase64, take.mimeType),
    };
    setSavedTakes((prev) => [archivedTake, ...prev]);
    void saveTakeToLibrary(archivedTake);
  };

  const handleRestoreTakeToSession = (take: GeneratedTake) => {
    setTakes((prev) => {
      if (prev.some((t) => t.id === take.id)) return prev;
      const restoredTake: GeneratedTake = {
        ...take,
        audioUrl: createAudioBlobUrl(take.audioBase64, take.mimeType),
      };
      return [restoredTake, ...prev];
    });
    document.getElementById("takes-history")?.scrollIntoView({ behavior: "smooth" });
  };

  const handleDeleteSavedTake = (id: string) => {
    setSavedTakes((prev) => {
      const target = prev.find((t) => t.id === id);
      if (target?.audioUrl) {
        URL.revokeObjectURL(target.audioUrl);
      }
      return prev.filter((t) => t.id !== id);
    });
    void removeTakeFromLibrary(id);
  };

  const libraryVoices = [
    ...profiles,
    ...customLibraryVoices.filter((cv) => !profiles.some((p) => p.id === cv.id)),
    ...CURATED_LIBRARY_VOICES.filter((lv) => !profiles.some((p) => p.id === lv.id)),
  ];

  const savedTakeIds = new Set(savedTakes.map((t) => t.id));

  const activePlan =
    plans.find((p) => p.id === subscription.planId) || plans[0] || FALLBACK_PLANS[0];

  function openSubscriptionModal(
    initialTab: "plans" | "billing" = "plans",
    highlight: PlanTier | null = null
  ) {
    setSubscriptionError(null);
    setSubscriptionTab(initialTab);
    setHighlightedPlan(highlight);
    setIsSubscriptionOpen(true);
  }

  const syncFormatEntitlements = (nextSub: SubscriptionState, nextPlans: SubscriptionPlan[]) => {
    const p = nextPlans.find((item) => item.id === nextSub.planId) || nextPlans[0];
    if (!p) return;
    if (!p.allowOgg && outputFormat === "ogg") {
      setOutputFormat("wav");
    }
    if (!p.allowStereo && isStereo) {
      setIsStereo(false);
    }
  };

  const handleVerifyBkash = async (
    payload: BkashVerifyPayload
  ): Promise<BkashVerificationResult | null> => {
    setSubscriptionError(null);
    setIsSubscriptionBusy(true);
    try {
      const res = await apiFetch("/api/subscription/bkash-verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok || !data.verified) {
        throw new Error(data.error || "bKash screenshot verification failed.");
      }
      if (data.subscription) setSubscription(data.subscription);
      if (Array.isArray(data.plans)) setPlans(data.plans);
      if (data.subscription && Array.isArray(data.plans)) {
        syncFormatEntitlements(data.subscription, data.plans);
      }
      setErrorMessage(null);
      return data.verification || {
        verified: true,
        receiverNumberDetected: "01972628525",
        amountBdtDetected: 0,
        transactionIdDetected: "",
        senderNumberDetected: "",
        transactionStatus: "completed",
      };
    } catch (err) {
      setSubscriptionError(
        err instanceof Error ? err.message : "Could not verify bKash payment screenshot."
      );
      return null;
    } finally {
      setIsSubscriptionBusy(false);
    }
  };

  const handleSwitchToFree = async (): Promise<boolean> => {
    setSubscriptionError(null);
    setIsSubscriptionBusy(true);
    try {
      const res = await apiFetch("/api/subscription/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ planId: "free" }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to switch to Free plan.");
      }
      if (data.subscription) setSubscription(data.subscription);
      if (Array.isArray(data.plans)) setPlans(data.plans);
      if (data.subscription && Array.isArray(data.plans)) {
        syncFormatEntitlements(data.subscription, data.plans);
      }
      setErrorMessage(null);
      return true;
    } catch (err) {
      setSubscriptionError(
        err instanceof Error ? err.message : "Could not switch plan."
      );
      return false;
    } finally {
      setIsSubscriptionBusy(false);
    }
  };

  const handleCancelSubscription = async (immediate: boolean) => {
    setSubscriptionError(null);
    setIsSubscriptionBusy(true);
    try {
      const res = await apiFetch("/api/subscription/cancel", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ immediate }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Could not cancel subscription.");
      }
      if (data.subscription) setSubscription(data.subscription);
      if (Array.isArray(data.plans)) setPlans(data.plans);
      if (data.subscription && Array.isArray(data.plans)) {
        syncFormatEntitlements(data.subscription, data.plans);
      }
    } catch (err) {
      setSubscriptionError(
        err instanceof Error ? err.message : "Could not cancel subscription."
      );
    } finally {
      setIsSubscriptionBusy(false);
    }
  };

  const handleResumeSubscription = async () => {
    setSubscriptionError(null);
    setIsSubscriptionBusy(true);
    try {
      const res = await apiFetch("/api/subscription/resume", { method: "POST" });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Could not resume subscription.");
      }
      if (data.subscription) setSubscription(data.subscription);
      if (Array.isArray(data.plans)) setPlans(data.plans);
    } catch (err) {
      setSubscriptionError(
        err instanceof Error ? err.message : "Could not resume subscription."
      );
    } finally {
      setIsSubscriptionBusy(false);
    }
  };

  if (authChecking) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center">
        <div className="inline-flex items-center gap-2.5 rounded-xl border border-slate-200 bg-white px-5 py-3 text-sm font-medium text-slate-600 shadow-xs">
          <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
          <span>Loading Harclone Studio...</span>
        </div>
      </div>
    );
  }

  if (!authUser) {
    return <AuthGate onAuthenticated={handleAuthenticated} />;
  }

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-900 flex flex-col">
      {/* Top Bar Contract: clean single row on all viewports + mobile/tablet menu drawer */}
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur-xs">
        <div className="mx-auto flex max-w-[1360px] items-center justify-between gap-3 sm:gap-6 xl:gap-8 px-3.5 sm:px-6 py-2.5 sm:py-3.5">
          <a
            href="#top"
            className="inline-flex items-baseline gap-2 whitespace-nowrap shrink-0 min-w-0"
          >
            <span className="font-display text-base sm:text-lg font-bold tracking-tight text-slate-900">
              Harclone Studio
            </span>
            <span className="hidden xl:inline text-[11px] font-medium text-slate-400 select-none">
              · Tashfiq Ahsan Talha
            </span>
          </a>

          <nav className="hidden xl:flex items-center gap-7 text-sm font-medium text-slate-600">
            <a
              href="#voice-profile"
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              Voice Profile
            </a>
            <a
              href="#script-studio"
              onClick={() => setStudioMode("single")}
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              Script Studio
            </a>
            <a
              href="#script-studio"
              onClick={() => setStudioMode("batch")}
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              Batch Queue
            </a>
            <a
              href="#takes-history"
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              Generated Takes
            </a>
            <a
              href="#library"
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              Library
            </a>
          </nav>

          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            <input
              ref={fileInputRef}
              type="file"
              accept="video/*,audio/*"
              className="hidden"
              onChange={(e) => handleFileUpload(e.target.files?.[0])}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={isUploading}
              className="inline-flex min-h-[38px] items-center gap-1.5 sm:gap-2 rounded-lg bg-slate-900 px-3 sm:px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Upload className="h-3.5 w-3.5 shrink-0" />
              <span className="sm:hidden">{isUploading ? "Extracting..." : "Upload"}</span>
              <span className="hidden sm:inline">
                {isUploading ? "Extracting Voice..." : "Upload Video / Audio"}
              </span>
            </button>

            {authUser.role === "admin" && (
              <button
                type="button"
                onClick={() => setIsAdminOpen(true)}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-xs font-semibold text-amber-800 transition-colors hover:bg-amber-100 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <ShieldCheck className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                <span className="hidden sm:inline">Admin</span>
              </button>
            )}

            <div
              title={authUser.email}
              className="hidden lg:inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 whitespace-nowrap shrink-0"
            >
              <User className="h-3.5 w-3.5 text-slate-500" />
              <span className="max-w-[120px] truncate">@{authUser.username}</span>
              {authUser.role === "admin" && (
                <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                  Admin
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={handleSignOut}
              disabled={isLoggingOut}
              title="Sign out"
              className="hidden xl:inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Sign Out</span>
            </button>

            <button
              type="button"
              onClick={() => setIsMobileMenuOpen((v) => !v)}
              aria-expanded={isMobileMenuOpen}
              aria-label={isMobileMenuOpen ? "Close navigation menu" : "Open navigation menu"}
              className="xl:hidden inline-flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900 cursor-pointer"
            >
              {isMobileMenuOpen ? <X className="h-4.5 w-4.5" /> : <Menu className="h-4.5 w-4.5" />}
            </button>
          </div>
        </div>

        {/* Mobile & Tablet Navigation Drawer */}
        {isMobileMenuOpen && (
          <div className="xl:hidden border-t border-slate-200 bg-white px-4 py-3.5 shadow-sm">
            <div className="mx-auto max-w-[1360px] flex flex-col gap-3">
              <div className="flex items-center justify-between gap-3 rounded-lg bg-slate-50 px-3 py-2.5 text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <User className="h-4 w-4 text-slate-500 shrink-0" />
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900 truncate">
                      @{authUser.username}
                      {authUser.role === "admin" && (
                        <span className="ml-1.5 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                          Admin
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-500 truncate">{authUser.email}</div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setIsMobileMenuOpen(false);
                    void handleSignOut();
                  }}
                  disabled={isLoggingOut}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 shrink-0 cursor-pointer"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>Sign Out</span>
                </button>
              </div>

              <nav className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs font-medium text-slate-700">
                <a
                  href="#voice-profile"
                  onClick={() => setIsMobileMenuOpen(false)}
                  className="flex min-h-[40px] items-center justify-center rounded-lg border border-slate-200 bg-white px-3 py-2 hover:bg-slate-50 whitespace-nowrap"
                >
                  Voice Profile
                </a>
                <a
                  href="#script-studio"
                  onClick={() => {
                    setStudioMode("single");
                    setIsMobileMenuOpen(false);
                  }}
                  className="flex min-h-[40px] items-center justify-center rounded-lg border border-slate-200 bg-white px-3 py-2 hover:bg-slate-50 whitespace-nowrap"
                >
                  Script Studio
                </a>
                <a
                  href="#script-studio"
                  onClick={() => {
                    setStudioMode("batch");
                    setIsMobileMenuOpen(false);
                  }}
                  className="flex min-h-[40px] items-center justify-center rounded-lg border border-slate-200 bg-white px-3 py-2 hover:bg-slate-50 whitespace-nowrap"
                >
                  Batch Queue
                </a>
                <a
                  href="#takes-history"
                  onClick={() => setIsMobileMenuOpen(false)}
                  className="flex min-h-[40px] items-center justify-center rounded-lg border border-slate-200 bg-white px-3 py-2 hover:bg-slate-50 whitespace-nowrap"
                >
                  Takes ({takes.length})
                </a>
                <a
                  href="#library"
                  onClick={() => setIsMobileMenuOpen(false)}
                  className="col-span-2 sm:col-span-1 flex min-h-[40px] items-center justify-center rounded-lg border border-slate-200 bg-white px-3 py-2 hover:bg-slate-50 whitespace-nowrap"
                >
                  Library
                </a>
              </nav>
            </div>
          </div>
        )}
      </header>

      {/* Main Studio Workspace */}
      <main id="top" className="mx-auto w-full max-w-[1360px] flex-1 px-3.5 sm:px-6 py-5 sm:py-8">
        <div className="mb-5 sm:mb-7 flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div className="max-w-2xl">
            <h1
              className="font-display text-xl sm:text-2xl md:text-[28px] font-bold tracking-tight text-slate-900"
              style={{ textWrap: "balance" }}
            >
              Voice Style Extraction &amp; Narration Studio
            </h1>
            <p className="mt-1 sm:mt-1.5 text-xs sm:text-sm leading-relaxed text-slate-500">
              Extract a narrator’s vocal profile from any video or audio clip, then generate matching
              narration and word-level Shorts subtitles.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:gap-2.5 self-start lg:self-end w-full lg:w-auto shrink-0">
            <button
              type="button"
              onClick={() =>
                openSubscriptionModal(
                  subscription.planId === "free" ? "plans" : "billing"
                )
              }
              className="inline-flex min-h-[40px] max-w-full flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-slate-200 bg-white px-3 sm:px-3.5 py-2 text-left text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900 cursor-pointer"
            >
              <CreditCard className="h-3.5 w-3.5 text-[#E2136E] shrink-0" />
              <span className="font-semibold text-slate-900">{activePlan.name}</span>
              <span className="text-slate-300" aria-hidden="true">·</span>
              <span className="font-mono-num text-slate-500">
                {activePlan.quotaPeriod === "daily" && activePlan.maxWordsPerDay !== null
                  ? `${subscription.dailyWordsUsed}/${activePlan.maxWordsPerDay}w today`
                  : activePlan.maxWordsPerGeneration === null
                    ? "Unlimited words"
                    : `${activePlan.maxWordsPerGeneration}w/gen`}
              </span>
              <span className="text-slate-300" aria-hidden="true">·</span>
              <span className="font-mono-num text-slate-500">
                {activePlan.quotaPeriod === "daily"
                  ? `${subscription.dailyCustomVoicesUsed}/${activePlan.maxCustomVoices} upload/day`
                  : `${subscription.customVoicesCount}/${activePlan.maxCustomVoices} uploads`}
              </span>
              {activePlan.quotaPeriod === "daily" && (
                <>
                  <span className="hidden sm:inline text-slate-300" aria-hidden="true">·</span>
                  <span className="hidden sm:inline text-emerald-700 font-medium">Resets daily</span>
                </>
              )}
              {subscription.planId !== "pro" && (
                <>
                  <span className="text-slate-300" aria-hidden="true">·</span>
                  <span className="font-semibold text-[#B80D58]">Upgrade</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                setErrorMessage(null);
                setIsGuideOpen(true);
              }}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 sm:px-4 py-2 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Compass className="h-3.5 w-3.5 text-blue-600" />
              Guided Setup
            </button>
          </div>
        </div>

        {/* Mobile & Tablet Section Jump Strip */}
        <div className="xl:hidden mb-5 -mx-3.5 px-3.5 sm:mx-0 sm:px-0 flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
          <a
            href="#voice-profile"
            className="inline-flex min-h-[36px] items-center rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            Voice Models
          </a>
          <a
            href="#script-studio"
            onClick={() => setStudioMode("single")}
            className="inline-flex min-h-[36px] items-center rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            Script Studio
          </a>
          <a
            href="#script-studio"
            onClick={() => setStudioMode("batch")}
            className="inline-flex min-h-[36px] items-center rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            Batch ({batchItems.length})
          </a>
          <a
            href="#takes-history"
            className="inline-flex min-h-[36px] items-center rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            Takes ({takes.length})
          </a>
          <a
            href="#library"
            className="inline-flex min-h-[36px] items-center rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            Library
          </a>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-[340px_1fr] xl:grid-cols-[360px_1fr] gap-5 sm:gap-7 items-start">
          <VoiceProfilePanel
            profiles={profiles}
            profile={profile}
            isAnalyzing={isAnalyzing}
            isImportingYoutube={isImportingYoutube}
            youtubeError={youtubeError}
            noiseReduction={noiseReduction}
            onChangeNoiseReduction={setNoiseReduction}
            onSelectProfile={handleSelectProfile}
            onImportYoutube={handleAnalyzeYoutube}
            onReanalyzeActive={handleReanalyzeActive}
            onResetProfile={handleResetProfile}
            externalPlaySignal={referencePlaySignal}
          />

          <div className="flex flex-col gap-6 min-w-0">
            <ScriptStudio
              studioMode={studioMode}
              onChangeStudioMode={setStudioMode}
              batchCount={batchItems.length}
              batchNode={
                <BatchProcessor
                  items={batchItems}
                  isRunning={isBatchRunning}
                  maxBatchItems={activePlan.maxBatchItems}
                  quotaPeriod={activePlan.quotaPeriod}
                  dailyBatchUsed={subscription.dailyBatchItemsUsed}
                  planName={activePlan.name}
                  onRequestUpgrade={(planId) => openSubscriptionModal("plans", planId)}
                  onAddItems={handleAddBatchItems}
                  onUpdateItem={handleUpdateBatchItem}
                  onRemoveItem={handleRemoveBatchItem}
                  onClearAll={handleClearAllBatch}
                  onClearDone={handleClearDoneBatch}
                  onStartBatch={handleStartBatch}
                  onStopBatch={handleStopBatch}
                  onRetryItem={handleRetryBatchItem}
                />
              }
              scriptText={scriptText}
              onChangeScriptText={setScriptText}
              voiceName={voiceName}
              recommendedVoice={profile.recommendedBaseVoice}
              onChangeVoiceName={setVoiceName}
              stylePrompt={stylePrompt}
              onChangeStylePrompt={setStylePrompt}
              voiceInstruction={voiceInstruction}
              onChangeVoiceInstruction={setVoiceInstruction}
              pace={pace}
              onChangePace={setPace}
              pitchSemitones={pitchSemitones}
              onChangePitchSemitones={setPitchSemitones}
              broadcastEq={broadcastEq}
              onChangeBroadcastEq={setBroadcastEq}
              autoSubtitles={autoSubtitles}
              onChangeAutoSubtitles={setAutoSubtitles}
              outputFormat={outputFormat}
              onChangeOutputFormat={setOutputFormat}
              isStereo={isStereo}
              onChangeIsStereo={setIsStereo}
              maxWordsPerGeneration={activePlan.maxWordsPerGeneration}
              maxWordsPerDay={activePlan.maxWordsPerDay}
              dailyWordsUsed={subscription.dailyWordsUsed}
              quotaPeriod={activePlan.quotaPeriod}
              allowOgg={activePlan.allowOgg}
              allowStereo={activePlan.allowStereo}
              planName={activePlan.name}
              onRequestUpgrade={(planId) => openSubscriptionModal("plans", planId)}
              isGenerating={isGenerating}
              isAdapting={isAdapting}
              errorMessage={errorMessage}
              onGenerate={handleGenerate}
              onAdaptScript={handleAdaptScript}
              onResetTuning={handleResetTuning}
              onSaveToLibrary={handleSaveCurrentScriptToLibrary}
            />

            <TakesHistory
              takes={takes}
              savedTakeIds={savedTakeIds}
              subtitleLoadingId={subtitleLoadingId}
              onDeleteTake={handleDeleteTake}
              onSaveTakeToLibrary={handleSaveTakeToLibrary}
              onTriggerReferencePlay={() => setReferencePlaySignal((n) => n + 1)}
              onGenerateSubtitles={handleGenerateSubtitlesById}
              onChangeWordsPerCue={handleChangeWordsPerCue}
              onApplyTrim={handleApplyTrimTake}
            />

            <LibraryPanel
              scripts={libraryScripts}
              voices={libraryVoices}
              activeProfileId={profile.id}
              savedTakes={savedTakes}
              currentScriptText={scriptText}
              onLoadScript={handleLoadLibraryScript}
              onAddScriptToBatch={handleAddLibraryScriptToBatch}
              onCreateScript={handleCreateLibraryScript}
              onDeleteScript={handleDeleteLibraryScript}
              onSelectVoice={handleSelectLibraryVoice}
              onSaveCurrentTuningAsVoice={handleSaveCurrentTuningAsVoice}
              onDeleteVoice={handleDeleteLibraryVoice}
              onRestoreTakeToSession={handleRestoreTakeToSession}
              onDeleteSavedTake={handleDeleteSavedTake}
            />
          </div>
        </div>
      </main>

      <OnboardingModal
        isOpen={isGuideOpen}
        onClose={() => setIsGuideOpen(false)}
        profiles={profiles}
        activeProfile={profile}
        stylePrompt={stylePrompt}
        scriptText={scriptText}
        autoSubtitles={autoSubtitles}
        noiseReduction={noiseReduction}
        isUploading={isUploading}
        isGenerating={isGenerating}
        errorMessage={errorMessage}
        onSelectProfile={handleSelectProfile}
        onUploadFile={(file) => handleFileUpload(file)}
        onImportYoutube={(url) => handleAnalyzeYoutube(url)}
        onChangeNoiseReduction={setNoiseReduction}
        onChangeStylePrompt={setStylePrompt}
        onApplyProfileToStudio={handleApplyProfileToStudio}
        onChangeScriptText={setScriptText}
        onChangeAutoSubtitles={setAutoSubtitles}
        onGenerateFirstScript={handleGenerate}
      />

      <SubscriptionModal
        isOpen={isSubscriptionOpen}
        initialTab={subscriptionTab}
        highlightedPlan={highlightedPlan}
        subscription={subscription}
        plans={plans}
        isSubmitting={isSubscriptionBusy}
        errorMessage={subscriptionError}
        onClose={() => setIsSubscriptionOpen(false)}
        onVerifyBkash={handleVerifyBkash}
        onSwitchFree={handleSwitchToFree}
        onCancel={handleCancelSubscription}
        onResume={handleResumeSubscription}
      />

      {authUser.role === "admin" && (
        <AdminModal
          isOpen={isAdminOpen}
          currentUser={authUser}
          onClose={() => setIsAdminOpen(false)}
          onSubscriptionChanged={() => void refreshSubscription()}
        />
      )}
    </div>
  );
}

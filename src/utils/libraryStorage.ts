import { GeneratedTake, SavedScript, VoiceProfile } from "../types";

const DB_NAME = "voxclone_studio_library";
const DB_VERSION = 1;
const SCRIPTS_STORE = "scripts";
const VOICES_STORE = "voices";
const TAKES_STORE = "takes";

const FALLBACK_SCRIPTS_KEY = "voxclone_lib_scripts_v1";
const FALLBACK_VOICES_KEY = "voxclone_lib_voices_v1";

export const STARTER_SCRIPTS: SavedScript[] = [
  {
    id: "starter-talha-intro",
    title: "তালহা, মেইন ক্যারেক্টার (Bangla Intro)",
    category: "Bengali",
    text: "এই সাতজন একসাথে হলে মানুষ শুধু একটাই কথা বলে। আমি তালহা। একা থাকলে একদম চুপ, আর বন্ধুরা পাশে থাকলে কনফিডেন্স আসমানে।",
    createdAt: "2026-01-11T00:00:00.000Z",
    isStarter: true,
  },
  {
    id: "starter-red-timer",
    title: "The Red Timer Lie",
    category: "Mystery",
    text: "In this town, every time you lied, a red timer appeared above your head. Most people tried to stay silent, until a quiet kid named Noah realized his timer was counting up instead of down.",
    createdAt: "2026-01-01T00:00:00.000Z",
    isStarter: true,
  },
  {
    id: "starter-pause-remote",
    title: "Storm Drain Remote",
    category: "Story Hook",
    text: "Brian tried to press play on the shattered remote, but the battery rolled straight into the storm drain. Now the whole schoolyard was frozen in silence, and the bell was about to ring.",
    createdAt: "2026-01-02T00:00:00.000Z",
    isStarter: true,
  },
  {
    id: "starter-ocean-flood",
    title: "300 Years After the Flood",
    category: "Survival",
    text: "Every morning at six, the floating market drifts three miles east to avoid the deep-water trench. Nobody asks why the sonar pings back from underneath the hull—you just keep rowing.",
    createdAt: "2026-01-03T00:00:00.000Z",
    isStarter: true,
  },
  {
    id: "starter-caramel-science",
    title: "Boiling Caramel Reaction",
    category: "Creator Intro",
    text: "Wait until you see what happens when you drop a single ice cube into boiling caramel. Most people think it explodes, but the actual reaction is way crazier.",
    createdAt: "2026-01-04T00:00:00.000Z",
    isStarter: true,
  },
  {
    id: "starter-doraemon-hindi",
    title: "Doraemon Gadget Reveal (Hindi)",
    category: "Hindi Cartoon",
    text: "अरे नोबिता! रोना बंद करो यार! देखो मेरे फोर-डी पॉकेट में आज तुम्हारे लिए एक कमाल का नया गैजेट है, इससे तुम्हारी सारी मुश्किलें चुटकियों में हल हो जाएंगी!",
    createdAt: "2026-01-05T00:00:00.000Z",
    isStarter: true,
  },
  {
    id: "starter-shinchan-hindi",
    title: "Shinchan Action Kamen (Hindi)",
    category: "Hindi Cartoon",
    text: "अरे मम्मी! मैं तो बस थोड़ी सी शरारत कर रहा था! वैसे भी आज शाम को एक्शन कामेन का नया एपिसोड आने वाला है, तो जल्दी से मुझे चोकोचिप्स दे दो ना!",
    createdAt: "2026-01-06T00:00:00.000Z",
    isStarter: true,
  },
  {
    id: "starter-ninja-hattori-hindi",
    title: "Ninja Hattori Mission (Hindi)",
    category: "Hindi Cartoon",
    text: "डिन-डिन-डिन! चिंता मत करो केनिची, मैं हूँ न तुम्हारा दोस्त निंजा हथौड़ी! सच्चा निंजा कभी मुसीबत से पीछे नहीं हटता, चलो मिलकर अमारा की चाल नाकाम करते हैं!",
    createdAt: "2026-01-07T00:00:00.000Z",
    isStarter: true,
  },
  {
    id: "starter-bengali-orator",
    title: "Bengali Inspiring Speech",
    category: "Bengali",
    text: "ভাইয়েরা আমার, তরুণদের স্বপ্ন আর সৃজনশীলতাই নতুন পৃথিবী গড়ার সবচেয়ে বড় শক্তি। আমরা সবাই মিলে একটি সুন্দর ভবিষ্যৎ গড়ে তুলতে পারি।",
    createdAt: "2026-01-08T00:00:00.000Z",
    isStarter: true,
  },
  {
    id: "starter-bengali-gopal",
    title: "Gopal Bhar Wit (Bengali)",
    category: "Bengali",
    text: "আরে মহারাজ! বুদ্ধি থাকলে সব সমস্যার সমাধান এক চুটকিতেই হয়ে যায়, শুধু একটু ভেবে দেখতে হয়!",
    createdAt: "2026-01-09T00:00:00.000Z",
    isStarter: true,
  },
  {
    id: "starter-hindi-cinema",
    title: "Bollywood Dramatic Dialogue (Hindi)",
    category: "Hindi Cinema",
    text: "नमस्कार देवियों और सज्जनों! समय का पहिया कभी रुकता नहीं, और आज की कहानी आपको इतिहास के उस मोड़ पर ले जाएगी जहाँ हर शब्द मायने रखता है।",
    createdAt: "2026-01-10T00:00:00.000Z",
    isStarter: true,
  },
];

export const CURATED_LIBRARY_VOICES: VoiceProfile[] = [
  {
    id: "library-doc-baritone",
    name: "Documentary Baritone",
    language: "English",
    category: "Narrator",
    sourceLabel: "Library Style Preset",
    sourceVideoUrl: null,
    referenceAudioUrl: "",
    durationSeconds: 0,
    sampleRate: 24000,
    recommendedBaseVoice: "Fenrir",
    stylePrompt:
      "Deep, authoritative American documentary narrator with rich chest resonance, unhurried dramatic phrasing, crisp pauses before key statistics, and cinematic warmth.",
    recommendedPace: 0.98,
    recommendedPitchSemitones: -1.2,
    broadcastEq: true,
    transcriptExcerpt:
      "Beneath three miles of Arctic ice, a silent current shapes the weather of an entire hemisphere.",
    characteristics: {
      genderAge: "Adult male (30s–40s)",
      accent: "General American",
      cadence: "Measured documentary pacing (~150–170 WPM)",
      timbre: "Deep resonant baritone with warm low-end presence",
      emotion: "Authoritative, grounded, cinematic",
    },
  },
  {
    id: "library-crisp-explainer",
    name: "Crisp Tech Explainer",
    language: "English",
    category: "Narrator",
    sourceLabel: "Library Style Preset",
    sourceVideoUrl: null,
    referenceAudioUrl: "",
    durationSeconds: 0,
    sampleRate: 24000,
    recommendedBaseVoice: "Zephyr",
    stylePrompt:
      "Bright, confident, articulate female product and science explainer. Clean studio diction, upbeat conversational energy, clear emphasis on key terms, and smooth transitions.",
    recommendedPace: 1.08,
    recommendedPitchSemitones: 0.4,
    broadcastEq: true,
    transcriptExcerpt:
      "Here is why a single millimeter change in blade geometry doubles the battery range.",
    characteristics: {
      genderAge: "Young adult female (mid 20s)",
      accent: "General American",
      cadence: "Clear, brisk explainer tempo (~185–205 WPM)",
      timbre: "Crisp, bright alto-mezzo with clean sibilance",
      emotion: "Curious, clear, engaging",
    },
  },
  {
    id: "library-warm-storyteller",
    name: "Warm Evening Storyteller",
    language: "English",
    category: "Narrator",
    sourceLabel: "Library Style Preset",
    sourceVideoUrl: null,
    referenceAudioUrl: "",
    durationSeconds: 0,
    sampleRate: 24000,
    recommendedBaseVoice: "Kore",
    stylePrompt:
      "Warm, intimate female narrative voice with gentle melodic phrasing, soft breath transitions, expressive emotional nuance, and relaxed conversational cadence.",
    recommendedPace: 0.96,
    recommendedPitchSemitones: -0.2,
    broadcastEq: true,
    transcriptExcerpt:
      "By the time the last lantern flickered out along the harbor, the letter was already waiting on the table.",
    characteristics: {
      genderAge: "Adult female (late 20s–30s)",
      accent: "General American",
      cadence: "Warm literary storytelling (~145–165 WPM)",
      timbre: "Smooth, intimate warm midrange",
      emotion: "Reflective, gentle, immersive",
    },
  },
];

function openLibraryDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(SCRIPTS_STORE)) {
          db.createObjectStore(SCRIPTS_STORE, { keyPath: "id" });
        }
        if (!db.objectStoreNames.contains(VOICES_STORE)) {
          db.createObjectStore(VOICES_STORE, { keyPath: "id" });
        }
        if (!db.objectStoreNames.contains(TAKES_STORE)) {
          db.createObjectStore(TAKES_STORE, { keyPath: "id" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function getAllFromStore<T>(storeName: string): Promise<T[]> {
  const db = await openLibraryDb();
  if (!db) return [];
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, "readonly");
      const store = tx.objectStore(storeName);
      const req = store.getAll();
      req.onsuccess = () => {
        db.close();
        resolve((req.result as T[]) || []);
      };
      req.onerror = () => {
        db.close();
        resolve([]);
      };
    } catch {
      db.close();
      resolve([]);
    }
  });
}

async function putInStore<T>(storeName: string, value: T): Promise<void> {
  const db = await openLibraryDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, "readwrite");
      tx.objectStore(storeName).put(value);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

async function deleteFromStore(storeName: string, id: string): Promise<void> {
  const db = await openLibraryDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, "readwrite");
      tx.objectStore(storeName).delete(id);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

export async function loadSavedScripts(): Promise<SavedScript[]> {
  const dbItems = await getAllFromStore<SavedScript>(SCRIPTS_STORE);
  if (dbItems.length > 0) {
    return dbItems.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  try {
    const raw = localStorage.getItem(FALLBACK_SCRIPTS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // Ignore storage read failure
  }
  return [];
}

export async function saveScriptToLibrary(script: SavedScript): Promise<void> {
  await putInStore(SCRIPTS_STORE, script);
  try {
    const existing = await loadSavedScripts();
    const merged = [script, ...existing.filter((s) => s.id !== script.id)];
    localStorage.setItem(FALLBACK_SCRIPTS_KEY, JSON.stringify(merged));
  } catch {
    // Ignore fallback storage errors
  }
}

export async function removeScriptFromLibrary(id: string): Promise<void> {
  await deleteFromStore(SCRIPTS_STORE, id);
  try {
    const raw = localStorage.getItem(FALLBACK_SCRIPTS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as SavedScript[];
      localStorage.setItem(
        FALLBACK_SCRIPTS_KEY,
        JSON.stringify(parsed.filter((s) => s.id !== id))
      );
    }
  } catch {
    // Ignore fallback storage errors
  }
}

export async function loadSavedVoices(): Promise<VoiceProfile[]> {
  const dbItems = await getAllFromStore<VoiceProfile>(VOICES_STORE);
  if (dbItems.length > 0) return dbItems;
  try {
    const raw = localStorage.getItem(FALLBACK_VOICES_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // Ignore storage read failure
  }
  return [];
}

export async function saveVoiceToLibrary(profile: VoiceProfile): Promise<void> {
  await putInStore(VOICES_STORE, profile);
  try {
    const existing = await loadSavedVoices();
    const merged = [profile, ...existing.filter((v) => v.id !== profile.id)];
    localStorage.setItem(FALLBACK_VOICES_KEY, JSON.stringify(merged));
  } catch {
    // Ignore fallback storage errors
  }
}

export async function removeVoiceFromLibrary(id: string): Promise<void> {
  await deleteFromStore(VOICES_STORE, id);
  try {
    const raw = localStorage.getItem(FALLBACK_VOICES_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as VoiceProfile[];
      localStorage.setItem(
        FALLBACK_VOICES_KEY,
        JSON.stringify(parsed.filter((v) => v.id !== id))
      );
    }
  } catch {
    // Ignore fallback storage errors
  }
}

export async function loadSavedTakes(): Promise<GeneratedTake[]> {
  const items = await getAllFromStore<GeneratedTake>(TAKES_STORE);
  return items
    .map((take) => {
      try {
        const byteChars = atob(take.audioBase64);
        const byteArray = new Uint8Array(byteChars.length);
        for (let i = 0; i < byteChars.length; i++) {
          byteArray[i] = byteChars.charCodeAt(i);
        }
        const blob = new Blob([byteArray], { type: take.mimeType });
        return {
          ...take,
          audioUrl: URL.createObjectURL(blob),
        };
      } catch {
        return take;
      }
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function saveTakeToLibrary(take: GeneratedTake): Promise<void> {
  // Store take without transient blob: URL (rebuilt on load)
  const storable: GeneratedTake = {
    ...take,
    audioUrl: "",
  };
  await putInStore(TAKES_STORE, storable);
}

export async function removeTakeFromLibrary(id: string): Promise<void> {
  await deleteFromStore(TAKES_STORE, id);
}

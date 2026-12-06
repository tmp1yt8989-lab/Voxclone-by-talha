import { VoiceCategory, VoiceProfile } from "../types";

export function getVoiceLanguage(voice: VoiceProfile): string {
  if (voice.language && voice.language.trim()) {
    return voice.language.trim();
  }
  const accent = `${voice.characteristics?.accent || ""} ${voice.name || ""}`.toLowerCase();
  if (accent.includes("bengali") || accent.includes("bangla")) return "Bengali";
  if (accent.includes("hindi") || accent.includes("hinglish")) return "Hindi";
  if (accent.includes("japanese")) return "Japanese";
  if (accent.includes("spanish")) return "Spanish";
  if (accent.includes("arabic")) return "Arabic";
  if (accent.includes("urdu")) return "Urdu";
  return "English";
}

export function getVoiceCategory(voice: VoiceProfile): VoiceCategory {
  if (voice.category) return voice.category;
  if (voice.id.startsWith("preset-")) return "Narrator";
  return "Custom";
}

export function getLanguageTagClasses(language: string, isDarkActive = false): string {
  const norm = language.trim().toLowerCase();
  if (isDarkActive) {
    if (norm === "hindi") return "bg-amber-400/20 text-amber-200 border-amber-400/30";
    if (norm === "bengali") return "bg-emerald-400/20 text-emerald-200 border-emerald-400/30";
    if (norm === "japanese") return "bg-rose-400/20 text-rose-200 border-rose-400/30";
    return "bg-sky-400/20 text-sky-200 border-sky-400/30";
  }
  if (norm === "hindi") return "bg-amber-50 text-amber-800 border-amber-200";
  if (norm === "bengali") return "bg-emerald-50 text-emerald-800 border-emerald-200";
  if (norm === "japanese") return "bg-rose-50 text-rose-800 border-rose-200";
  if (norm === "english") return "bg-slate-100 text-slate-700 border-slate-200";
  return "bg-indigo-50 text-indigo-700 border-indigo-200";
}

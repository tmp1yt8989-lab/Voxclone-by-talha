import { FormEvent, useEffect, useMemo, useState } from "react";
import { AudioLines, Link2, Loader2, Play, RefreshCw, RotateCcw, Search, Video } from "lucide-react";
import { VoiceProfile } from "../types";
import { apiFetch } from "../utils/authSession";
import { getLanguageTagClasses, getVoiceCategory, getVoiceLanguage } from "../utils/voiceLabels";
import WaveformPlayer from "./WaveformPlayer";

interface VoiceProfilePanelProps {
  profiles: VoiceProfile[];
  profile: VoiceProfile;
  isAnalyzing: boolean;
  isImportingYoutube: boolean;
  youtubeError: string | null;
  noiseReduction: boolean;
  onChangeNoiseReduction: (val: boolean) => void;
  onSelectProfile: (id: string) => void;
  onImportYoutube: (youtubeUrl: string, customName?: string) => Promise<boolean>;
  onReanalyzeActive: () => void;
  onResetProfile: () => void;
  externalPlaySignal?: number;
}

export default function VoiceProfilePanel({
  profiles,
  profile,
  isAnalyzing,
  isImportingYoutube,
  youtubeError,
  noiseReduction,
  onChangeNoiseReduction,
  onSelectProfile,
  onImportYoutube,
  onReanalyzeActive,
  onResetProfile,
  externalPlaySignal,
}: VoiceProfilePanelProps) {
  const [mediaTab, setMediaTab] = useState<"audio" | "video">("audio");
  const [youtubeUrl, setYoutubeUrl] = useState("");
  const [customName, setCustomName] = useState("");
  const [voiceSearch, setVoiceSearch] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string>("All");
  const [selectedLanguage, setSelectedLanguage] = useState<string>("All");
  const [onDemandPreviewUrl, setOnDemandPreviewUrl] = useState<string | null>(null);
  const [isLoadingPreview, setIsLoadingPreview] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);

  useEffect(() => {
    setOnDemandPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    setPreviewError(null);
    setIsLoadingPreview(false);
  }, [profile.id]);

  const handleLoadOnDemandPreview = async () => {
    if (isLoadingPreview) return;
    setPreviewError(null);
    setIsLoadingPreview(true);
    try {
      const res = await apiFetch(`/api/voice/preset-preview/${encodeURIComponent(profile.id)}`);
      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errData.error || "Could not load voice preview.");
      }
      const blob = await res.blob();
      const objUrl = URL.createObjectURL(blob);
      setOnDemandPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return objUrl;
      });
    } catch (err) {
      setPreviewError(err instanceof Error ? err.message : "Could not load voice preview.");
    } finally {
      setIsLoadingPreview(false);
    }
  };

  const availableLanguages = useMemo(() => {
    const langs = new Set<string>(["All"]);
    profiles.forEach((p) => langs.add(getVoiceLanguage(p)));
    return Array.from(langs);
  }, [profiles]);

  const availableCategories = useMemo(() => {
    const order = ["All", "Cartoon", "Celebrity", "Politician", "Famous", "Narrator", "Custom"];
    const present = new Set<string>(profiles.map((p) => getVoiceCategory(p)));
    return order.filter((cat) => cat === "All" || present.has(cat));
  }, [profiles]);

  const filteredProfiles = useMemo(() => {
    const q = voiceSearch.trim().toLowerCase();
    return profiles.filter((p) => {
      const lang = getVoiceLanguage(p);
      const cat = getVoiceCategory(p);
      if (selectedLanguage !== "All" && lang !== selectedLanguage) return false;
      if (selectedCategory !== "All" && cat !== selectedCategory) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.id.toLowerCase().includes(q) ||
        (p.groupHeading || "").toLowerCase().includes(q) ||
        lang.toLowerCase().includes(q) ||
        cat.toLowerCase().includes(q) ||
        p.recommendedBaseVoice.toLowerCase().includes(q)
      );
    });
  }, [profiles, voiceSearch, selectedCategory, selectedLanguage]);

  const handleYoutubeSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!youtubeUrl.trim() || isImportingYoutube) return;
    const ok = await onImportYoutube(youtubeUrl.trim(), customName.trim() || undefined);
    if (ok) {
      setYoutubeUrl("");
      setCustomName("");
    }
  };

  const hasLocalAudio = Boolean(profile.referenceAudioUrl);
  const hasYoutubeEmbed = Boolean(profile.youtubeEmbedUrl);
  const activeLanguage = getVoiceLanguage(profile);
  const activeCategory = getVoiceCategory(profile);

  return (
    <section
      id="voice-profile"
      className="rounded-xl border border-slate-200/90 bg-white p-4 sm:p-6 flex flex-col gap-4 sm:gap-5 min-w-0"
    >
      {/* Saved Voice Models Switcher */}
      <div>
        <div className="flex items-center justify-between mb-2.5">
          <span className="text-xs font-medium text-slate-500">Voice Models</span>
          <span className="font-mono-num text-xs text-slate-400">
            {filteredProfiles.length} of {profiles.length}
          </span>
        </div>

        {/* Search + Language Filter */}
        <div className="mb-2.5 flex flex-col sm:flex-row sm:items-center gap-2">
          <div className="relative flex-1 min-w-0">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={voiceSearch}
              onChange={(e) => setVoiceSearch(e.target.value)}
              placeholder="Search cartoon, celebrity, politician..."
              className="h-9 sm:h-8 w-full rounded-lg border border-slate-200 bg-white pl-8 pr-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
            />
          </div>

          <select
            aria-label="Filter voices by language"
            value={selectedLanguage}
            onChange={(e) => setSelectedLanguage(e.target.value)}
            className="h-9 sm:h-8 w-full sm:w-auto rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 focus:border-blue-600 focus:outline-none shrink-0 cursor-pointer"
          >
            {availableLanguages.map((lang) => (
              <option key={lang} value={lang}>
                {lang === "All" ? "All Languages" : lang}
              </option>
            ))}
          </select>
        </div>

        {/* Category Tabs */}
        <div className="mb-2.5 flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1 sm:flex-wrap sm:overflow-visible sm:pb-0">
          {availableCategories.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setSelectedCategory(cat)}
              className={`min-h-[32px] sm:min-h-0 rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                selectedCategory === cat
                  ? "bg-slate-900 text-white"
                  : "bg-slate-100 text-slate-600 hover:bg-slate-200/70 hover:text-slate-900"
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        <div className="flex flex-col gap-1 max-h-64 overflow-y-auto pr-0.5">
          {filteredProfiles.length === 0 ? (
            <div className="rounded-lg bg-slate-50 px-3 py-4 text-center text-xs text-slate-500">
              No voice models match this filter.
            </div>
          ) : (
            filteredProfiles.map((item) => {
              const isActive = item.id === profile.id;
              const lang = getVoiceLanguage(item);
              const cat = getVoiceCategory(item);
              return (
                <div key={item.id} className="flex flex-col">
                  {item.groupHeading && (
                    <div className="flex items-center justify-between px-2 pt-0.5 pb-1">
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-bold tracking-wide text-emerald-700">
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-600" aria-hidden="true" />
                        {item.groupHeading}
                      </span>
                      <span className="text-[10px] font-medium text-slate-400">Main Character</span>
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => onSelectProfile(item.id)}
                    className={`w-full flex items-center justify-between gap-2.5 rounded-lg px-3 py-2 text-left transition-colors cursor-pointer ${
                      isActive
                        ? "bg-slate-900 text-white"
                        : "text-slate-700 hover:bg-slate-100/80"
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-xs font-semibold truncate">{item.name}</span>
                      </div>
                      <div
                        className={`mt-0.5 flex items-center gap-1.5 text-[11px] truncate ${
                          isActive ? "text-slate-300" : "text-slate-500"
                        }`}
                      >
                        <span>{item.groupHeading || cat}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono-num">
                          {item.recommendedBaseVoice} · {item.recommendedPace.toFixed(2)}x ·{" "}
                          {item.recommendedPitchSemitones > 0
                            ? `+${item.recommendedPitchSemitones.toFixed(1)}`
                            : item.recommendedPitchSemitones.toFixed(1)}{" "}
                          st
                        </span>
                      </div>
                    </div>
                    <span
                      className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold shrink-0 ${getLanguageTagClasses(
                        lang,
                        isActive
                      )}`}
                    >
                      {lang}
                    </span>
                  </button>
                  {item.id === "preset-talha-main-character" &&
                    filteredProfiles.some((p) => p.id === "preset-pause-town") && (
                      <div className="my-1 border-t border-slate-100" aria-hidden="true" />
                    )}
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Clone Voice from Public YouTube Link */}
      <form
        onSubmit={handleYoutubeSubmit}
        className="border-t border-slate-100 pt-4 flex flex-col gap-2"
      >
        <div className="flex items-center justify-between">
          <label
            htmlFor="youtube-voice-url"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700"
          >
            <Link2 className="h-3.5 w-3.5 text-slate-400" />
            Add Voice from YouTube Link
          </label>
          <span className="text-[11px] text-slate-400">Public video or Shorts</span>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center gap-2">
          <input
            id="youtube-voice-url"
            type="url"
            value={youtubeUrl}
            onChange={(e) => setYoutubeUrl(e.target.value)}
            placeholder="https://youtube.com/watch?v=..."
            disabled={isImportingYoutube}
            className="h-9 min-w-0 w-full sm:flex-1 rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none disabled:bg-slate-50"
          />
          <button
            type="submit"
            disabled={isImportingYoutube || !youtubeUrl.trim()}
            className="inline-flex h-9 w-full sm:w-auto items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3 text-xs font-semibold text-white transition-colors hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {isImportingYoutube && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {isImportingYoutube ? "Listening..." : "Add Voice"}
          </button>
        </div>

        <input
          type="text"
          value={customName}
          onChange={(e) => setCustomName(e.target.value)}
          placeholder="Optional voice model name (e.g. Tech Narrator)"
          disabled={isImportingYoutube}
          maxLength={60}
          className="h-9 sm:h-8 w-full rounded-lg border border-slate-200 bg-slate-50/60 px-3 text-xs text-slate-800 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none"
        />

        {youtubeError && (
          <p role="alert" className="text-[11px] text-red-600 leading-snug">
            {youtubeError}
          </p>
        )}
      </form>

      {/* Active Reference Header */}
      <div className="border-t border-slate-100 pt-5 flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-semibold text-slate-900 truncate">
              {profile.name}
            </h2>
            <span
              className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold shrink-0 ${getLanguageTagClasses(
                activeLanguage
              )}`}
            >
              {activeLanguage}
            </span>
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500 font-mono-num">
            <span className="font-sans font-medium text-slate-600">{activeCategory}</span>
            <span aria-hidden="true">·</span>
            <span>{profile.durationSeconds.toFixed(1)}s</span>
            <span aria-hidden="true">·</span>
            <span>{(profile.sampleRate / 1000).toFixed(0)} kHz</span>
            <span aria-hidden="true">·</span>
            <span>{profile.recommendedBaseVoice}</span>
            {profile.noiseReduced && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-sans text-emerald-700 font-medium">Denoised</span>
              </>
            )}
          </div>
        </div>

        {hasLocalAudio && profile.sourceVideoUrl && !hasYoutubeEmbed && (
          <div className="flex items-center gap-0.5 rounded-lg bg-slate-100 p-0.5 shrink-0">
            <button
              type="button"
              onClick={() => setMediaTab("audio")}
              className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                mediaTab === "audio"
                  ? "bg-white text-slate-900 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <AudioLines className="h-3.5 w-3.5" />
              Audio
            </button>
            <button
              type="button"
              onClick={() => setMediaTab("video")}
              className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                mediaTab === "video"
                  ? "bg-white text-slate-900 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Video className="h-3.5 w-3.5" />
              Video
            </button>
          </div>
        )}
      </div>

      {/* Reference Audio / Source Video / YouTube Embed Switcher */}
      <div>
        {hasYoutubeEmbed && profile.youtubeEmbedUrl ? (
          <div className="overflow-hidden rounded-lg bg-slate-950 aspect-video">
            <iframe
              key={profile.youtubeEmbedUrl}
              src={profile.youtubeEmbedUrl}
              title={profile.sourceLabel}
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
              allowFullScreen
              className="h-full w-full border-0"
            />
          </div>
        ) : mediaTab === "video" && profile.sourceVideoUrl ? (
          <div className="overflow-hidden rounded-lg bg-slate-950">
            <video
              key={profile.sourceVideoUrl}
              src={profile.sourceVideoUrl}
              controls
              playsInline
              className="mx-auto max-h-[300px] w-full object-contain"
            />
          </div>
        ) : hasLocalAudio ? (
          <WaveformPlayer
            src={profile.referenceAudioUrl}
            label={`Reference · ${profile.sourceLabel}`}
            accentColor="#0f172a"
            externalPlaySignal={externalPlaySignal}
          />
        ) : onDemandPreviewUrl ? (
          <WaveformPlayer
            src={onDemandPreviewUrl}
            label={`Sample · ${profile.name} (${activeLanguage})`}
            accentColor="#0f172a"
            externalPlaySignal={externalPlaySignal}
          />
        ) : (
          <div className="rounded-lg bg-slate-50 px-3.5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-xs font-medium text-slate-800 truncate">
                {profile.sourceLabel}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500">
                {activeLanguage} {activeCategory} preset · Ready for synthesis
              </div>
              {previewError && (
                <p role="alert" className="mt-1 text-[11px] text-red-600 leading-snug">
                  {previewError}
                </p>
              )}
            </div>
            {profile.id.startsWith("preset-") && (
              <button
                type="button"
                onClick={() => void handleLoadOnDemandPreview()}
                disabled={isLoadingPreview}
                className="inline-flex min-h-[36px] sm:min-h-0 w-full sm:w-auto items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-900 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {isLoadingPreview ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Play className="h-3.5 w-3.5" />
                )}
                {isLoadingPreview ? "Loading..." : "Preview Sample"}
              </button>
            )}
          </div>
        )}
      </div>

      {/* Acoustic Profile Details */}
      <div className="border-t border-slate-100 pt-4">
        <h3 className="text-xs font-semibold text-slate-500 mb-2">Vocal Fingerprint</h3>
        <dl className="divide-y divide-slate-100 text-xs">
          <div className="flex items-baseline justify-between gap-3 py-2">
            <dt className="text-slate-500 shrink-0">Language</dt>
            <dd className="min-w-0 break-words text-right font-semibold text-slate-900">
              {activeLanguage} · <span className="font-medium text-slate-500">{activeCategory}</span>
            </dd>
          </div>
          <div className="flex items-baseline justify-between gap-3 py-2">
            <dt className="text-slate-500 shrink-0">Speaker</dt>
            <dd className="min-w-0 break-words text-right font-medium text-slate-800">
              {profile.characteristics.genderAge}
            </dd>
          </div>
          <div className="flex items-baseline justify-between gap-3 py-2">
            <dt className="text-slate-500 shrink-0">Accent</dt>
            <dd className="min-w-0 break-words text-right font-medium text-slate-800">
              {profile.characteristics.accent}
            </dd>
          </div>
          <div className="flex items-baseline justify-between gap-3 py-2">
            <dt className="text-slate-500 shrink-0">Cadence</dt>
            <dd className="min-w-0 break-words text-right font-medium text-slate-800">
              {profile.characteristics.cadence}
            </dd>
          </div>
          <div className="flex items-baseline justify-between gap-3 py-2">
            <dt className="text-slate-500 shrink-0">Timbre</dt>
            <dd className="min-w-0 break-words text-right font-medium text-slate-800">
              {profile.characteristics.timbre}
            </dd>
          </div>
          <div className="flex items-baseline justify-between gap-3 py-2">
            <dt className="text-slate-500 shrink-0">Delivery</dt>
            <dd className="min-w-0 break-words text-right font-medium text-slate-800">
              {profile.characteristics.emotion}
            </dd>
          </div>
        </dl>
      </div>

      {profile.transcriptExcerpt && (
        <p className="rounded-lg bg-slate-50 px-3.5 py-2.5 text-xs leading-relaxed text-slate-600">
          “{profile.transcriptExcerpt}”
        </p>
      )}

      {/* Reference Audio Noise Reduction Toggle */}
      <div className="border-t border-slate-100 pt-4 flex items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="text-xs font-medium text-slate-800">Noise Reduction</div>
          <p className="mt-0.5 text-[11px] leading-snug text-slate-500">
            Clean background hum &amp; static during reference extraction
          </p>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={noiseReduction}
          aria-label="Noise Reduction"
          onClick={() => onChangeNoiseReduction(!noiseReduction)}
          className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 cursor-pointer ${
            noiseReduction ? "bg-blue-600" : "bg-slate-200"
          }`}
        >
          <span
            className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition-transform ${
              noiseReduction ? "translate-x-4.5" : "translate-x-1"
            }`}
          />
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={onReanalyzeActive}
          disabled={isAnalyzing}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${isAnalyzing ? "animate-spin" : ""}`} />
          {isAnalyzing ? "Analyzing..." : "Re-Analyze"}
        </button>

        {!profile.id.startsWith("preset-") && (
          <button
            type="button"
            onClick={onResetProfile}
            disabled={isAnalyzing}
            className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset to Presets
          </button>
        )}
      </div>
    </section>
  );
}

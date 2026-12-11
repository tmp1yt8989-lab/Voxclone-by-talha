import {
  AudioLines,
  BookmarkCheck,
  Check,
  Download,
  FileText,
  ListPlus,
  Mic,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Trash2,
} from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { GeneratedTake, SavedScript, VoiceProfile } from "../types";
import { getLanguageTagClasses, getVoiceCategory, getVoiceLanguage } from "../utils/voiceLabels";

interface LibraryPanelProps {
  scripts: SavedScript[];
  voices: VoiceProfile[];
  activeProfileId: string;
  savedTakes: GeneratedTake[];
  currentScriptText: string;
  onLoadScript: (text: string) => void;
  onAddScriptToBatch: (title: string, text: string) => void;
  onCreateScript: (title: string, category: string, text: string) => void;
  onDeleteScript: (id: string) => void;
  onSelectVoice: (profile: VoiceProfile) => void;
  onSaveCurrentTuningAsVoice: (name: string) => void;
  onDeleteVoice: (id: string) => void;
  onRestoreTakeToSession: (take: GeneratedTake) => void;
  onDeleteSavedTake: (id: string) => void;
}

type LibraryTab = "scripts" | "voices" | "audio";

export default function LibraryPanel({
  scripts,
  voices,
  activeProfileId,
  savedTakes,
  currentScriptText,
  onLoadScript,
  onAddScriptToBatch,
  onCreateScript,
  onDeleteScript,
  onSelectVoice,
  onSaveCurrentTuningAsVoice,
  onDeleteVoice,
  onRestoreTakeToSession,
  onDeleteSavedTake,
}: LibraryPanelProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const [activeTab, setActiveTab] = useState<LibraryTab>("scripts");
  const [searchQuery, setSearchQuery] = useState("");
  const [scriptCategory, setScriptCategory] = useState<string>("All");
  const [voiceCategory, setVoiceCategory] = useState<string>("All");
  const [voiceLanguage, setVoiceLanguage] = useState<string>("All");
  const [playingAudioId, setPlayingAudioId] = useState<string | null>(null);
  const [feedbackId, setFeedbackId] = useState<string | null>(null);

  const [showNewScriptForm, setShowNewScriptForm] = useState(false);
  const [newScriptTitle, setNewScriptTitle] = useState("");
  const [newScriptCategory, setNewScriptCategory] = useState("Story Hook");
  const [newScriptBody, setNewScriptBody] = useState("");

  const [showNewVoiceForm, setShowNewVoiceForm] = useState(false);
  const [newVoiceName, setNewVoiceName] = useState("");

  const categories = useMemo(() => {
    const set = new Set<string>(["All"]);
    scripts.forEach((s) => set.add(s.category || "Custom"));
    return Array.from(set);
  }, [scripts]);

  const voiceCategories = useMemo(() => {
    const order = ["All", "Cartoon", "Celebrity", "Politician", "Famous", "Narrator", "Custom"];
    const present = new Set<string>(voices.map((v) => getVoiceCategory(v)));
    return order.filter((cat) => cat === "All" || present.has(cat));
  }, [voices]);

  const voiceLanguages = useMemo(() => {
    const set = new Set<string>(["All"]);
    voices.forEach((v) => set.add(getVoiceLanguage(v)));
    return Array.from(set);
  }, [voices]);

  const filteredScripts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return scripts.filter((item) => {
      if (scriptCategory !== "All" && item.category !== scriptCategory) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.text.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q)
      );
    });
  }, [scripts, scriptCategory, searchQuery]);

  const filteredVoices = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return voices.filter((v) => {
      const lang = getVoiceLanguage(v);
      const cat = getVoiceCategory(v);
      if (voiceCategory !== "All" && cat !== voiceCategory) return false;
      if (voiceLanguage !== "All" && lang !== voiceLanguage) return false;
      if (!q) return true;
      return (
        v.name.toLowerCase().includes(q) ||
        v.id.toLowerCase().includes(q) ||
        (v.groupHeading || "").toLowerCase().includes(q) ||
        lang.toLowerCase().includes(q) ||
        cat.toLowerCase().includes(q) ||
        v.recommendedBaseVoice.toLowerCase().includes(q) ||
        v.stylePrompt.toLowerCase().includes(q) ||
        v.characteristics.emotion.toLowerCase().includes(q)
      );
    });
  }, [voices, searchQuery, voiceCategory, voiceLanguage]);

  const filteredTakes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return savedTakes.filter((t) => {
      if (!q) return true;
      return (
        (t.title || "").toLowerCase().includes(q) ||
        t.text.toLowerCase().includes(q) ||
        t.voiceUsed.toLowerCase().includes(q)
      );
    });
  }, [savedTakes, searchQuery]);

  const triggerFeedback = (id: string) => {
    setFeedbackId(id);
    setTimeout(() => {
      setFeedbackId((curr) => (curr === id ? null : curr));
    }, 1400);
  };

  const togglePlayAudio = (id: string, url: string) => {
    const audio = audioRef.current;
    if (!audio || !url) return;
    if (playingAudioId === id && !audio.paused) {
      audio.pause();
      setPlayingAudioId(null);
      return;
    }
    audio.src = url;
    audio.play().catch(() => setPlayingAudioId(null));
    setPlayingAudioId(id);
  };

  const handleCreateScriptSubmit = () => {
    const body = newScriptBody.trim();
    if (!body) return;
    const title =
      newScriptTitle.trim() ||
      body.split(/\s+/).slice(0, 5).join(" ") ||
      "Untitled Script";
    onCreateScript(title, newScriptCategory.trim() || "Custom", body);
    setNewScriptTitle("");
    setNewScriptBody("");
    setShowNewScriptForm(false);
  };

  const handleSaveVoiceSubmit = () => {
    const name = newVoiceName.trim();
    if (!name) return;
    onSaveCurrentTuningAsVoice(name);
    setNewVoiceName("");
    setShowNewVoiceForm(false);
  };

  const getExtForMime = (mimeType: GeneratedTake["mimeType"]) =>
    mimeType === "audio/mpeg" ? "mp3" : mimeType === "audio/ogg" ? "ogg" : "wav";

  const handleDownloadTakeAudio = (take: GeneratedTake) => {
    if (!take.audioUrl) return;
    const ext = getExtForMime(take.mimeType);
    const safeName = (take.title || take.voiceUsed || "harclone-take")
      .replace(/[^a-zA-Z0-9._-]/g, "_")
      .toLowerCase();
    const link = document.createElement("a");
    link.href = take.audioUrl;
    link.download = `${safeName}.${ext}`;
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  const handleDownloadSubtitle = (take: GeneratedTake, format: "srt" | "ass") => {
    if (!take.subtitles) return;
    const content = format === "ass" ? take.subtitles.ass : take.subtitles.srt;
    const safeName = (take.title || "harclone-take")
      .replace(/[^a-zA-Z0-9._-]/g, "_")
      .toLowerCase();
    const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${safeName}.${format}`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <section
      id="library"
      className="rounded-xl border border-slate-200/90 bg-white p-4 sm:p-6 flex flex-col gap-4 sm:gap-5 min-w-0"
    >
      <audio
        ref={audioRef}
        onEnded={() => setPlayingAudioId(null)}
        onPause={() => setPlayingAudioId(null)}
      />

      {/* Section Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
        <div className="min-w-0">
          <h2 className="text-base sm:text-lg font-semibold text-slate-900">Library</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Browse and reuse saved narration scripts, voice models, and archived audio takes.
          </p>
        </div>

        <div className="grid grid-cols-3 sm:flex items-center gap-0.5 rounded-lg bg-slate-100 p-0.5 w-full sm:w-auto shrink-0">
          {(
            [
              { id: "scripts", label: `Scripts (${scripts.length})` },
              { id: "voices", label: `Voices (${voices.length})` },
              { id: "audio", label: `Audio (${savedTakes.length})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`min-h-[36px] sm:min-h-0 rounded-md px-2 sm:px-3 py-1.5 text-[11px] sm:text-xs font-medium transition-colors font-mono-num whitespace-nowrap truncate cursor-pointer ${
                activeTab === tab.id
                  ? "bg-white text-slate-900 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Search + Contextual Action Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2 flex-1 min-w-0">
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={
              activeTab === "scripts"
                ? "Search scripts..."
                : activeTab === "voices"
                  ? "Search voice models..."
                  : "Search saved audio..."
            }
            className="h-9 sm:h-8 w-full sm:w-56 rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
          />

          {activeTab === "scripts" && (
            <div className="flex items-center gap-1 overflow-x-auto no-scrollbar pb-1 sm:pb-0 sm:flex-wrap max-w-full">
              {categories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setScriptCategory(cat)}
                  className={`min-h-[32px] sm:min-h-0 rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    scriptCategory === cat
                      ? "bg-slate-900 text-white"
                      : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          )}

          {activeTab === "voices" && (
            <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2 max-w-full">
              <select
                aria-label="Filter library voices by language"
                value={voiceLanguage}
                onChange={(e) => setVoiceLanguage(e.target.value)}
                className="h-9 sm:h-8 w-full sm:w-auto rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 focus:border-blue-600 focus:outline-none cursor-pointer"
              >
                {voiceLanguages.map((lang) => (
                  <option key={lang} value={lang}>
                    {lang === "All" ? "All Languages" : lang}
                  </option>
                ))}
              </select>

              <div className="flex items-center gap-1 overflow-x-auto no-scrollbar pb-1 sm:pb-0 sm:flex-wrap max-w-full">
                {voiceCategories.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setVoiceCategory(cat)}
                    className={`min-h-[32px] sm:min-h-0 rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      voiceCategory === cat
                        ? "bg-slate-900 text-white"
                        : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {activeTab === "scripts" && (
          <button
            type="button"
            onClick={() => {
              setNewScriptBody(currentScriptText);
              setShowNewScriptForm((v) => !v);
            }}
            className="inline-flex min-h-[36px] sm:min-h-0 self-start sm:self-auto items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            {showNewScriptForm ? "Cancel" : "New Script"}
          </button>
        )}

        {activeTab === "voices" && (
          <button
            type="button"
            onClick={() => setShowNewVoiceForm((v) => !v)}
            className="inline-flex min-h-[36px] sm:min-h-0 self-start sm:self-auto items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            {showNewVoiceForm ? "Cancel" : "Save Studio Voice"}
          </button>
        )}
      </div>

      {/* Inline Add Script Form */}
      {activeTab === "scripts" && showNewScriptForm && (
        <div className="rounded-lg bg-slate-50 p-4 flex flex-col gap-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="text"
              value={newScriptTitle}
              onChange={(e) => setNewScriptTitle(e.target.value)}
              placeholder="Script title (e.g. Haunted Locker Hook)"
              className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
            />
            <input
              type="text"
              value={newScriptCategory}
              onChange={(e) => setNewScriptCategory(e.target.value)}
              placeholder="Category (e.g. Story Hook, Mystery)"
              className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
            />
          </div>
          <textarea
            rows={3}
            value={newScriptBody}
            onChange={(e) => setNewScriptBody(e.target.value)}
            placeholder="Paste or write narration script text..."
            className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs leading-relaxed text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
          />
          <div className="flex justify-end">
            <button
              type="button"
              onClick={handleCreateScriptSubmit}
              disabled={!newScriptBody.trim()}
              className="rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Save to Library
            </button>
          </div>
        </div>
      )}

      {/* Inline Save Current Studio Voice Form */}
      {activeTab === "voices" && showNewVoiceForm && (
        <div className="rounded-lg bg-slate-50 p-4 flex flex-wrap items-center justify-between gap-3">
          <input
            type="text"
            value={newVoiceName}
            onChange={(e) => setNewVoiceName(e.target.value)}
            placeholder="Name this voice preset (e.g. Fast Hook Tenor)"
            className="h-9 flex-1 min-w-[200px] rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
          />
          <button
            type="button"
            onClick={handleSaveVoiceSubmit}
            disabled={!newVoiceName.trim()}
            className="rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Save Voice Preset
          </button>
        </div>
      )}

      {/* TAB 1: Scripts */}
      {activeTab === "scripts" && (
        <>
          {filteredScripts.length === 0 ? (
            <div className="rounded-lg bg-slate-50 px-6 py-8 text-center">
              <FileText className="mx-auto h-5 w-5 text-slate-400" />
              <p className="mt-2 text-sm font-medium text-slate-700">No matching scripts</p>
              <p className="mt-1 text-xs text-slate-500">
                Save a script from Script Studio or add a new script above.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {filteredScripts.map((script) => {
                const words = script.text.trim().split(/\s+/).filter(Boolean).length;
                const isJustActed = feedbackId === script.id;
                return (
                  <div
                    key={script.id}
                    className="py-3.5 first:pt-1 last:pb-1 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-semibold text-slate-900">{script.title}</span>
                        <span className="text-slate-300" aria-hidden="true">·</span>
                        <span className="text-slate-500">{script.category}</span>
                        <span className="text-slate-300" aria-hidden="true">·</span>
                        <span className="font-mono-num text-slate-400">{words} words</span>
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-slate-600 line-clamp-2">
                        {script.text}
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          onLoadScript(script.text);
                          triggerFeedback(script.id);
                        }}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        {isJustActed ? (
                          <Check className="h-3.5 w-3.5 text-emerald-600" />
                        ) : (
                          <FileText className="h-3.5 w-3.5" />
                        )}
                        {isJustActed ? "Loaded" : "Use Script"}
                      </button>

                      <button
                        type="button"
                        onClick={() => onAddScriptToBatch(script.title, script.text)}
                        title="Add to Batch Queue"
                        className="inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <ListPlus className="h-3.5 w-3.5" />
                        Batch
                      </button>

                      {!script.isStarter && (
                        <button
                          type="button"
                          onClick={() => onDeleteScript(script.id)}
                          aria-label={`Delete ${script.title}`}
                          className="inline-flex items-center justify-center rounded-md p-1.5 text-slate-400 transition-colors hover:bg-red-50 hover:text-red-600 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* TAB 2: Voices */}
      {activeTab === "voices" && (
        <>
          {filteredVoices.length === 0 ? (
            <div className="rounded-lg bg-slate-50 px-6 py-8 text-center">
              <Mic className="mx-auto h-5 w-5 text-slate-400" />
              <p className="mt-2 text-sm font-medium text-slate-700">No matching voice models</p>
              <p className="mt-1 text-xs text-slate-500">
                Try another search term or save your current studio voice settings above.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {filteredVoices.map((voice) => {
                const isActive = voice.id === activeProfileId;
                const isBuiltIn =
                  voice.id.startsWith("preset-") || voice.id.startsWith("library-");
                const canPreview = Boolean(voice.referenceAudioUrl);
                const isPlaying = playingAudioId === voice.id;
                const lang = getVoiceLanguage(voice);
                const cat = getVoiceCategory(voice);

                return (
                  <div
                    key={voice.id}
                    className="py-3.5 first:pt-1 last:pb-1 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        {voice.groupHeading && (
                          <span className="rounded bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700">
                            {voice.groupHeading}
                          </span>
                        )}
                        <span className="font-semibold text-slate-900">{voice.name}</span>
                        <span
                          className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${getLanguageTagClasses(
                            lang
                          )}`}
                        >
                          {lang}
                        </span>
                        <span className="text-slate-500 font-medium">{cat}</span>
                        <span className="text-slate-300" aria-hidden="true">·</span>
                        <span className="font-mono-num text-slate-500">
                          {voice.recommendedBaseVoice} · {voice.recommendedPace.toFixed(2)}x ·{" "}
                          {voice.recommendedPitchSemitones > 0
                            ? `+${voice.recommendedPitchSemitones.toFixed(1)}`
                            : voice.recommendedPitchSemitones.toFixed(1)}{" "}
                          st
                        </span>
                        {voice.noiseReduced && (
                          <>
                            <span className="text-slate-300" aria-hidden="true">·</span>
                            <span className="font-medium text-emerald-700">Denoised</span>
                          </>
                        )}
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-slate-600 line-clamp-2">
                        {voice.stylePrompt}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      {canPreview && (
                        <button
                          type="button"
                          onClick={() => togglePlayAudio(voice.id, voice.referenceAudioUrl)}
                          className="inline-flex min-h-[34px] sm:min-h-0 items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          {isPlaying ? (
                            <Pause className="h-3.5 w-3.5" />
                          ) : (
                            <Play className="h-3.5 w-3.5" />
                          )}
                          {isPlaying ? "Pause" : "Preview"}
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => onSelectVoice(voice)}
                        className={`inline-flex min-h-[34px] sm:min-h-0 items-center gap-1 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          isActive
                            ? "bg-slate-900 text-white"
                            : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 hover:text-slate-900"
                        }`}
                      >
                        {isActive ? "Active Voice" : "Use Voice"}
                      </button>

                      {!isBuiltIn && (
                        <button
                          type="button"
                          onClick={() => onDeleteVoice(voice.id)}
                          aria-label={`Delete ${voice.name}`}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-red-50 hover:text-red-600 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* TAB 3: Saved Audio Takes */}
      {activeTab === "audio" && (
        <>
          {filteredTakes.length === 0 ? (
            <div className="rounded-lg bg-slate-50 px-6 py-8 text-center">
              <AudioLines className="mx-auto h-5 w-5 text-slate-400" />
              <p className="mt-2 text-sm font-medium text-slate-700">
                No saved audio takes yet
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Click Save on any take in Generated Takes to archive audio and subtitles here.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {filteredTakes.map((take) => {
                const isPlaying = playingAudioId === take.id;
                const ext = getExtForMime(take.mimeType).toUpperCase();
                return (
                  <div
                    key={take.id}
                    className="py-3.5 first:pt-1 last:pb-1 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs font-mono-num text-slate-500">
                        <span className="font-sans font-semibold text-slate-900">
                          {take.title || take.voiceUsed}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{take.durationSeconds.toFixed(2)}s</span>
                        <span aria-hidden="true">·</span>
                        <span>{take.voiceUsed}</span>
                        <span aria-hidden="true">·</span>
                        <span>{ext}</span>
                        {take.channels && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="capitalize font-sans">{take.channels}</span>
                          </>
                        )}
                        {take.subtitles && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-sans text-emerald-700 font-medium">
                              <BookmarkCheck className="inline h-3 w-3 mr-0.5 -mt-0.5" />
                              Subtitles
                            </span>
                          </>
                        )}
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-slate-600 line-clamp-2">
                        {take.text}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => togglePlayAudio(take.id, take.audioUrl)}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        {isPlaying ? (
                          <Pause className="h-3.5 w-3.5" />
                        ) : (
                          <Play className="h-3.5 w-3.5" />
                        )}
                        {isPlaying ? "Pause" : "Play"}
                      </button>

                      <button
                        type="button"
                        onClick={() => handleDownloadTakeAudio(take)}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Download className="h-3.5 w-3.5" />
                        {ext}
                      </button>

                      {take.subtitles && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleDownloadSubtitle(take, "srt")}
                            className="inline-flex items-center rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            .SRT
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDownloadSubtitle(take, "ass")}
                            className="inline-flex items-center rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            .ASS
                          </button>
                        </>
                      )}

                      <button
                        type="button"
                        onClick={() => {
                          onRestoreTakeToSession(take);
                          triggerFeedback(take.id);
                        }}
                        title="Open in Generated Takes for trimming or editing"
                        className="inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        {feedbackId === take.id ? "Opened" : "Load"}
                      </button>

                      <button
                        type="button"
                        onClick={() => onDeleteSavedTake(take.id)}
                        aria-label="Delete saved take"
                        className="inline-flex items-center justify-center rounded-md p-1.5 text-slate-400 transition-colors hover:bg-red-50 hover:text-red-600 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}
    </section>
  );
}

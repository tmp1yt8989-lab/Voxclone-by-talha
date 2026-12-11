import { ReactNode, useState } from "react";
import { BookmarkPlus, Check, ChevronDown, Loader2, Volume2, Wand2 } from "lucide-react";
import { AllowedVoice, AudioOutputFormat, PlanTier } from "../types";

const BASE_VOICES: { id: AllowedVoice; note: string }[] = [
  { id: "Puck", note: "Bright energetic tenor" },
  { id: "Fenrir", note: "Deep bold narrator" },
  { id: "Charon", note: "Calm steady baritone" },
  { id: "Zephyr", note: "Crisp upbeat female" },
  { id: "Kore", note: "Warm clear female" },
];

const SAMPLE_SCRIPTS: { label: string; text: string }[] = [
  {
    label: "তালহা (বাংলা)",
    text: "এই সাতজন একসাথে হলে মানুষ শুধু একটাই কথা বলে। আমি তালহা। একা থাকলে একদম চুপ, আর বন্ধুরা পাশে থাকলে কনফিডেন্স আসমানে।",
  },
  {
    label: "Story Hook",
    text: "In this city, every mirror showed your future for five seconds. Nobody dared to look twice, until a kid named Leo noticed his reflection wasn't copying him anymore.",
  },
  {
    label: "Twist Continuation",
    text: "Brian tried to press play on the shattered remote, but the battery rolled straight into the storm drain. Now the whole schoolyard was frozen in silence, and the bell was about to ring.",
  },
  {
    label: "Creator Intro",
    text: "Wait until you see what happens when you drop a single ice cube into boiling caramel. Most people think it explodes, but the actual reaction is way crazier.",
  },
  {
    label: "Doraemon HI",
    text: "अरे नोबिता! रोना बंद करो यार! देखो मेरे फोर-डी पॉकेट में आज तुम्हारे लिए एक कमाल का नया गैजेट है!",
  },
  {
    label: "Shinchan HI",
    text: "अरे मम्मी! मैं तो बस थोड़ी सी शरारत कर रहा था! जल्दी से मुझे चोकोचिप्स दे दो ना!",
  },
  {
    label: "Hattori HI",
    text: "डिन-डिन-डिन! चिंता मत करो केनिची, मैं हूँ न तुम्हारा दोस्त निंजा हथौड़ी!",
  },
  {
    label: "Bangla Horror",
    text: "গভীর রাত। বাইরে ঝমঝম করে বৃষ্টি পড়ছে, আর ঠিক তখনই পুরোনো বাড়ির সিঁড়ির নিচে কার যেন ধীর পায়ের শব্দ শোনা গেল...",
  },
];

interface ScriptStudioProps {
  studioMode: "single" | "batch";
  onChangeStudioMode: (mode: "single" | "batch") => void;
  batchNode: ReactNode;
  batchCount: number;
  scriptText: string;
  onChangeScriptText: (val: string) => void;
  voiceName: AllowedVoice;
  recommendedVoice: AllowedVoice;
  onChangeVoiceName: (v: AllowedVoice) => void;
  stylePrompt: string;
  onChangeStylePrompt: (val: string) => void;
  voiceInstruction: string;
  onChangeVoiceInstruction: (val: string) => void;
  pace: number;
  onChangePace: (val: number) => void;
  pitchSemitones: number;
  onChangePitchSemitones: (val: number) => void;
  broadcastEq: boolean;
  onChangeBroadcastEq: (val: boolean) => void;
  autoSubtitles: boolean;
  onChangeAutoSubtitles: (val: boolean) => void;
  outputFormat: AudioOutputFormat;
  onChangeOutputFormat: (fmt: AudioOutputFormat) => void;
  isStereo: boolean;
  onChangeIsStereo: (val: boolean) => void;
  maxWordsPerGeneration: number | null;
  maxWordsPerDay?: number | null;
  dailyWordsUsed?: number;
  quotaPeriod?: "daily" | "monthly";
  allowOgg: boolean;
  allowStereo: boolean;
  planName: string;
  onRequestUpgrade: (planId: PlanTier) => void;
  isGenerating: boolean;
  isAdapting: boolean;
  errorMessage: string | null;
  onGenerate: () => void;
  onAdaptScript: () => void;
  onResetTuning: () => void;
  onSaveToLibrary: () => void;
}

export default function ScriptStudio({
  studioMode,
  onChangeStudioMode,
  batchNode,
  batchCount,
  scriptText,
  onChangeScriptText,
  voiceName,
  recommendedVoice,
  onChangeVoiceName,
  stylePrompt,
  onChangeStylePrompt,
  voiceInstruction,
  onChangeVoiceInstruction,
  pace,
  onChangePace,
  pitchSemitones,
  onChangePitchSemitones,
  broadcastEq,
  onChangeBroadcastEq,
  autoSubtitles,
  onChangeAutoSubtitles,
  outputFormat,
  onChangeOutputFormat,
  isStereo,
  onChangeIsStereo,
  maxWordsPerGeneration,
  maxWordsPerDay = null,
  dailyWordsUsed = 0,
  quotaPeriod = "monthly",
  allowOgg,
  allowStereo,
  planName,
  onRequestUpgrade,
  isGenerating,
  isAdapting,
  errorMessage,
  onGenerate,
  onAdaptScript,
  onResetTuning,
  onSaveToLibrary,
}: ScriptStudioProps) {
  const [showStylePrompt, setShowStylePrompt] = useState(false);
  const [justSaved, setJustSaved] = useState(false);

  const words = scriptText.trim() ? scriptText.trim().split(/\s+/).filter(Boolean).length : 0;
  const estimatedSeconds = words > 0 ? Math.max(1, Math.round((words / (175 * pace)) * 60)) : 0;
  const activeVoiceNote = BASE_VOICES.find((v) => v.id === voiceName)?.note || "";
  const remainingDailyWords =
    maxWordsPerDay !== null ? Math.max(0, maxWordsPerDay - dailyWordsUsed) : null;
  const exceedsPerGen =
    maxWordsPerGeneration !== null && words > maxWordsPerGeneration;
  const exceedsDaily =
    remainingDailyWords !== null && words > remainingDailyWords;
  const exceedsWordLimit = exceedsPerGen || exceedsDaily;
  const recommendedUpgradeTier: PlanTier =
    maxWordsPerGeneration !== null && words > 1000 ? "pro" : "standard";

  const insertCue = (cue: string) => {
    const trimmed = scriptText.trimEnd();
    onChangeScriptText(trimmed ? `${trimmed} ${cue} ` : `${cue} `);
  };

  return (
    <section
      id="script-studio"
      className="rounded-xl border border-slate-200/90 bg-white p-4 sm:p-6 flex flex-col gap-5 sm:gap-6 min-w-0"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
        <div className="min-w-0">
          <h2 className="text-base sm:text-lg font-semibold text-slate-900">Script Studio</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            {studioMode === "single"
              ? "Write or paste narration text to synthesize speech in the active reference voice."
              : "Upload .txt or .csv scripts to generate narration audio for every row in one session."}
          </p>
        </div>

        <div className="grid grid-cols-2 sm:flex items-center gap-0.5 rounded-lg bg-slate-100 p-0.5 w-full sm:w-auto shrink-0">
          <button
            type="button"
            onClick={() => onChangeStudioMode("single")}
            className={`min-h-[36px] sm:min-h-0 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              studioMode === "single"
                ? "bg-white text-slate-900 shadow-xs"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            Single Script
          </button>
          <button
            type="button"
            onClick={() => onChangeStudioMode("batch")}
            className={`min-h-[36px] sm:min-h-0 rounded-md px-3 py-1.5 text-xs font-medium transition-colors font-mono-num whitespace-nowrap shrink-0 cursor-pointer ${
              studioMode === "batch"
                ? "bg-white text-slate-900 shadow-xs"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            {batchCount > 0 ? `Batch Queue (${batchCount})` : "Batch Queue"}
          </button>
        </div>
      </div>

      {studioMode === "batch" ? (
        batchNode
      ) : (
        <div className="min-w-0">
          <div className="mb-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <label htmlFor="narration-script" className="text-xs font-medium text-slate-700 shrink-0">
              Narration Script
            </label>
            <div className="flex items-center gap-1 overflow-x-auto no-scrollbar pb-1 sm:pb-0 sm:flex-wrap sm:justify-end max-w-full">
              <span className="text-[11px] text-slate-400 mr-1 shrink-0">Samples:</span>
              {SAMPLE_SCRIPTS.map((sample) => (
                <button
                  key={sample.label}
                  type="button"
                  onClick={() => onChangeScriptText(sample.text)}
                  className="min-h-[32px] sm:min-h-0 rounded-md bg-slate-50 sm:bg-transparent px-2.5 sm:px-2 py-1 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {sample.label}
                </button>
              ))}
            </div>
          </div>

          <textarea
            id="narration-script"
            rows={5}
            value={scriptText}
            onChange={(e) => onChangeScriptText(e.target.value)}
            placeholder="Type or paste the new script you want spoken in this voice..."
            className="w-full rounded-lg border border-slate-200 bg-white px-4 py-3 text-[15px] leading-relaxed text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
          />

          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <div className="flex items-center gap-1">
                {["<breath>", "<gasp>", "<laugh>"].map((cue) => (
                  <button
                    key={cue}
                    type="button"
                    onClick={() => insertCue(cue)}
                    className="rounded px-1.5 py-0.5 font-mono-num text-[11px] text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {cue}
                  </button>
                ))}
              </div>
              <span className="text-slate-200" aria-hidden="true">
                |
              </span>
              <span className="font-mono-num text-xs text-slate-400">
                {words} words · ~{estimatedSeconds}s
              </span>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  onSaveToLibrary();
                  setJustSaved(true);
                  setTimeout(() => setJustSaved(false), 1500);
                }}
                disabled={!scriptText.trim()}
                className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {justSaved ? (
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                ) : (
                  <BookmarkPlus className="h-3.5 w-3.5" />
                )}
                {justSaved ? "Saved" : "Save to Library"}
              </button>

              <button
                type="button"
                onClick={onAdaptScript}
                disabled={isAdapting || !scriptText.trim()}
                className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {isAdapting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Wand2 className="h-3.5 w-3.5" />
                )}
                {isAdapting ? "Adapting..." : "Match Shorts Pacing"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Acoustic & Voice Design Controls */}
      <div className="border-t border-slate-100 pt-5 flex flex-col gap-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs">
            <span className="font-semibold text-slate-900">Voice &amp; Delivery</span>
            <span className="text-slate-300" aria-hidden="true">·</span>
            <span className="text-slate-500">{activeVoiceNote}</span>
          </div>
          <button
            type="button"
            onClick={onResetTuning}
            className="text-xs font-medium text-slate-500 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Reset Match
          </button>
        </div>

        {/* Base Voice Segmented Control */}
        <div className="grid grid-cols-3 sm:grid-cols-5 gap-1 rounded-lg bg-slate-100 p-1">
          {BASE_VOICES.map((v) => {
            const selected = voiceName === v.id;
            const isRec = v.id === recommendedVoice;
            return (
              <button
                key={v.id}
                type="button"
                onClick={() => onChangeVoiceName(v.id)}
                className={`min-h-[36px] sm:min-h-0 rounded-md px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap truncate cursor-pointer ${
                  selected
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {v.id}
                {isRec ? " *" : ""}
              </button>
            );
          })}
        </div>

        {/* Pace & Pitch Sliders */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div>
            <div className="mb-2 flex items-center justify-between text-xs">
              <label htmlFor="pace-slider" className="font-medium text-slate-700">
                Speaking Tempo
              </label>
              <span className="font-mono-num font-semibold text-slate-900">
                {pace.toFixed(2)}x
              </span>
            </div>
            <input
              id="pace-slider"
              type="range"
              min="0.85"
              max="1.40"
              step="0.02"
              value={pace}
              onChange={(e) => onChangePace(parseFloat(e.target.value))}
              className="studio-slider w-full"
            />
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between text-xs">
              <label htmlFor="pitch-slider" className="font-medium text-slate-700">
                Pitch Offset
              </label>
              <span className="font-mono-num font-semibold text-slate-900">
                {pitchSemitones > 0 ? `+${pitchSemitones.toFixed(1)}` : pitchSemitones.toFixed(1)} st
              </span>
            </div>
            <input
              id="pitch-slider"
              type="range"
              min="-4.0"
              max="4.0"
              step="0.2"
              value={pitchSemitones}
              onChange={(e) => onChangePitchSemitones(parseFloat(e.target.value))}
              className="studio-slider w-full"
            />
          </div>
        </div>

        {/* Compact Options Row */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-5">
            <label className="flex items-center gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={broadcastEq}
                onChange={(e) => onChangeBroadcastEq(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
              />
              <span className="text-xs font-medium text-slate-700">Broadcast EQ</span>
            </label>

            <label className="flex items-center gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={autoSubtitles}
                onChange={(e) => onChangeAutoSubtitles(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
              />
              <span className="text-xs font-medium text-slate-700">
                Auto Subtitles (.SRT / .ASS)
              </span>
            </label>

            <label className="flex items-center gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={isStereo && allowStereo}
                onChange={(e) => {
                  if (!allowStereo) {
                    onRequestUpgrade("standard");
                    return;
                  }
                  onChangeIsStereo(e.target.checked);
                }}
                className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
              />
              <span className="text-xs font-medium text-slate-700">
                Stereo Output{" "}
                <span className="text-slate-400 font-normal">
                  ({!allowStereo ? "Standard+" : isStereo ? "Stereo" : "Mono"})
                </span>
              </span>
            </label>
          </div>

          <div className="flex items-center gap-0.5 rounded-lg bg-slate-100 p-0.5">
            {(["wav", "mp3", "ogg"] as const).map((fmt) => {
              const locked = fmt === "ogg" && !allowOgg;
              return (
                <button
                  key={fmt}
                  type="button"
                  onClick={() => {
                    if (locked) {
                      onRequestUpgrade("standard");
                      return;
                    }
                    onChangeOutputFormat(fmt);
                  }}
                  title={locked ? "OGG export requires Standard (৳50) or Pro (৳200)" : undefined}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium uppercase transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    outputFormat === fmt
                      ? "bg-white text-slate-900 shadow-xs"
                      : locked
                        ? "text-slate-400 hover:text-slate-700"
                        : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {fmt}
                </button>
              );
            })}
          </div>
        </div>

        {/* Collapsible Style Direction Prompt */}
        <div>
          <button
            type="button"
            onClick={() => setShowStylePrompt((v) => !v)}
            className="flex w-full items-center justify-between gap-3 rounded-lg bg-slate-50 px-3 py-2.5 sm:py-2 text-left text-xs transition-colors hover:bg-slate-100/80 cursor-pointer"
          >
            <span className="font-medium text-slate-700 shrink-0">Style Direction Prompt</span>
            <span className="flex items-center justify-end gap-2 min-w-0 flex-1 text-slate-400">
              {!showStylePrompt && (
                <span className="truncate max-w-[140px] sm:max-w-[260px] md:max-w-[340px]">
                  {stylePrompt}
                </span>
              )}
              <ChevronDown
                className={`h-3.5 w-3.5 shrink-0 transition-transform ${
                  showStylePrompt ? "rotate-180" : ""
                }`}
              />
            </span>
          </button>

          {showStylePrompt && (
            <textarea
              id="style-prompt"
              rows={2}
              value={stylePrompt}
              onChange={(e) => onChangeStylePrompt(e.target.value)}
              className="mt-2 w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-xs leading-relaxed text-slate-700 focus:border-blue-600 focus:outline-none"
            />
          )}
        </div>
      </div>

      {/* Optional Voice Instruction Box (AI-reviewed before TTS synthesis) */}
      <div className="border-t border-slate-100 pt-4 flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <label
              htmlFor="voice-instruction"
              className="text-xs font-semibold text-slate-800"
            >
              Voice Instruction
            </label>
            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-500">
              Optional
            </span>
          </div>
          {voiceInstruction.trim() && (
            <button
              type="button"
              onClick={() => onChangeVoiceInstruction("")}
              className="text-[11px] font-medium text-slate-400 hover:text-slate-700 transition-colors cursor-pointer"
            >
              Clear
            </button>
          )}
        </div>
        <textarea
          id="voice-instruction"
          rows={2}
          maxLength={1000}
          value={voiceInstruction}
          onChange={(e) => onChangeVoiceInstruction(e.target.value)}
          placeholder="Optional: Write how you want the voice to sound (e.g. 'একটু ধীরে ও গভীর সাসপেন্স নিয়ে বলো', 'Speak cheerfully with excited energy and brief pauses')..."
          className="w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-xs leading-relaxed text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
        />
        <p className="text-[11px] text-slate-500 leading-snug">
          When filled, AI reviews your instruction first and directs the voice generator on tone, pacing, emotion, and delivery before creating the audio.
        </p>
      </div>

      {errorMessage && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
        >
          {errorMessage}
        </div>
      )}

      {/* Primary Generate Bar */}
      {studioMode === "single" && (
        <div className="border-t border-slate-100 pt-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span
              className={`font-mono-num ${
                exceedsWordLimit ? "font-semibold text-amber-700" : "text-slate-400"
              }`}
            >
              {quotaPeriod === "daily" && maxWordsPerDay !== null
                ? `${words.toLocaleString()}w script · ${remainingDailyWords?.toLocaleString() ?? 0} / ${maxWordsPerDay.toLocaleString()}w left today (${planName} · resets daily)`
                : maxWordsPerGeneration === null
                  ? `${words.toLocaleString()} words · Unlimited (${planName})`
                  : `${words.toLocaleString()} / ${maxWordsPerGeneration.toLocaleString()} words per script (${planName})`}
            </span>
            {exceedsWordLimit && (
              <button
                type="button"
                onClick={() => onRequestUpgrade(recommendedUpgradeTier)}
                className="font-medium text-blue-600 hover:text-blue-700 underline cursor-pointer"
              >
                Increase via bKash
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={onGenerate}
            disabled={isGenerating || !scriptText.trim()}
            className="inline-flex min-h-[44px] sm:min-h-0 w-full sm:w-auto items-center justify-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {isGenerating ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Volume2 className="h-4 w-4" />
            )}
            {isGenerating
              ? voiceInstruction.trim()
                ? "Reviewing & Generating..."
                : "Generating Voice..."
              : "Generate Your Voice"}
          </button>
        </div>
      )}
    </section>
  );
}

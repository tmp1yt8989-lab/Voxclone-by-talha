import {
  Check,
  ChevronLeft,
  ChevronRight,
  FileAudio,
  Link2,
  Loader2,
  Play,
  SlidersHorizontal,
  Upload,
  Volume2,
  X,
} from "lucide-react";
import { DragEvent, useEffect, useRef, useState } from "react";
import { VoiceProfile } from "../types";
import { getLanguageTagClasses, getVoiceCategory, getVoiceLanguage } from "../utils/voiceLabels";

interface OnboardingModalProps {
  isOpen: boolean;
  onClose: () => void;
  profiles: VoiceProfile[];
  activeProfile: VoiceProfile;
  stylePrompt: string;
  scriptText: string;
  autoSubtitles: boolean;
  noiseReduction: boolean;
  isUploading: boolean;
  isGenerating: boolean;
  errorMessage: string | null;
  onSelectProfile: (id: string) => void;
  onUploadFile: (file: File) => Promise<boolean>;
  onImportYoutube: (youtubeUrl: string) => Promise<boolean>;
  onChangeNoiseReduction: (val: boolean) => void;
  onChangeStylePrompt: (val: string) => void;
  onApplyProfileToStudio: () => void;
  onChangeScriptText: (val: string) => void;
  onChangeAutoSubtitles: (val: boolean) => void;
  onGenerateFirstScript: () => Promise<boolean>;
}

const STEPS = [
  { id: 1, title: "Upload Reference Video", shortTitle: "Reference" },
  { id: 2, title: "Apply Extracted Style Prompt", shortTitle: "Style" },
  { id: 3, title: "Generate First Script", shortTitle: "Generate" },
] as const;

export default function OnboardingModal({
  isOpen,
  onClose,
  profiles,
  activeProfile,
  stylePrompt,
  scriptText,
  autoSubtitles,
  noiseReduction,
  isUploading,
  isGenerating,
  errorMessage,
  onSelectProfile,
  onUploadFile,
  onImportYoutube,
  onChangeNoiseReduction,
  onChangeStylePrompt,
  onApplyProfileToStudio,
  onChangeScriptText,
  onChangeAutoSubtitles,
  onGenerateFirstScript,
}: OnboardingModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [isDragging, setIsDragging] = useState(false);
  const [youtubeUrl, setYoutubeUrl] = useState("");
  const [appliedConfirmed, setAppliedConfirmed] = useState(false);
  const [generatedConfirmed, setGeneratedConfirmed] = useState(false);

  // Close on Escape key
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleFilePicked = async (file: File | undefined) => {
    if (!file) return;
    const ok = await onUploadFile(file);
    if (ok) {
      setAppliedConfirmed(false);
      setStep(2);
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void handleFilePicked(file);
    }
  };

  const handlePlaySample = (url: string) => {
    const audio = previewAudioRef.current;
    if (!audio) return;
    if (audio.src.endsWith(url) && !audio.paused) {
      audio.pause();
      return;
    }
    audio.src = url;
    audio.play().catch(() => undefined);
  };

  const handleApplyAndContinue = () => {
    onApplyProfileToStudio();
    setAppliedConfirmed(true);
    setStep(3);
  };

  const handleGenerateAndConfirm = async () => {
    const ok = await onGenerateFirstScript();
    if (ok) {
      setGeneratedConfirmed(true);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-2 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="onboarding-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <audio ref={previewAudioRef} />

      <div className="w-full max-w-2xl rounded-xl border border-slate-200 bg-white shadow-xl overflow-hidden flex flex-col max-h-[94dvh] sm:max-h-[90vh]">
        {/* Modal Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-100 px-4 sm:px-6 py-3.5 sm:py-4">
          <div className="min-w-0">
            <p className="font-mono-num text-xs font-medium text-slate-500">
              Step {step} of 3
            </p>
            <h2
              id="onboarding-modal-title"
              className="mt-0.5 font-display text-base sm:text-lg font-semibold text-slate-900"
            >
              Quick Start: Clone Style &amp; Narrate
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close guide"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Stepper Bar */}
        <div className="grid grid-cols-3 border-b border-slate-100 bg-slate-50/70">
          {STEPS.map((s) => {
            const isCurrent = step === s.id;
            const isComplete = step > s.id;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => setStep(s.id)}
                className={`flex items-center justify-center sm:justify-start gap-1.5 sm:gap-2 px-2 sm:px-4 py-3 text-left text-xs font-medium transition-colors border-b-2 cursor-pointer ${
                  isCurrent
                    ? "border-blue-600 bg-white text-slate-900"
                    : "border-transparent text-slate-500 hover:text-slate-800"
                }`}
              >
                <span
                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full font-mono-num text-[11px] font-semibold ${
                    isCurrent
                      ? "bg-blue-600 text-white"
                      : isComplete
                        ? "bg-emerald-600 text-white"
                        : "bg-slate-200 text-slate-600"
                  }`}
                >
                  {isComplete ? <Check className="h-3 w-3" /> : s.id}
                </span>
                <span className="sm:hidden truncate">{s.shortTitle}</span>
                <span className="hidden sm:inline truncate">{s.title}</span>
              </button>
            );
          })}
        </div>

        {/* Step Body */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 sm:py-5 flex flex-col gap-4 sm:gap-5">
          {step === 1 && (
            <>
              <p className="text-sm leading-relaxed text-slate-600">
                Upload a short reference video or audio clip to extract its speaker vocal
                fingerprint, or choose one of your saved presets below to preview it.
              </p>

              {/* Upload Dropzone */}
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={handleDrop}
                className={`rounded-lg border border-dashed px-5 py-6 text-center transition-colors ${
                  isDragging
                    ? "border-blue-600 bg-blue-50/50"
                    : "border-slate-300 bg-slate-50/60 hover:border-slate-400"
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="video/*,audio/*"
                  className="hidden"
                  onChange={(e) => void handleFilePicked(e.target.files?.[0])}
                />

                <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700">
                  {isUploading ? (
                    <Loader2 className="h-5 w-5 animate-spin text-blue-600" />
                  ) : (
                    <Upload className="h-5 w-5" />
                  )}
                </div>

                <p className="mt-3 text-sm font-semibold text-slate-900">
                  {isUploading
                    ? "Extracting audio & analyzing voice style..."
                    : "Drop a reference MP4, MOV, MP3, or WAV file"}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Best results with 15–45 seconds of clear narration speech.
                </p>

                <button
                  type="button"
                  disabled={isUploading}
                  onClick={() => fileInputRef.current?.click()}
                  className="mt-4 inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <FileAudio className="h-3.5 w-3.5" />
                  {isUploading ? "Analyzing..." : "Choose Video / Audio File"}
                </button>
              </div>

              {/* Or Import from Public YouTube Link */}
              <div className="rounded-lg border border-slate-200 bg-white px-4 py-3 flex flex-col gap-2">
                <label
                  htmlFor="onboarding-youtube-url"
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-800"
                >
                  <Link2 className="h-3.5 w-3.5 text-slate-400" />
                  Or clone from a public YouTube link
                </label>
                <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                  <input
                    id="onboarding-youtube-url"
                    type="url"
                    value={youtubeUrl}
                    onChange={(e) => setYoutubeUrl(e.target.value)}
                    placeholder="https://www.youtube.com/watch?v=..."
                    disabled={isUploading}
                    className="h-9 min-w-0 w-full sm:flex-1 rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={isUploading || !youtubeUrl.trim()}
                    onClick={async () => {
                      const ok = await onImportYoutube(youtubeUrl.trim());
                      if (ok) {
                        setYoutubeUrl("");
                        setAppliedConfirmed(false);
                        setStep(2);
                      }
                    }}
                    className="inline-flex h-9 w-full sm:w-auto items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {isUploading ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Link2 className="h-3.5 w-3.5" />
                    )}
                    {isUploading ? "Listening..." : "Add YouTube Voice"}
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between gap-4 rounded-lg bg-slate-50 px-3.5 py-2.5">
                <div className="min-w-0">
                  <div className="text-xs font-medium text-slate-800">Noise Reduction</div>
                  <p className="text-[11px] text-slate-500">
                    Automatically remove background noise when processing uploaded audio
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

              {/* Saved Presets Quick Picker */}
              <div>
                <div className="mb-2 flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-700">
                    Or select a ready voice model
                  </span>
                  <span className="font-mono-num text-slate-400">
                    {profiles.length} available
                  </span>
                </div>

                <div className="flex flex-col gap-2 max-h-56 overflow-y-auto pr-0.5">
                  {profiles.map((item) => {
                    const selected = item.id === activeProfile.id;
                    const lang = getVoiceLanguage(item);
                    const cat = getVoiceCategory(item);
                    return (
                      <div
                        key={item.id}
                        className={`flex items-center justify-between gap-3 rounded-lg border px-3.5 py-2.5 transition-colors ${
                          selected
                            ? "border-blue-600 bg-blue-50/50"
                            : "border-slate-200 bg-white"
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            onSelectProfile(item.id);
                            setAppliedConfirmed(false);
                          }}
                          className="flex-1 text-left min-w-0 cursor-pointer"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="text-xs font-semibold text-slate-900 truncate">
                              {item.name}
                            </span>
                            <span
                              className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold shrink-0 ${getLanguageTagClasses(
                                lang
                              )}`}
                            >
                              {lang}
                            </span>
                          </div>
                          <div className="mt-0.5 font-mono-num text-[11px] text-slate-500 truncate">
                            {cat} · {item.recommendedBaseVoice} · {item.recommendedPace.toFixed(2)}x ·{" "}
                            {item.characteristics.emotion}
                          </div>
                        </button>

                        {item.referenceAudioUrl ? (
                          <button
                            type="button"
                            onClick={() => handlePlaySample(item.referenceAudioUrl)}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                          >
                            <Play className="h-3 w-3" />
                            Preview
                          </button>
                        ) : (
                          <span className="font-mono-num text-[11px] text-slate-400 px-2 shrink-0">
                            {item.youtubeEmbedUrl ? "YouTube" : lang}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </>
          )}

          {step === 2 && (
            <>
              <p className="text-sm leading-relaxed text-slate-600">
                Review the acoustic profile extracted from{" "}
                <span className="font-medium text-slate-900">{activeProfile.name}</span>.
                You can refine the Voice Style Direction Prompt below before applying it to
                your script workspace.
              </p>

              {/* Extracted Parameters Summary */}
              <div className="rounded-lg border border-slate-200 bg-slate-50/60 px-4 py-3">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-800 mb-2">
                  <SlidersHorizontal className="h-3.5 w-3.5 text-slate-500" />
                  Calibrated Acoustic Targets
                </div>
                <div className="grid grid-cols-3 gap-4 text-xs">
                  <div>
                    <div className="text-slate-500">Base Voice</div>
                    <div className="mt-0.5 font-mono-num font-semibold text-slate-900">
                      {activeProfile.recommendedBaseVoice}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Tempo</div>
                    <div className="mt-0.5 font-mono-num font-semibold text-slate-900">
                      {activeProfile.recommendedPace.toFixed(2)}x
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Pitch Offset</div>
                    <div className="mt-0.5 font-mono-num font-semibold text-slate-900">
                      {activeProfile.recommendedPitchSemitones > 0
                        ? `+${activeProfile.recommendedPitchSemitones.toFixed(1)}`
                        : activeProfile.recommendedPitchSemitones.toFixed(1)}{" "}
                      st
                    </div>
                  </div>
                </div>
              </div>

              {/* Editable Style Prompt */}
              <div>
                <label
                  htmlFor="modal-style-prompt"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  Extracted Voice Style Direction Prompt
                </label>
                <textarea
                  id="modal-style-prompt"
                  rows={4}
                  value={stylePrompt}
                  onChange={(e) => {
                    onChangeStylePrompt(e.target.value);
                    setAppliedConfirmed(false);
                  }}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-sm leading-relaxed text-slate-800 focus:border-blue-600 focus:outline-none"
                />
                <p className="mt-1.5 text-xs text-slate-500">
                  Cadence: {activeProfile.characteristics.cadence} · Timbre:{" "}
                  {activeProfile.characteristics.timbre}
                </p>
              </div>
            </>
          )}

          {step === 3 && (
            <>
              <p className="text-sm leading-relaxed text-slate-600">
                Your voice style prompt and calibrated settings for{" "}
                <span className="font-medium text-slate-900">{activeProfile.name}</span> are
                loaded. Write or customize your first script below and generate your first
                narration clip.
              </p>

              <div>
                <label
                  htmlFor="modal-first-script"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  Your First Narration Script
                </label>
                <textarea
                  id="modal-first-script"
                  rows={4}
                  value={scriptText}
                  onChange={(e) => onChangeScriptText(e.target.value)}
                  placeholder="Enter your story or narration script..."
                  className="w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-sm leading-relaxed text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>

              <label className="flex items-center gap-2.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={autoSubtitles}
                  onChange={(e) => onChangeAutoSubtitles(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                />
                <span className="text-xs font-medium text-slate-700">
                  Also generate word-by-word Shorts subtitles (.SRT &amp; .ASS)
                </span>
              </label>

              {generatedConfirmed && (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-800 flex items-center justify-between gap-3">
                  <span>
                    Audio generated and added to Generated Takes in the main workspace.
                  </span>
                  <button
                    type="button"
                    onClick={onClose}
                    className="font-semibold text-emerald-900 underline whitespace-nowrap shrink-0"
                  >
                    Open Workspace
                  </button>
                </div>
              )}
            </>
          )}

          {errorMessage && (
            <div
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-800"
            >
              {errorMessage}
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-4 border-t border-slate-100 bg-slate-50/60 px-4 sm:px-6 py-3.5">
          <div>
            {step > 1 ? (
              <button
                type="button"
                onClick={() => setStep((s) => (s === 3 ? 2 : 1))}
                className="inline-flex min-h-[36px] sm:min-h-0 items-center gap-1 rounded-lg px-3 py-2 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-200/60 hover:text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                Back
              </button>
            ) : (
              <button
                type="button"
                onClick={onClose}
                className="min-h-[36px] sm:min-h-0 rounded-lg px-3 py-2 text-xs font-medium text-slate-500 transition-colors hover:text-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
              >
                Skip Guide
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:gap-2.5 max-w-full">
            {step === 1 && (
              <button
                type="button"
                onClick={() => setStep(2)}
                disabled={isUploading}
                className="inline-flex min-h-[38px] sm:min-h-0 max-w-[230px] sm:max-w-none items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 sm:px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span className="truncate">Continue with {activeProfile.name}</span>
                <ChevronRight className="h-3.5 w-3.5 shrink-0" />
              </button>
            )}

            {step === 2 && (
              <button
                type="button"
                onClick={handleApplyAndContinue}
                className="inline-flex min-h-[38px] sm:min-h-0 items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 sm:px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-700 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {appliedConfirmed ? "Applied — Go to Script" : "Apply Style to Script Studio"}
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            )}

            {step === 3 && (
              <>
                <button
                  type="button"
                  onClick={onClose}
                  className="min-h-[38px] sm:min-h-0 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Done
                </button>
                <button
                  type="button"
                  onClick={() => void handleGenerateAndConfirm()}
                  disabled={isGenerating || !scriptText.trim()}
                  className="inline-flex min-h-[38px] sm:min-h-0 items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 sm:px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {isGenerating ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Volume2 className="h-3.5 w-3.5" />
                  )}
                  {isGenerating ? "Generating..." : "Generate First Script"}
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

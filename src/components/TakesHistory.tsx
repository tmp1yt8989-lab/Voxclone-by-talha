import {
  Bookmark,
  BookmarkCheck,
  Captions,
  Copy,
  Download,
  GitCompareArrows,
  Loader2,
  Scissors,
  Trash2,
} from "lucide-react";
import { useState } from "react";
import { GeneratedTake } from "../types";
import { trimTakeAudio } from "../utils/audioTrim";
import WaveformTrimmer from "./WaveformTrimmer";

interface TakesHistoryProps {
  takes: GeneratedTake[];
  savedTakeIds: Set<string>;
  subtitleLoadingId: string | null;
  onDeleteTake: (id: string) => void;
  onSaveTakeToLibrary: (take: GeneratedTake) => void;
  onTriggerReferencePlay: () => void;
  onGenerateSubtitles: (takeId: string) => void;
  onChangeWordsPerCue: (takeId: string, wordsPerCue: number) => void;
  onApplyTrim: (takeId: string, startSeconds: number, endSeconds: number) => Promise<void>;
}

export default function TakesHistory({
  takes,
  savedTakeIds,
  subtitleLoadingId,
  onDeleteTake,
  onSaveTakeToLibrary,
  onTriggerReferencePlay,
  onGenerateSubtitles,
  onChangeWordsPerCue,
  onApplyTrim,
}: TakesHistoryProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [abCompareTakeId, setAbCompareTakeId] = useState<string | null>(null);
  const [takePlaySignals, setTakePlaySignals] = useState<Record<string, number>>({});
  const [playheadTimes, setPlayheadTimes] = useState<Record<string, number>>({});
  const [expandedCuesId, setExpandedCuesId] = useState<string | null>(null);

  const [openTrimId, setOpenTrimId] = useState<string | null>(null);
  const [trimRanges, setTrimRanges] = useState<Record<string, { start: number; end: number }>>({});
  const [durationById, setDurationById] = useState<Record<string, number>>({});
  const [applyingTrimId, setApplyingTrimId] = useState<string | null>(null);
  const [downloadingTrimId, setDownloadingTrimId] = useState<string | null>(null);
  const [trimError, setTrimError] = useState<string | null>(null);

  const handleCopyText = async (take: GeneratedTake) => {
    try {
      await navigator.clipboard.writeText(take.text);
      setCopiedId(take.id);
      setTimeout(() => setCopiedId(null), 1500);
    } catch {
      // Ignore clipboard failure
    }
  };

  const getEffectiveTrim = (take: GeneratedTake) => {
    const dur = Math.max(0.25, durationById[take.id] || take.durationSeconds || 1);
    const saved = trimRanges[take.id];
    const start = saved ? Math.max(0, Math.min(dur - 0.25, saved.start)) : 0;
    const end = saved ? Math.min(dur, Math.max(start + 0.25, saved.end)) : dur;
    const isTrimmed = start > 0.02 || end < dur - 0.02;
    return { dur, start, end, isTrimmed };
  };

  const getExtForMime = (mimeType: GeneratedTake["mimeType"]) =>
    mimeType === "audio/mpeg" ? "mp3" : mimeType === "audio/ogg" ? "ogg" : "wav";

  const handleDownloadAudio = async (take: GeneratedTake, index: number) => {
    const ext = getExtForMime(take.mimeType);
    const { start, end, isTrimmed } = getEffectiveTrim(take);

    if (!isTrimmed) {
      const link = document.createElement("a");
      link.href = take.audioUrl;
      link.download = `harclone-take-${takes.length - index}.${ext}`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      return;
    }

    setTrimError(null);
    setDownloadingTrimId(take.id);
    try {
      const trimmed = await trimTakeAudio(take, start, end);
      const outExt = getExtForMime(trimmed.mimeType);
      const url = URL.createObjectURL(trimmed.blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `harclone-take-${takes.length - index}-trimmed.${outExt}`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setTrimError(err instanceof Error ? err.message : "Could not trim audio for download.");
    } finally {
      setDownloadingTrimId(null);
    }
  };

  const handleApplyTrimForTake = async (take: GeneratedTake) => {
    const { start, end, isTrimmed } = getEffectiveTrim(take);
    if (!isTrimmed) return;
    setTrimError(null);
    setApplyingTrimId(take.id);
    try {
      await onApplyTrim(take.id, start, end);
      setTrimRanges((prev) => {
        const next = { ...prev };
        delete next[take.id];
        return next;
      });
      setDurationById((prev) => {
        const next = { ...prev };
        delete next[take.id];
        return next;
      });
      setOpenTrimId(null);
    } catch (err) {
      setTrimError(err instanceof Error ? err.message : "Failed to apply trim.");
    } finally {
      setApplyingTrimId(null);
    }
  };

  const handleDownloadSubtitle = (
    take: GeneratedTake,
    index: number,
    format: "srt" | "ass"
  ) => {
    if (!take.subtitles) return;
    const content = format === "ass" ? take.subtitles.ass : take.subtitles.srt;
    const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `harclone-take-${takes.length - index}-shorts.${format}`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const handlePlayTake = (id: string) => {
    setAbCompareTakeId(id);
    setTakePlaySignals((prev) => ({ ...prev, [id]: (prev[id] || 0) + 1 }));
  };

  const getActiveCaption = (take: GeneratedTake): string => {
    if (!take.subtitles || take.subtitles.cues.length === 0) return "";
    const t = playheadTimes[take.id] || 0;
    const active = take.subtitles.cues.find((c) => t >= c.start && t <= c.end);
    if (active) return active.word;
    if (t === 0) return take.subtitles.cues[0].word;
    return take.subtitles.cues[take.subtitles.cues.length - 1].word;
  };

  return (
    <section
      id="takes-history"
      className="rounded-xl border border-slate-200/90 bg-white p-4 sm:p-6 flex flex-col gap-4 sm:gap-5 min-w-0"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
        <div className="min-w-0">
          <h2 className="text-base sm:text-lg font-semibold text-slate-900">Generated Takes</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Listen, trim start/end points, compare with the reference voice, or export audio and Shorts subtitles.
          </p>
        </div>

        {takes.length > 0 && (
          <div id="ab-compare" className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onTriggerReferencePlay}
              className="inline-flex min-h-[36px] sm:min-h-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <GitCompareArrows className="h-3.5 w-3.5" />
              Play Reference
            </button>
            <button
              type="button"
              onClick={() => handlePlayTake(abCompareTakeId || takes[0].id)}
              className="inline-flex min-h-[36px] sm:min-h-0 items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Play Latest
            </button>
          </div>
        )}
      </div>

      {trimError && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-800"
        >
          {trimError}
        </div>
      )}

      {takes.length === 0 ? (
        <div className="rounded-lg bg-slate-50 px-6 py-9 text-center">
          <p className="text-sm font-medium text-slate-700">No generated audio takes yet</p>
          <p className="mt-1 text-xs text-slate-500">
            Generate your first narration in Script Studio above to preview waveforms and download subtitles.
          </p>
        </div>
      ) : (
        <div className="divide-y divide-slate-100">
          {takes.map((take, idx) => {
            const isLoadingSubs = subtitleLoadingId === take.id;
            const activeCaption = getActiveCaption(take);
            const cuesExpanded = expandedCuesId === take.id;
            const isTrimOpen = openTrimId === take.id;
            const { start: trimStart, end: trimEnd, isTrimmed } = getEffectiveTrim(take);
            const isDownloadingThis = downloadingTrimId === take.id;

            return (
              <article key={take.id} className="py-5 first:pt-1 last:pb-1 flex flex-col gap-3.5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 font-mono-num">
                    <span className="font-semibold text-slate-900">
                      {take.title ? `${take.title} · #${takes.length - idx}` : `Take #${takes.length - idx}`}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{take.durationSeconds.toFixed(2)}s</span>
                    <span aria-hidden="true">·</span>
                    <span>{take.voiceUsed}</span>
                    <span aria-hidden="true">·</span>
                    <span>{take.pace.toFixed(2)}x</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {take.pitchSemitones > 0
                        ? `+${take.pitchSemitones.toFixed(1)}`
                        : take.pitchSemitones.toFixed(1)}{" "}
                      st
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="uppercase">{getExtForMime(take.mimeType)}</span>
                    {take.channels && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="capitalize">{take.channels}</span>
                      </>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1">
                    <button
                      type="button"
                      onClick={() => handleCopyText(take)}
                      className="inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-medium text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      {copiedId === take.id ? "Copied" : "Copy"}
                    </button>
                    <button
                      type="button"
                      onClick={() => onSaveTakeToLibrary(take)}
                      className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        savedTakeIds.has(take.id)
                          ? "bg-emerald-50 text-emerald-700"
                          : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                      }`}
                    >
                      {savedTakeIds.has(take.id) ? (
                        <BookmarkCheck className="h-3.5 w-3.5" />
                      ) : (
                        <Bookmark className="h-3.5 w-3.5" />
                      )}
                      {savedTakeIds.has(take.id) ? "Saved" : "Save"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setOpenTrimId(isTrimOpen ? null : take.id)}
                      className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        isTrimOpen
                          ? "bg-slate-900 text-white"
                          : isTrimmed
                            ? "bg-blue-50 text-blue-700 hover:bg-blue-100"
                            : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                      }`}
                    >
                      <Scissors className="h-3.5 w-3.5" />
                      {isTrimmed && !isTrimOpen
                        ? `Trimmed (${(trimEnd - trimStart).toFixed(1)}s)`
                        : "Trim"}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDownloadAudio(take, idx)}
                      disabled={isDownloadingThis}
                      className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-900 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {isDownloadingThis ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Download className="h-3.5 w-3.5" />
                      )}
                      {isTrimmed ? "Trimmed Audio" : "Audio"}
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteTake(take.id)}
                      aria-label="Delete take"
                      className="inline-flex items-center justify-center rounded-md p-1.5 text-slate-400 transition-colors hover:bg-red-50 hover:text-red-600 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <p className="text-sm leading-relaxed text-slate-700">{take.text}</p>

                {take.aiInstructionSummary && (
                  <p className="rounded-md bg-blue-50/70 border border-blue-100 px-3 py-1.5 text-[11px] leading-snug text-blue-900">
                    <span className="font-semibold">Voice Direction:</span> {take.aiInstructionSummary}
                  </p>
                )}

                <WaveformTrimmer
                  src={take.audioUrl}
                  initialDuration={take.durationSeconds}
                  accentColor="#2563eb"
                  trimMode={isTrimOpen}
                  trimStart={trimStart}
                  trimEnd={trimEnd}
                  isApplying={applyingTrimId === take.id}
                  isDownloadingTrimmed={isDownloadingThis}
                  externalPlaySignal={takePlaySignals[take.id]}
                  onPlayStart={() => setAbCompareTakeId(take.id)}
                  onTimeUpdateSeconds={(sec) =>
                    setPlayheadTimes((prev) => ({ ...prev, [take.id]: sec }))
                  }
                  onDurationResolved={(resolvedDur) =>
                    setDurationById((prev) =>
                      prev[take.id] === resolvedDur ? prev : { ...prev, [take.id]: resolvedDur }
                    )
                  }
                  onChangeTrim={(nextStart, nextEnd) =>
                    setTrimRanges((prev) => ({
                      ...prev,
                      [take.id]: { start: nextStart, end: nextEnd },
                    }))
                  }
                  onResetTrim={() =>
                    setTrimRanges((prev) => {
                      const next = { ...prev };
                      delete next[take.id];
                      return next;
                    })
                  }
                  onApplyTrim={() => void handleApplyTrimForTake(take)}
                  onDownloadTrimmed={() => void handleDownloadAudio(take, idx)}
                />

                {/* Subtitles Section */}
                <div className="pt-1 flex flex-col gap-3">
                  {!take.subtitles ? (
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-slate-50 px-3.5 py-2.5">
                      <span className="text-xs text-slate-500">
                        Word-by-word Shorts subtitles (.SRT &amp; .ASS)
                      </span>
                      <button
                        type="button"
                        onClick={() => onGenerateSubtitles(take.id)}
                        disabled={isLoadingSubs}
                        className="inline-flex items-center gap-1.5 rounded-md bg-white px-3 py-1.5 text-xs font-medium text-slate-700 shadow-2xs transition-colors hover:text-slate-900 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        {isLoadingSubs ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Captions className="h-3.5 w-3.5" />
                        )}
                        {isLoadingSubs ? "Aligning..." : "Create Subtitles"}
                      </button>
                    </div>
                  ) : (
                    <>
                      {/* Live Word-by-Word Video-Style Caption Preview */}
                      <div className="flex items-center justify-between gap-3 rounded-lg bg-slate-950 px-3 sm:px-4 py-2.5">
                        <span className="text-[11px] font-medium text-slate-400 whitespace-nowrap shrink-0">
                          Caption
                        </span>
                        <span
                          className="font-display text-base sm:text-lg font-bold tracking-tight text-white text-center truncate min-w-0 flex-1"
                          style={{
                            textShadow:
                              "-1.5px -1.5px 0 #000, 1.5px -1.5px 0 #000, -1.5px 1.5px 0 #000, 1.5px 1.5px 0 #000",
                          }}
                        >
                          {activeCaption}
                        </span>
                        <span className="font-mono-num text-[11px] text-slate-400 whitespace-nowrap shrink-0">
                          {take.subtitles.cues.length} cues
                        </span>
                      </div>

                      {/* Subtitle Controls & Downloads */}
                      <div className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <div className="flex items-center gap-0.5 rounded-lg bg-slate-100 p-0.5">
                            {[1, 2, 3].map((count) => (
                              <button
                                key={count}
                                type="button"
                                onClick={() => onChangeWordsPerCue(take.id, count)}
                                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                                  take.subtitles?.wordsPerCue === count
                                    ? "bg-white text-slate-900 shadow-xs"
                                    : "text-slate-600 hover:text-slate-900"
                                }`}
                              >
                                {count === 1 ? "1 Word" : `${count} Words`}
                              </button>
                            ))}
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedCuesId(cuesExpanded ? null : take.id)
                            }
                            className="text-xs font-medium text-slate-500 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 ml-1 cursor-pointer"
                          >
                            {cuesExpanded ? "Hide Timestamps" : "Timestamps"}
                          </button>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleDownloadSubtitle(take, idx, "srt")}
                            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            <Download className="h-3.5 w-3.5" />
                            .SRT
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDownloadSubtitle(take, idx, "ass")}
                            className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            <Download className="h-3.5 w-3.5" />
                            .ASS (Styled)
                          </button>
                        </div>
                      </div>

                      {cuesExpanded && (
                        <div className="max-h-48 overflow-y-auto rounded-lg border border-slate-200 bg-slate-50/70 divide-y divide-slate-100 text-xs">
                          {take.subtitles.cues.map((cue) => (
                            <div
                              key={cue.index}
                              className="flex items-center justify-between gap-4 px-3 py-1.5"
                            >
                              <span className="font-mono-num text-slate-400 w-8 shrink-0">
                                #{cue.index}
                              </span>
                              <span className="font-medium text-slate-800 flex-1">
                                {cue.word}
                              </span>
                              <span className="font-mono-num text-slate-500 shrink-0">
                                {cue.start.toFixed(2)}s – {cue.end.toFixed(2)}s
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}

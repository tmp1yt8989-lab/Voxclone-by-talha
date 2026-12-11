import { PointerEvent as ReactPointerEvent, useEffect, useRef, useState } from "react";
import { Check, Download, Loader2, Pause, Play, RotateCcw } from "lucide-react";
import { apiFetch } from "../utils/authSession";

interface WaveformTrimmerProps {
  src: string;
  initialDuration?: number;
  accentColor?: string;
  trimMode: boolean;
  trimStart: number;
  trimEnd: number;
  isApplying?: boolean;
  isDownloadingTrimmed?: boolean;
  externalPlaySignal?: number;
  onPlayStart?: () => void;
  onTimeUpdateSeconds?: (time: number) => void;
  onDurationResolved?: (duration: number) => void;
  onChangeTrim: (start: number, end: number) => void;
  onResetTrim: () => void;
  onApplyTrim: () => void;
  onDownloadTrimmed: () => void;
}

const MIN_SPAN_SECONDS = 0.25;

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "00:00";
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export default function WaveformTrimmer({
  src,
  initialDuration = 0,
  accentColor = "#2563eb",
  trimMode,
  trimStart,
  trimEnd,
  isApplying = false,
  isDownloadingTrimmed = false,
  externalPlaySignal,
  onPlayStart,
  onTimeUpdateSeconds,
  onDurationResolved,
  onChangeTrim,
  onResetTrim,
  onApplyTrim,
  onDownloadTrimmed,
}: WaveformTrimmerProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const draggingHandleRef = useRef<"start" | "end" | null>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(initialDuration);
  const [peaks, setPeaks] = useState<number[]>([]);

  useEffect(() => {
    let cancelled = false;
    const barCount = 64;

    async function computePeaks() {
      try {
        const res = await apiFetch(src);
        const arrayBuf = await res.arrayBuffer();
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext })
            .webkitAudioContext;
        const ctx = new AudioCtx();
        const audioBuf = await ctx.decodeAudioData(arrayBuf);
        const channel = audioBuf.getChannelData(0);
        const blockSize = Math.max(1, Math.floor(channel.length / barCount));
        const nextPeaks: number[] = [];

        for (let i = 0; i < barCount; i++) {
          const start = i * blockSize;
          let max = 0;
          const step = Math.max(1, Math.floor(blockSize / 24));
          for (let j = 0; j < blockSize && start + j < channel.length; j += step) {
            const abs = Math.abs(channel[start + j]);
            if (abs > max) max = abs;
          }
          nextPeaks.push(Math.max(0.14, Math.min(1, max)));
        }

        await ctx.close().catch(() => undefined);
        if (!cancelled) {
          setPeaks(nextPeaks);
          if (Number.isFinite(audioBuf.duration) && audioBuf.duration > 0) {
            setDuration(audioBuf.duration);
            onDurationResolved?.(audioBuf.duration);
          }
        }
      } catch {
        if (!cancelled) {
          setPeaks(Array.from({ length: barCount }, () => 0.35));
        }
      }
    }

    setCurrentTime(0);
    setIsPlaying(false);
    void computePeaks();
    return () => {
      cancelled = true;
    };
  }, [src]);

  useEffect(() => {
    if (!externalPlaySignal || !audioRef.current) return;
    const startAt = trimMode ? trimStart : 0;
    audioRef.current.currentTime = startAt;
    setCurrentTime(startAt);
    audioRef.current.play().catch(() => undefined);
  }, [externalPlaySignal]);

  const safeDuration = Math.max(0.25, duration || initialDuration || 1);
  const effectiveStart = Math.max(0, Math.min(safeDuration - MIN_SPAN_SECONDS, trimStart));
  const effectiveEnd = Math.min(
    safeDuration,
    Math.max(effectiveStart + MIN_SPAN_SECONDS, trimEnd || safeDuration)
  );
  const isTrimmed = effectiveStart > 0.02 || effectiveEnd < safeDuration - 0.02;

  const togglePlay = () => {
    const el = audioRef.current;
    if (!el) return;
    if (isPlaying) {
      el.pause();
      return;
    }

    if (trimMode || isTrimmed) {
      if (el.currentTime < effectiveStart - 0.02 || el.currentTime >= effectiveEnd - 0.03) {
        el.currentTime = effectiveStart;
        setCurrentTime(effectiveStart);
      }
    }
    onPlayStart?.();
    el.play().catch(() => undefined);
  };

  const clientXToSeconds = (clientX: number): number => {
    const track = trackRef.current;
    if (!track) return 0;
    const rect = track.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    return Number((ratio * safeDuration).toFixed(2));
  };

  const handleTrackClick = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (draggingHandleRef.current) return;
    const el = audioRef.current;
    if (!el) return;
    const sec = clientXToSeconds(e.clientX);
    el.currentTime = sec;
    setCurrentTime(sec);
    onTimeUpdateSeconds?.(sec);
  };

  const startHandleDrag = (
    handle: "start" | "end",
    e: ReactPointerEvent<HTMLButtonElement>
  ) => {
    e.stopPropagation();
    e.preventDefault();
    draggingHandleRef.current = handle;
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const moveHandleDrag = (
    handle: "start" | "end",
    e: ReactPointerEvent<HTMLButtonElement>
  ) => {
    if (draggingHandleRef.current !== handle) return;
    const sec = clientXToSeconds(e.clientX);
    if (handle === "start") {
      const nextStart = Math.max(0, Math.min(effectiveEnd - MIN_SPAN_SECONDS, sec));
      onChangeTrim(Number(nextStart.toFixed(2)), effectiveEnd);
      if (audioRef.current && currentTime < nextStart) {
        audioRef.current.currentTime = nextStart;
        setCurrentTime(nextStart);
      }
    } else {
      const nextEnd = Math.min(safeDuration, Math.max(effectiveStart + MIN_SPAN_SECONDS, sec));
      onChangeTrim(effectiveStart, Number(nextEnd.toFixed(2)));
      if (audioRef.current && currentTime > nextEnd) {
        audioRef.current.currentTime = nextEnd;
        setCurrentTime(nextEnd);
      }
    }
  };

  const endHandleDrag = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (draggingHandleRef.current) {
      e.stopPropagation();
      draggingHandleRef.current = null;
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    }
  };

  const handleKeyAdjust = (handle: "start" | "end", delta: number) => {
    if (handle === "start") {
      const next = Math.max(0, Math.min(effectiveEnd - MIN_SPAN_SECONDS, effectiveStart + delta));
      onChangeTrim(Number(next.toFixed(2)), effectiveEnd);
    } else {
      const next = Math.min(
        safeDuration,
        Math.max(effectiveStart + MIN_SPAN_SECONDS, effectiveEnd + delta)
      );
      onChangeTrim(effectiveStart, Number(next.toFixed(2)));
    }
  };

  const progressPct = Math.min(100, Math.max(0, (currentTime / safeDuration) * 100));
  const startPct = Math.min(100, Math.max(0, (effectiveStart / safeDuration) * 100));
  const endPct = Math.min(100, Math.max(0, (effectiveEnd / safeDuration) * 100));
  const keptSeconds = Math.max(0, effectiveEnd - effectiveStart);

  return (
    <div className="flex flex-col gap-2.5">
      <audio
        ref={audioRef}
        src={src}
        preload="metadata"
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) {
            setDuration(d);
            onDurationResolved?.(d);
          }
        }}
        onTimeUpdate={(e) => {
          const t = e.currentTarget.currentTime;
          if ((trimMode || isTrimmed) && t >= effectiveEnd) {
            e.currentTarget.pause();
            e.currentTarget.currentTime = effectiveStart;
            setCurrentTime(effectiveStart);
            setIsPlaying(false);
            onTimeUpdateSeconds?.(effectiveStart);
            return;
          }
          setCurrentTime(t);
          onTimeUpdateSeconds?.(t);
        }}
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onEnded={() => {
          setIsPlaying(false);
          const resetAt = trimMode || isTrimmed ? effectiveStart : 0;
          setCurrentTime(resetAt);
          onTimeUpdateSeconds?.(resetAt);
        }}
      />

      {/* Waveform Bar + Trim Overlay */}
      <div className="flex items-center gap-2 sm:gap-3 rounded-lg bg-slate-50 px-2.5 sm:px-3 py-2.5">
        <button
          type="button"
          onClick={togglePlay}
          aria-label={isPlaying ? "Pause audio" : "Play audio"}
          className="flex h-9 w-9 sm:h-8 sm:w-8 shrink-0 items-center justify-center rounded-md bg-slate-900 text-white transition-colors hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 cursor-pointer"
        >
          {isPlaying ? (
            <Pause className="h-3.5 w-3.5" />
          ) : (
            <Play className="h-3.5 w-3.5 translate-x-0.5" />
          )}
        </button>

        <div className="relative flex-1 min-w-0 px-1 sm:px-1.5">
          <div
            ref={trackRef}
            onPointerDown={handleTrackClick}
            role="slider"
            aria-label="Audio waveform timeline"
            aria-valuemin={0}
            aria-valuemax={Math.round(safeDuration)}
            aria-valuenow={Math.round(currentTime)}
            className="relative flex h-11 sm:h-10 items-center gap-[1.5px] sm:gap-[2px] cursor-pointer select-none touch-none"
          >
            {/* Active Selection Backdrop */}
            {(trimMode || isTrimmed) && (
              <>
                <div
                  className="pointer-events-none absolute inset-y-0 left-0 bg-slate-200/60 rounded-l"
                  style={{ width: `${startPct}%` }}
                />
                <div
                  className="pointer-events-none absolute inset-y-0 right-0 bg-slate-200/60 rounded-r"
                  style={{ width: `${Math.max(0, 100 - endPct)}%` }}
                />
                <div
                  className="pointer-events-none absolute inset-y-0 border-y border-blue-600/30 bg-blue-600/[0.06]"
                  style={{
                    left: `${startPct}%`,
                    width: `${Math.max(0, endPct - startPct)}%`,
                  }}
                />
              </>
            )}

            {/* Waveform Bars */}
            {peaks.map((peak, idx) => {
              const barTime = (idx / Math.max(1, peaks.length)) * safeDuration;
              const inSelection =
                !trimMode && !isTrimmed
                  ? true
                  : barTime >= effectiveStart - 0.03 && barTime <= effectiveEnd + 0.03;
              const played = barTime <= currentTime;

              let barColor = "#cbd5e1";
              if (!inSelection) {
                barColor = "#e2e8f0";
              } else if (played) {
                barColor = accentColor;
              } else if (trimMode || isTrimmed) {
                barColor = "#94a3b8";
              }

              return (
                <span
                  key={idx}
                  className="relative z-10 flex-1 rounded-xs transition-colors duration-75"
                  style={{
                    height: `${Math.max(18, Math.round(peak * 100))}%`,
                    backgroundColor: barColor,
                  }}
                />
              );
            })}

            {/* Playhead Indicator */}
            <div
              className="pointer-events-none absolute inset-y-0.5 z-20 w-[1.5px] bg-slate-900"
              style={{ left: `${progressPct}%` }}
            />

            {/* Interactive Trim Handles */}
            {trimMode && (
              <>
                <button
                  type="button"
                  aria-label="Trim start handle"
                  onPointerDown={(e) => startHandleDrag("start", e)}
                  onPointerMove={(e) => moveHandleDrag("start", e)}
                  onPointerUp={endHandleDrag}
                  onPointerCancel={endHandleDrag}
                  onKeyDown={(e) => {
                    if (e.key === "ArrowLeft") {
                      e.preventDefault();
                      handleKeyAdjust("start", -0.1);
                    } else if (e.key === "ArrowRight") {
                      e.preventDefault();
                      handleKeyAdjust("start", 0.1);
                    }
                  }}
                  style={{ left: `${startPct}%` }}
                  className="absolute inset-y-0 z-30 -translate-x-1/2 flex w-5 sm:w-3.5 items-center justify-center rounded-sm bg-blue-600 text-white shadow-xs cursor-ew-resize touch-none hover:bg-blue-700 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
                >
                  <span className="h-4 sm:h-3.5 w-[1.5px] rounded-full bg-white/90" />
                </button>

                <button
                  type="button"
                  aria-label="Trim end handle"
                  onPointerDown={(e) => startHandleDrag("end", e)}
                  onPointerMove={(e) => moveHandleDrag("end", e)}
                  onPointerUp={endHandleDrag}
                  onPointerCancel={endHandleDrag}
                  onKeyDown={(e) => {
                    if (e.key === "ArrowLeft") {
                      e.preventDefault();
                      handleKeyAdjust("end", -0.1);
                    } else if (e.key === "ArrowRight") {
                      e.preventDefault();
                      handleKeyAdjust("end", 0.1);
                    }
                  }}
                  style={{ left: `${endPct}%` }}
                  className="absolute inset-y-0 z-30 -translate-x-1/2 flex w-5 sm:w-3.5 items-center justify-center rounded-sm bg-blue-600 text-white shadow-xs cursor-ew-resize touch-none hover:bg-blue-700 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
                >
                  <span className="h-4 sm:h-3.5 w-[1.5px] rounded-full bg-white/90" />
                </button>
              </>
            )}
          </div>
        </div>

        <span className="font-mono-num shrink-0 text-[11px] sm:text-xs text-slate-400">
          {formatTime(currentTime)} / {formatTime(safeDuration)}
        </span>
      </div>

      {/* Inline Trim Range & Actions Bar */}
      {trimMode && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg bg-slate-50 px-3 sm:px-3.5 py-2.5 sm:py-2 text-xs">
          <div className="flex flex-wrap items-center gap-2 font-mono-num text-slate-600">
            <label className="inline-flex items-center gap-1.5">
              <span className="text-slate-400 font-sans">Start</span>
              <input
                type="number"
                min={0}
                max={Math.max(0, Number((effectiveEnd - MIN_SPAN_SECONDS).toFixed(2)))}
                step={0.05}
                value={Number(effectiveStart.toFixed(2))}
                onChange={(e) => {
                  const val = parseFloat(e.target.value);
                  if (!Number.isFinite(val)) return;
                  const next = Math.max(0, Math.min(effectiveEnd - MIN_SPAN_SECONDS, val));
                  onChangeTrim(Number(next.toFixed(2)), effectiveEnd);
                }}
                className="w-16 rounded border border-slate-200 bg-white px-2 py-1 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </label>

            <span className="text-slate-300">–</span>

            <label className="inline-flex items-center gap-1.5">
              <span className="text-slate-400 font-sans">End</span>
              <input
                type="number"
                min={Number((effectiveStart + MIN_SPAN_SECONDS).toFixed(2))}
                max={Number(safeDuration.toFixed(2))}
                step={0.05}
                value={Number(effectiveEnd.toFixed(2))}
                onChange={(e) => {
                  const val = parseFloat(e.target.value);
                  if (!Number.isFinite(val)) return;
                  const next = Math.min(
                    safeDuration,
                    Math.max(effectiveStart + MIN_SPAN_SECONDS, val)
                  );
                  onChangeTrim(effectiveStart, Number(next.toFixed(2)));
                }}
                className="w-16 rounded border border-slate-200 bg-white px-2 py-1 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </label>

            <span className="text-slate-400 ml-1">
              · {keptSeconds.toFixed(2)}s kept
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {isTrimmed && (
              <button
                type="button"
                onClick={onResetTrim}
                disabled={isApplying || isDownloadingTrimmed}
                className="inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-medium text-slate-500 transition-colors hover:bg-white hover:text-slate-900 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RotateCcw className="h-3 w-3" />
                Reset
              </button>
            )}

            <button
              type="button"
              onClick={onApplyTrim}
              disabled={!isTrimmed || isApplying || isDownloadingTrimmed}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-900 disabled:opacity-45 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isApplying ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <Check className="h-3 w-3" />
              )}
              {isApplying ? "Trimming..." : "Apply Trim"}
            </button>

            <button
              type="button"
              onClick={onDownloadTrimmed}
              disabled={isApplying || isDownloadingTrimmed}
              className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isDownloadingTrimmed ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <Download className="h-3 w-3" />
              )}
              {isTrimmed ? "Download Trimmed" : "Download Audio"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

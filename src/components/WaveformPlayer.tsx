import { useEffect, useRef, useState } from "react";
import { Pause, Play } from "lucide-react";
import { apiFetch } from "../utils/authSession";

interface WaveformPlayerProps {
  src: string;
  label?: string;
  accentColor?: string;
  compact?: boolean;
  externalPlaySignal?: number;
  onPlayStart?: () => void;
  onTimeUpdateSeconds?: (time: number) => void;
}

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "00:00";
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export default function WaveformPlayer({
  src,
  label,
  accentColor = "#2563eb",
  compact = false,
  externalPlaySignal,
  onPlayStart,
  onTimeUpdateSeconds,
}: WaveformPlayerProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [peaks, setPeaks] = useState<number[]>([]);

  // Decode real audio amplitude peaks for crisp waveform bars
  useEffect(() => {
    let cancelled = false;
    const barCount = compact ? 48 : 64;

    async function computePeaks() {
      try {
        const res = await apiFetch(src);
        const arrayBuf = await res.arrayBuffer();
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const ctx = new AudioCtx();
        const audioBuf = await ctx.decodeAudioData(arrayBuf);
        const channel = audioBuf.getChannelData(0);
        const blockSize = Math.max(1, Math.floor(channel.length / barCount));
        const nextPeaks: number[] = [];

        for (let i = 0; i < barCount; i++) {
          const start = i * blockSize;
          let max = 0;
          for (let j = 0; j < blockSize && start + j < channel.length; j += Math.max(1, Math.floor(blockSize / 24))) {
            const abs = Math.abs(channel[start + j]);
            if (abs > max) max = abs;
          }
          nextPeaks.push(Math.max(0.12, Math.min(1, max)));
        }

        await ctx.close().catch(() => undefined);
        if (!cancelled) {
          setPeaks(nextPeaks);
          setDuration(audioBuf.duration);
        }
      } catch {
        if (!cancelled) {
          setPeaks(Array.from({ length: barCount }, () => 0.35));
        }
      }
    }

    computePeaks();
    return () => {
      cancelled = true;
    };
  }, [src, compact]);

  // Support synchronized A/B external play triggers
  useEffect(() => {
    if (!externalPlaySignal || !audioRef.current) return;
    audioRef.current.currentTime = 0;
    audioRef.current.play().catch(() => undefined);
  }, [externalPlaySignal]);

  const togglePlay = () => {
    const el = audioRef.current;
    if (!el) return;
    if (isPlaying) {
      el.pause();
    } else {
      onPlayStart?.();
      el.play().catch(() => undefined);
    }
  };

  const handleSeek = (index: number) => {
    const el = audioRef.current;
    if (!el || !duration || peaks.length === 0) return;
    const targetTime = (index / peaks.length) * duration;
    el.currentTime = targetTime;
    setCurrentTime(targetTime);
  };

  const progress = duration > 0 ? Math.min(1, currentTime / duration) : 0;

  return (
    <div className="w-full">
      <audio
        ref={audioRef}
        src={src}
        preload="metadata"
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) setDuration(d);
        }}
        onTimeUpdate={(e) => {
          const t = e.currentTarget.currentTime;
          setCurrentTime(t);
          onTimeUpdateSeconds?.(t);
        }}
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onEnded={() => {
          setIsPlaying(false);
          setCurrentTime(0);
          onTimeUpdateSeconds?.(0);
        }}
      />

      {label && (
        <div className="mb-1.5 flex items-center justify-between gap-3 text-xs text-slate-500">
          <span className="truncate font-medium text-slate-600">{label}</span>
          <span className="font-mono-num shrink-0 text-slate-400">
            {formatTime(currentTime)} / {formatTime(duration)}
          </span>
        </div>
      )}

      <div className="flex items-center gap-2.5 sm:gap-3 rounded-lg bg-slate-50 px-2.5 sm:px-3 py-2">
        <button
          type="button"
          onClick={togglePlay}
          aria-label={isPlaying ? "Pause audio" : "Play audio"}
          className="flex h-9 w-9 sm:h-8 sm:w-8 shrink-0 items-center justify-center rounded-md bg-slate-900 text-white transition-colors hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 cursor-pointer"
        >
          {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5 translate-x-0.5" />}
        </button>

        <div
          className="flex flex-1 min-w-0 items-center gap-[1.5px] sm:gap-[2px] h-9 sm:h-8 cursor-pointer select-none"
          role="slider"
          aria-label="Audio timeline"
          aria-valuemin={0}
          aria-valuemax={Math.round(duration)}
          aria-valuenow={Math.round(currentTime)}
        >
          {peaks.map((peak, idx) => {
            const barProgress = idx / Math.max(1, peaks.length);
            const active = barProgress <= progress;
            return (
              <button
                key={idx}
                type="button"
                onClick={() => handleSeek(idx)}
                aria-label={`Seek to ${formatTime(barProgress * duration)}`}
                className="flex-1 h-full flex items-center justify-center group focus:outline-none"
              >
                <span
                  className="w-full rounded-xs transition-colors duration-100"
                  style={{
                    height: `${Math.max(18, Math.round(peak * 100))}%`,
                    backgroundColor: active ? accentColor : "#cbd5e1",
                  }}
                />
              </button>
            );
          })}
        </div>

        {!label && (
          <span className="font-mono-num shrink-0 text-[11px] sm:text-xs text-slate-400">
            {formatTime(currentTime)} / {formatTime(duration)}
          </span>
        )}
      </div>
    </div>
  );
}

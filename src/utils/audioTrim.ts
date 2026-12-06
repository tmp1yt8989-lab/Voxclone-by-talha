import { GeneratedTake } from "../types";
import { apiFetch } from "./authSession";

export interface TrimmedAudioResult {
  blob: Blob;
  base64: string;
  mimeType: "audio/wav" | "audio/mpeg" | "audio/ogg";
  durationSeconds: number;
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function base64ToUint8(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function encodeAudioBufferToWav(
  buffer: AudioBuffer,
  startSample: number,
  endSample: number
): Uint8Array {
  const numChannels = buffer.numberOfChannels;
  const sampleRate = buffer.sampleRate;
  const frameCount = Math.max(1, endSample - startSample);
  const dataLength = frameCount * numChannels * 2;
  const wavBytes = new Uint8Array(44 + dataLength);
  const view = new DataView(wavBytes.buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, "RIFF");
  view.setUint32(4, 36 + dataLength, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numChannels * 2, true);
  view.setUint16(32, numChannels * 2, true);
  view.setUint16(34, 16, true); // 16-bit
  writeStr(36, "data");
  view.setUint32(40, dataLength, true);

  let offset = 44;
  for (let i = 0; i < frameCount; i++) {
    for (let ch = 0; ch < numChannels; ch++) {
      const sample = buffer.getChannelData(ch)[startSample + i] ?? 0;
      const clamped = Math.max(-1, Math.min(1, sample));
      view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
      offset += 2;
    }
  }

  return wavBytes;
}

async function trimWavInBrowser(
  audioBase64: string,
  startSeconds: number,
  endSeconds: number
): Promise<TrimmedAudioResult> {
  const rawBytes = base64ToUint8(audioBase64);
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AudioCtx();

  try {
    const arrayBuffer = rawBytes.buffer.slice(
      rawBytes.byteOffset,
      rawBytes.byteOffset + rawBytes.byteLength
    ) as ArrayBuffer;
    const decoded = await ctx.decodeAudioData(arrayBuffer);

    const startSample = Math.max(
      0,
      Math.min(decoded.length - 1, Math.floor(startSeconds * decoded.sampleRate))
    );
    const endSample = Math.max(
      startSample + Math.floor(decoded.sampleRate * 0.1),
      Math.min(decoded.length, Math.ceil(endSeconds * decoded.sampleRate))
    );

    const wavBytes = encodeAudioBufferToWav(decoded, startSample, endSample);
    const blob = new Blob([wavBytes.buffer as ArrayBuffer], { type: "audio/wav" });
    const base64 = uint8ToBase64(wavBytes);
    const durationSeconds = Number(((endSample - startSample) / decoded.sampleRate).toFixed(2));

    return {
      blob,
      base64,
      mimeType: "audio/wav",
      durationSeconds,
    };
  } finally {
    await ctx.close().catch(() => undefined);
  }
}

export async function trimTakeAudio(
  take: GeneratedTake,
  startSeconds: number,
  endSeconds: number
): Promise<TrimmedAudioResult> {
  if (take.mimeType === "audio/wav") {
    return trimWavInBrowser(take.audioBase64, startSeconds, endSeconds);
  }

  const res = await apiFetch("/api/audio/trim", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      audioBase64: take.audioBase64,
      mimeType: take.mimeType,
      startSeconds,
      endSeconds,
    }),
  });

  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || "Failed to trim audio.");
  }

  const bytes = base64ToUint8(data.audioBase64);
  const mimeType: "audio/wav" | "audio/mpeg" | "audio/ogg" =
    data.mimeType === "audio/mpeg"
      ? "audio/mpeg"
      : data.mimeType === "audio/ogg"
        ? "audio/ogg"
        : "audio/wav";
  const blob = new Blob([bytes.buffer as ArrayBuffer], { type: mimeType });

  return {
    blob,
    base64: data.audioBase64,
    mimeType,
    durationSeconds: Number(data.durationSeconds) || Number((endSeconds - startSeconds).toFixed(2)),
  };
}

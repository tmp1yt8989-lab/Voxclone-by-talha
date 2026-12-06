import { SubtitleBundle, SubtitleCue } from "../types";

function formatSrtTime(sec: number): string {
  const totalMs = Math.max(0, Math.round(sec * 1000));
  const hours = Math.floor(totalMs / 3600000);
  const minutes = Math.floor((totalMs % 3600000) / 60000);
  const seconds = Math.floor((totalMs % 60000) / 1000);
  const ms = totalMs % 1000;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(
    seconds
  ).padStart(2, "0")},${String(ms).padStart(3, "0")}`;
}

function formatAssTime(sec: number): string {
  const totalCs = Math.max(0, Math.round(sec * 100));
  const hours = Math.floor(totalCs / 360000);
  const minutes = Math.floor((totalCs % 360000) / 6000);
  const seconds = Math.floor((totalCs % 6000) / 100);
  const cs = totalCs % 100;
  return `${hours}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(
    2,
    "0"
  )}.${String(cs).padStart(2, "0")}`;
}

export function rebuildSubtitleBundle(
  wordCues: SubtitleCue[],
  wordsPerCue: number
): SubtitleBundle {
  const size = Math.max(1, Math.min(4, Math.round(wordsPerCue)));
  const cues: SubtitleCue[] = [];

  if (size <= 1) {
    for (let i = 0; i < wordCues.length; i++) {
      cues.push({ ...wordCues[i], index: i + 1 });
    }
  } else {
    for (let i = 0; i < wordCues.length; i += size) {
      const slice = wordCues.slice(i, i + size);
      cues.push({
        index: cues.length + 1,
        word: slice.map((s) => s.word).join(" "),
        start: slice[0].start,
        end: slice[slice.length - 1].end,
      });
    }
  }

  const srt = cues
    .map(
      (cue) =>
        `${cue.index}\n${formatSrtTime(cue.start)} --> ${formatSrtTime(cue.end)}\n${cue.word}\n`
    )
    .join("\n");

  const header = [
    "[Script Info]",
    "Title: VoxClone Shorts Subtitles",
    "ScriptType: v4.00+",
    "WrapStyle: 0",
    "ScaledBorderAndShadow: yes",
    "PlayResX: 1080",
    "PlayResY: 1920",
    "",
    "[V4+ Styles]",
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
    "Style: ShortsPop,Arial,92,&H00FFFFFF,&H000000FF,&H00000000,&H80000000,-1,0,0,0,100,100,0,0,1,7,2,2,60,60,460,1",
    "",
    "[Events]",
    "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
  ].join("\n");

  const events = cues
    .map((cue) => {
      const safeWord = cue.word.replace(/[{}]/g, "");
      const popTag =
        "{\\an2\\pos(540,1420)\\t(0,65,\\fscx110\\fscy110)\\t(65,130,\\fscx100\\fscy100)}";
      return `Dialogue: 0,${formatAssTime(cue.start)},${formatAssTime(
        cue.end
      )},ShortsPop,,0,0,0,,${popTag}${safeWord}`;
    })
    .join("\n");

  return {
    wordCues,
    cues,
    srt,
    ass: `${header}\n${events}\n`,
    wordsPerCue: size,
  };
}

export function trimSubtitleBundle(
  bundle: SubtitleBundle,
  trimStart: number,
  trimEnd: number
): SubtitleBundle {
  const safeStart = Math.max(0, trimStart);
  const safeDuration = Math.max(0.1, trimEnd - safeStart);

  const shifted: SubtitleCue[] = [];
  for (const cue of bundle.wordCues) {
    if (cue.end <= safeStart + 0.02 || cue.start >= trimEnd - 0.02) {
      continue;
    }
    const start = Math.max(0, Math.min(safeDuration - 0.04, cue.start - safeStart));
    const end = Math.min(safeDuration, Math.max(start + 0.04, cue.end - safeStart));
    shifted.push({
      index: shifted.length + 1,
      word: cue.word,
      start: Number(start.toFixed(3)),
      end: Number(end.toFixed(3)),
    });
  }

  return rebuildSubtitleBundle(shifted, bundle.wordsPerCue);
}

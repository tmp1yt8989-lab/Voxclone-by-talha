export interface ParsedBatchEntry {
  title: string;
  text: string;
  sourceFilename: string;
}

export const SAMPLE_BATCH_CSV = [
  "title,script",
  '01_red_timer,"In this town, every time you lied, a red timer appeared above your head. Most people stayed silent, until a quiet kid named Noah saw his timer counting up."',
  '02_locked_locker,"Nobody ever opened locker forty-two after the winter of nineteen ninety-nine. When the new janitor finally cut the padlock, the hallway lights went completely dead."',
  '03_echo_alley,"If you whisper your biggest secret in Echo Alley, the wall answers back tomorrow morning. Yesterday, it told Maya a secret she had not even thought of yet."',
].join("\n");

export function parseCsvRows(input: string): string[][] {
  const clean = input.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    const next = clean[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ",") {
        row.push(field.trim());
        field = "";
      } else if (ch === "\r" && next === "\n") {
        row.push(field.trim());
        rows.push(row);
        row = [];
        field = "";
        i++;
      } else if (ch === "\n" || ch === "\r") {
        row.push(field.trim());
        rows.push(row);
        row = [];
        field = "";
      } else {
        field += ch;
      }
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field.trim());
    rows.push(row);
  }

  return rows.filter((r) => r.some((cell) => cell.trim().length > 0));
}

function sanitizeBaseName(filename: string): string {
  return filename.replace(/\.[^.]+$/, "").trim() || "script";
}

export async function parseUploadedBatchFiles(
  fileList: FileList | File[]
): Promise<ParsedBatchEntry[]> {
  const files = Array.from(fileList);
  const results: ParsedBatchEntry[] = [];

  const scriptHeaders = new Set([
    "script",
    "text",
    "narration",
    "content",
    "body",
    "line",
    "lines",
    "prompt",
    "voiceover",
    "dialogue",
  ]);
  const titleHeaders = new Set([
    "title",
    "name",
    "id",
    "filename",
    "scene",
    "clip",
    "episode",
    "slug",
  ]);

  for (const file of files) {
    const raw = await file.text();
    const trimmed = raw.replace(/^\uFEFF/, "").trim();
    if (!trimmed) continue;

    const isCsv =
      file.name.toLowerCase().endsWith(".csv") || file.type.includes("csv");

    if (!isCsv) {
      results.push({
        title: sanitizeBaseName(file.name),
        text: trimmed.slice(0, 4500),
        sourceFilename: file.name,
      });
      continue;
    }

    const rows = parseCsvRows(trimmed);
    if (rows.length === 0) continue;

    const firstRowLower = rows[0].map((c) => c.toLowerCase().trim());
    const matchedScriptCol = firstRowLower.findIndex((h) => scriptHeaders.has(h));
    const matchedTitleCol = firstRowLower.findIndex((h) => titleHeaders.has(h));
    const hasHeader = matchedScriptCol !== -1 || matchedTitleCol !== -1;

    const dataRows = hasHeader ? rows.slice(1) : rows;
    const baseName = sanitizeBaseName(file.name);

    dataRows.forEach((cols, idx) => {
      let scriptCell = "";
      if (matchedScriptCol !== -1) {
        scriptCell = (cols[matchedScriptCol] || "").trim();
      } else {
        // Pick the longest non-title cell in the row
        let best = "";
        cols.forEach((cell, colIdx) => {
          if (colIdx !== matchedTitleCol && cell.trim().length > best.length) {
            best = cell.trim();
          }
        });
        scriptCell = best;
      }

      if (!scriptCell) return;

      const rawTitle =
        matchedTitleCol !== -1 && cols[matchedTitleCol]?.trim()
          ? cols[matchedTitleCol].trim()
          : `${baseName}_${String(idx + 1).padStart(2, "0")}`;

      results.push({
        title: rawTitle,
        text: scriptCell.slice(0, 4500),
        sourceFilename: file.name,
      });
    });
  }

  return results;
}

export function parseMultiScriptPaste(raw: string): ParsedBatchEntry[] {
  const normalized = raw.replace(/\r\n/g, "\n").trim();
  if (!normalized) return [];

  const hasSeparator = /^---$/m.test(normalized);
  const blocks = hasSeparator
    ? normalized.split(/\n---\n/g)
    : normalized.split(/\n+/g);

  return blocks
    .map((block) => block.trim())
    .filter(Boolean)
    .map((text, idx) => ({
      title: `Script ${String(idx + 1).padStart(2, "0")}`,
      text: text.slice(0, 4500),
      sourceFilename: "pasted",
    }));
}

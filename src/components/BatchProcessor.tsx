import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Download,
  FileSpreadsheet,
  FileText,
  FolderArchive,
  Loader2,
  Pause,
  Play,
  Plus,
  RotateCw,
  Square,
  Trash2,
  Upload,
} from "lucide-react";
import { DragEvent, useMemo, useRef, useState } from "react";
import { BatchItem, PlanTier } from "../types";
import {
  parseMultiScriptPaste,
  parseUploadedBatchFiles,
  SAMPLE_BATCH_CSV,
} from "../utils/batchParser";
import { createZipBlob, ZipInputFile } from "../utils/zip";

interface BatchProcessorProps {
  items: BatchItem[];
  isRunning: boolean;
  maxBatchItems: number | null;
  quotaPeriod?: "daily" | "monthly";
  dailyBatchUsed?: number;
  planName: string;
  onRequestUpgrade: (planId: PlanTier) => void;
  onAddItems: (
    entries: Array<{ title: string; text: string; sourceFilename: string }>
  ) => void;
  onUpdateItem: (id: string, patch: Partial<BatchItem>) => void;
  onRemoveItem: (id: string) => void;
  onClearAll: () => void;
  onClearDone: () => void;
  onStartBatch: (onlyFailedOrQueued?: boolean) => void;
  onStopBatch: () => void;
  onRetryItem: (id: string) => void;
}

export default function BatchProcessor({
  items,
  isRunning,
  maxBatchItems,
  quotaPeriod = "monthly",
  dailyBatchUsed = 0,
  planName,
  onRequestUpgrade,
  onAddItems,
  onUpdateItem,
  onRemoveItem,
  onClearAll,
  onClearDone,
  onStartBatch,
  onStopBatch,
  onRetryItem,
}: BatchProcessorProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);

  const [isDragging, setIsDragging] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [showPasteBox, setShowPasteBox] = useState(false);
  const [pasteText, setPasteText] = useState("");
  const [filterStatus, setFilterStatus] = useState<"all" | "queued" | "done" | "error">(
    "all"
  );
  const [searchQuery, setSearchQuery] = useState("");
  const [playingId, setPlayingId] = useState<string | null>(null);

  const handleFiles = async (fileList: FileList | File[]) => {
    setParseError(null);
    try {
      const parsed = await parseUploadedBatchFiles(fileList);
      if (parsed.length === 0) {
        setParseError(
          "No readable script text was found in the selected .txt or .csv files."
        );
        return;
      }
      onAddItems(parsed);
    } catch (err) {
      setParseError(
        err instanceof Error ? err.message : "Could not parse the uploaded files."
      );
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      void handleFiles(e.dataTransfer.files);
    }
  };

  const handleDownloadSampleCsv = () => {
    const blob = new Blob([SAMPLE_BATCH_CSV], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "harclone-batch-template.csv";
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const handleImportPaste = () => {
    const entries = parseMultiScriptPaste(pasteText);
    if (entries.length === 0) {
      setParseError("Enter at least one script line to add to the batch queue.");
      return;
    }
    setParseError(null);
    onAddItems(entries);
    setPasteText("");
    setShowPasteBox(false);
  };

  const handleAddManualRow = () => {
    onAddItems([
      {
        title: `Script ${String(items.length + 1).padStart(2, "0")}`,
        text: "",
        sourceFilename: "manual",
      },
    ]);
  };

  const togglePreviewPlay = (item: BatchItem) => {
    if (!item.take) return;
    const audio = previewAudioRef.current;
    if (!audio) return;

    if (playingId === item.id && !audio.paused) {
      audio.pause();
      setPlayingId(null);
      return;
    }

    audio.src = item.take.audioUrl;
    audio.play().catch(() => undefined);
    setPlayingId(item.id);
  };

  const handleDownloadSingleAudio = (item: BatchItem) => {
    if (!item.take) return;
    const ext =
      item.take.mimeType === "audio/mpeg"
        ? "mp3"
        : item.take.mimeType === "audio/ogg"
          ? "ogg"
          : "wav";
    const safeName = item.title.replace(/[^a-zA-Z0-9._-]/g, "_") || "narration";
    const link = document.createElement("a");
    link.href = item.take.audioUrl;
    link.download = `${safeName}.${ext}`;
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  const handleDownloadSingleSubtitle = (item: BatchItem, format: "srt" | "ass") => {
    if (!item.take?.subtitles) return;
    const content = format === "ass" ? item.take.subtitles.ass : item.take.subtitles.srt;
    const safeName = item.title.replace(/[^a-zA-Z0-9._-]/g, "_") || "narration";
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

  const handleDownloadAllZip = () => {
    const completed = items.filter((i) => i.status === "done" && i.take);
    if (completed.length === 0) return;

    const encoder = new TextEncoder();
    const usedNames = new Set<string>();
    const zipEntries: ZipInputFile[] = [];

    for (const item of completed) {
      const take = item.take!;
      let baseName = item.title.replace(/[^a-zA-Z0-9._-]/g, "_") || "narration";
      let suffix = 1;
      while (usedNames.has(baseName)) {
        baseName = `${item.title.replace(/[^a-zA-Z0-9._-]/g, "_")}_${suffix++}`;
      }
      usedNames.add(baseName);

      const ext =
        take.mimeType === "audio/mpeg"
          ? "mp3"
          : take.mimeType === "audio/ogg"
            ? "ogg"
            : "wav";
      const binaryStr = atob(take.audioBase64);
      const audioBytes = new Uint8Array(binaryStr.length);
      for (let i = 0; i < binaryStr.length; i++) {
        audioBytes[i] = binaryStr.charCodeAt(i);
      }

      zipEntries.push({ name: `${baseName}.${ext}`, data: audioBytes });

      if (take.subtitles) {
        zipEntries.push({
          name: `${baseName}.srt`,
          data: encoder.encode(take.subtitles.srt),
        });
        zipEntries.push({
          name: `${baseName}.ass`,
          data: encoder.encode(take.subtitles.ass),
        });
      }
    }

    const zipBlob = createZipBlob(zipEntries);
    const url = URL.createObjectURL(zipBlob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "harclone-batch-export.zip";
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const counts = useMemo(() => {
    let queued = 0;
    let active = 0;
    let done = 0;
    let error = 0;
    let weightedProgress = 0;
    let activeItem: BatchItem | null = null;
    for (const item of items) {
      if (item.status === "queued") {
        queued++;
      } else if (item.status === "generating") {
        active++;
        weightedProgress += 0.35;
        if (!activeItem) activeItem = item;
      } else if (item.status === "aligning") {
        active++;
        weightedProgress += 0.75;
        if (!activeItem) activeItem = item;
      } else if (item.status === "done") {
        done++;
        weightedProgress += 1;
      } else if (item.status === "error") {
        error++;
        weightedProgress += 1;
      }
    }
    return {
      queued,
      active,
      done,
      error,
      total: items.length,
      weightedProgress,
      activeItem,
    };
  }, [items]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      if (filterStatus === "queued" && item.status !== "queued") return false;
      if (filterStatus === "done" && item.status !== "done") return false;
      if (filterStatus === "error" && item.status !== "error") return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.text.toLowerCase().includes(q) ||
        item.sourceFilename.toLowerCase().includes(q)
      );
    });
  }, [items, filterStatus, searchQuery]);

  const overallPct =
    counts.total > 0 ? Math.min(100, Math.round((counts.weightedProgress / counts.total) * 100)) : 0;
  const donePct = counts.total > 0 ? (counts.done / counts.total) * 100 : 0;
  const activePct =
    counts.total > 0
      ? Math.max(0, ((counts.weightedProgress - counts.done - counts.error) / counts.total) * 100)
      : 0;
  const errorPct = counts.total > 0 ? (counts.error / counts.total) * 100 : 0;
  const remainingDailyBatch =
    quotaPeriod === "daily" && maxBatchItems !== null
      ? Math.max(0, maxBatchItems - dailyBatchUsed)
      : maxBatchItems;

  return (
    <div id="batch-queue" className="flex flex-col gap-5">
      <audio
        ref={previewAudioRef}
        onEnded={() => setPlayingId(null)}
        onPause={() => setPlayingId(null)}
      />

      {/* Multi-file Dropzone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={handleDrop}
        className={`rounded-lg px-5 py-5 transition-colors ${
          isDragging
            ? "border border-dashed border-blue-600 bg-blue-50/50"
            : "bg-slate-50"
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept=".txt,.md,.csv,text/plain,text/csv"
          className="hidden"
          onChange={(e) => {
            if (e.target.files) void handleFiles(e.target.files);
          }}
        />

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white text-slate-700 shadow-2xs">
              <FileSpreadsheet className="h-4 w-4" />
            </div>
            <div>
              <p className="text-sm font-semibold text-slate-900">
                Drop .TXT or .CSV Scripts
              </p>
              <p className="mt-0.5 text-xs leading-relaxed text-slate-500">
                Supports multiple text files or CSV with <span className="font-mono-num">title</span>{" "}
                and <span className="font-mono-num">script</span> columns.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleDownloadSampleCsv}
              className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium text-slate-600 transition-colors hover:bg-white hover:text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              Sample CSV
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Upload className="h-3.5 w-3.5" />
              Select Files
            </button>
          </div>
        </div>

        <div className="mt-3 pt-3 border-t border-slate-200/60 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowPasteBox((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium text-slate-600 transition-colors hover:bg-white hover:text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileText className="h-3.5 w-3.5" />
            {showPasteBox ? "Close Bulk Paste" : "Paste Multiple Scripts"}
          </button>
          <button
            type="button"
            onClick={handleAddManualRow}
            className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium text-slate-600 transition-colors hover:bg-white hover:text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Empty Row
          </button>
        </div>
      </div>

      {/* Bulk Paste Drawer */}
      {showPasteBox && (
        <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4 flex flex-col gap-3">
          <div className="flex items-center justify-between text-xs text-slate-600">
            <span className="font-medium text-slate-800">
              Paste multiple scripts (one per line, or separated by ---)
            </span>
          </div>
          <textarea
            rows={4}
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
            placeholder={
              "First script narration text...\n---\nSecond script narration text..."
            }
            className="w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowPasteBox(false)}
              className="rounded-lg px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-200/60 whitespace-nowrap shrink-0"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleImportPaste}
              className="rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              Add to Batch Queue
            </button>
          </div>
        </div>
      )}

      {parseError && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-800"
        >
          {parseError}
        </div>
      )}

      {/* Queue Controls & Filter Bar */}
      {items.length > 0 && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-col sm:flex-row sm:items-center gap-2 min-w-0">
            <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 overflow-x-auto no-scrollbar max-w-full">
              {(
                [
                  { id: "all", label: `All (${counts.total})` },
                  { id: "queued", label: `Queued (${counts.queued})` },
                  { id: "done", label: `Done (${counts.done})` },
                  { id: "error", label: `Failed (${counts.error})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilterStatus(tab.id)}
                  className={`min-h-[32px] sm:min-h-0 rounded-md px-2.5 py-1 text-xs font-medium transition-colors font-mono-num whitespace-nowrap shrink-0 cursor-pointer ${
                    filterStatus === tab.id
                      ? "bg-white text-slate-900 shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter scripts..."
              className="h-9 sm:h-8 w-full sm:w-44 rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-3 self-end sm:self-auto shrink-0">
            {counts.done > 0 && !isRunning && (
              <button
                type="button"
                onClick={onClearDone}
                className="text-xs font-medium text-slate-500 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Clear Done
              </button>
            )}
            {!isRunning && (
              <button
                type="button"
                onClick={onClearAll}
                className="text-xs font-medium text-slate-500 hover:text-red-600 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Clear Queue
              </button>
            )}
          </div>
        </div>
      )}

      {/* Overall Batch Queue Progress */}
      {items.length > 0 && (
        <div className="rounded-lg border border-slate-200 bg-slate-50/70 px-4 py-3.5 flex flex-col gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 min-w-0">
              {isRunning && <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-600 shrink-0" />}
              <span className="font-semibold text-slate-900 truncate">
                {isRunning && counts.activeItem
                  ? `Processing "${counts.activeItem.title}" (${
                      counts.activeItem.status === "aligning"
                        ? "aligning subtitles"
                        : "generating audio"
                    })...`
                  : counts.done + counts.error === counts.total
                    ? `Batch complete · ${counts.done} of ${counts.total} succeeded`
                    : `Overall Queue Progress · ${counts.done + counts.error} of ${counts.total} processed`}
              </span>
            </div>

            <div className="flex items-center gap-3 font-mono-num shrink-0">
              <span className="text-[11px] text-slate-500">
                {counts.done} done · {counts.active} active · {counts.queued} queued
                {counts.error > 0 ? ` · ${counts.error} failed` : ""}
              </span>
              <span className="text-sm font-bold text-slate-900">{overallPct}%</span>
            </div>
          </div>

          <div
            role="progressbar"
            aria-label="Overall batch queue progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={overallPct}
            className="flex h-3 w-full overflow-hidden rounded-full bg-slate-200/80"
          >
            {donePct > 0 && (
              <div
                className="h-full bg-emerald-600 transition-all duration-300"
                style={{ width: `${donePct}%` }}
              />
            )}
            {activePct > 0 && (
              <div
                className="h-full bg-blue-600 animate-pulse transition-all duration-300"
                style={{ width: `${activePct}%` }}
              />
            )}
            {errorPct > 0 && (
              <div
                className="h-full bg-red-500 transition-all duration-300"
                style={{ width: `${errorPct}%` }}
              />
            )}
          </div>
        </div>
      )}

      {/* Batch Queue Data Grid (Desktop/Tablet) + Stacked Cards (Mobile) */}
      {items.length === 0 ? (
        <div className="rounded-lg bg-slate-50/70 px-6 py-7 text-center">
          <p className="text-sm font-medium text-slate-700">Batch queue is empty</p>
          <p className="mt-1 text-xs text-slate-500">
            Select .txt or .csv files above, download the sample CSV, or add rows manually.
          </p>
        </div>
      ) : (
        <>
          {/* Mobile / Small Tablet Cards */}
          <div className="md:hidden flex flex-col gap-3">
            {filteredItems.map((item, idx) => {
              const isItemBusy =
                item.status === "generating" || item.status === "aligning";
              const canEdit = item.status === "queued" || item.status === "error";

              return (
                <div
                  key={item.id}
                  className="rounded-lg border border-slate-200 bg-white p-3.5 flex flex-col gap-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      <span className="font-mono-num text-xs text-slate-400 shrink-0">
                        #{idx + 1}
                      </span>
                      <input
                        type="text"
                        value={item.title}
                        disabled={!canEdit || isRunning}
                        onChange={(e) => onUpdateItem(item.id, { title: e.target.value })}
                        className="w-full min-w-0 rounded border border-transparent bg-slate-50/70 px-2 py-1 text-xs font-semibold text-slate-900 focus:border-slate-300 focus:bg-white focus:outline-none disabled:text-slate-700"
                      />
                    </div>

                    <div className="shrink-0 text-xs whitespace-nowrap">
                      {item.status === "queued" && (
                        <span className="inline-flex items-center gap-1 text-slate-500">
                          <Clock className="h-3.5 w-3.5" />
                          Queued
                        </span>
                      )}
                      {item.status === "generating" && (
                        <span className="inline-flex items-center gap-1 font-medium text-blue-600">
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          Generating
                        </span>
                      )}
                      {item.status === "aligning" && (
                        <span className="inline-flex items-center gap-1 font-medium text-blue-600">
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          Subtitles
                        </span>
                      )}
                      {item.status === "done" && (
                        <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          <span className="font-mono-num">
                            {item.take ? `${item.take.durationSeconds.toFixed(1)}s` : "Done"}
                          </span>
                        </span>
                      )}
                      {item.status === "error" && (
                        <span className="inline-flex items-center gap-1 font-medium text-red-600">
                          <AlertCircle className="h-3.5 w-3.5" />
                          Failed
                        </span>
                      )}
                    </div>
                  </div>

                  <textarea
                    rows={2}
                    value={item.text}
                    disabled={!canEdit || isRunning}
                    placeholder="Enter narration text..."
                    onChange={(e) => onUpdateItem(item.id, { text: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 bg-slate-50/40 px-2.5 py-2 text-xs leading-relaxed text-slate-700 focus:border-slate-300 focus:bg-white focus:outline-none disabled:text-slate-600 resize-y"
                  />

                  {item.error && (
                    <p className="text-[11px] text-red-600">{item.error}</p>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-100">
                    <span className="text-[11px] text-slate-400 truncate max-w-[140px]">
                      {item.sourceFilename}
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {item.take && (
                        <>
                          <button
                            type="button"
                            onClick={() => togglePreviewPlay(item)}
                            aria-label={playingId === item.id ? "Pause audio" : "Play audio"}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                          >
                            {playingId === item.id ? (
                              <Pause className="h-3.5 w-3.5" />
                            ) : (
                              <Play className="h-3.5 w-3.5 translate-x-0.5" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDownloadSingleAudio(item)}
                            className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                          >
                            <Download className="h-3 w-3" />
                            {item.take.mimeType === "audio/mpeg"
                              ? "MP3"
                              : item.take.mimeType === "audio/ogg"
                                ? "OGG"
                                : "WAV"}
                          </button>
                          {item.take.subtitles && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleDownloadSingleSubtitle(item, "srt")}
                                className="inline-flex h-8 items-center rounded-md border border-slate-200 bg-white px-2 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                              >
                                SRT
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDownloadSingleSubtitle(item, "ass")}
                                className="inline-flex h-8 items-center rounded-md border border-slate-200 bg-white px-2 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                              >
                                ASS
                              </button>
                            </>
                          )}
                        </>
                      )}

                      {item.status === "error" && !isRunning && (
                        <button
                          type="button"
                          onClick={() => onRetryItem(item.id)}
                          className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                        >
                          <RotateCw className="h-3 w-3" />
                          Retry
                        </button>
                      )}

                      {!isItemBusy && (
                        <button
                          type="button"
                          onClick={() => onRemoveItem(item.id)}
                          aria-label="Remove row"
                          className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-400 hover:bg-red-50 hover:text-red-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Desktop / Landscape Tablet Table */}
          <div className="hidden md:block overflow-x-auto rounded-lg border border-slate-200">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/80 text-slate-500">
                  <th className="py-2.5 pl-3 pr-2 font-medium w-10 font-mono-num">#</th>
                  <th className="py-2.5 px-2 font-medium w-44">Title</th>
                  <th className="py-2.5 px-2 font-medium">Script Text</th>
                  <th className="py-2.5 px-2 font-medium w-32">Status</th>
                  <th className="py-2.5 pl-2 pr-3 font-medium text-right w-44">Outputs</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {filteredItems.map((item, idx) => {
                  const isItemBusy =
                    item.status === "generating" || item.status === "aligning";
                  const canEdit = item.status === "queued" || item.status === "error";

                  return (
                    <tr
                      key={item.id}
                      className="hover:bg-slate-50/70 transition-colors align-top"
                    >
                      <td className="py-2.5 pl-3 pr-2 font-mono-num text-slate-400">
                        {idx + 1}
                      </td>

                      <td className="py-2 px-2">
                        <input
                          type="text"
                          value={item.title}
                          disabled={!canEdit || isRunning}
                          onChange={(e) => onUpdateItem(item.id, { title: e.target.value })}
                          className="w-full rounded border border-transparent bg-transparent px-1.5 py-1 font-medium text-slate-900 focus:border-slate-300 focus:bg-white focus:outline-none disabled:text-slate-700"
                        />
                        <div className="px-1.5 text-[11px] text-slate-400 truncate max-w-[160px]">
                          {item.sourceFilename}
                        </div>
                      </td>

                      <td className="py-2 px-2">
                        <textarea
                          rows={2}
                          value={item.text}
                          disabled={!canEdit || isRunning}
                          placeholder="Enter narration text..."
                          onChange={(e) => onUpdateItem(item.id, { text: e.target.value })}
                          className="w-full min-w-[220px] rounded border border-transparent bg-transparent px-1.5 py-1 text-xs leading-relaxed text-slate-700 focus:border-slate-300 focus:bg-white focus:outline-none disabled:text-slate-600 resize-y"
                        />
                        {item.error && (
                          <p className="px-1.5 mt-0.5 text-[11px] text-red-600">
                            {item.error}
                          </p>
                        )}
                      </td>

                      <td className="py-2.5 px-2 whitespace-nowrap">
                        {item.status === "queued" && (
                          <span className="inline-flex items-center gap-1.5 text-slate-500">
                            <Clock className="h-3.5 w-3.5" />
                            Queued
                          </span>
                        )}
                        {item.status === "generating" && (
                          <span className="inline-flex items-center gap-1.5 font-medium text-blue-600">
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            Generating
                          </span>
                        )}
                        {item.status === "aligning" && (
                          <span className="inline-flex items-center gap-1.5 font-medium text-blue-600">
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            Subtitles
                          </span>
                        )}
                        {item.status === "done" && (
                          <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            <span className="font-mono-num">
                              {item.take ? `${item.take.durationSeconds.toFixed(1)}s` : "Done"}
                            </span>
                          </span>
                        )}
                        {item.status === "error" && (
                          <span className="inline-flex items-center gap-1.5 font-medium text-red-600">
                            <AlertCircle className="h-3.5 w-3.5" />
                            Failed
                          </span>
                        )}
                      </td>

                      <td className="py-2 pl-2 pr-3">
                        <div className="flex items-center justify-end gap-1">
                          {item.take && (
                            <>
                              <button
                                type="button"
                                onClick={() => togglePreviewPlay(item)}
                                aria-label={
                                  playingId === item.id ? "Pause audio" : "Play audio"
                                }
                                className="inline-flex h-7 w-7 items-center justify-center rounded border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                              >
                                {playingId === item.id ? (
                                  <Pause className="h-3.5 w-3.5" />
                                ) : (
                                  <Play className="h-3.5 w-3.5 translate-x-0.5" />
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDownloadSingleAudio(item)}
                                title="Download Audio"
                                className="inline-flex h-7 items-center gap-1 rounded border border-slate-200 bg-white px-2 text-[11px] font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                              >
                                <Download className="h-3 w-3" />
                                {item.take.mimeType === "audio/mpeg"
                                  ? "MP3"
                                  : item.take.mimeType === "audio/ogg"
                                    ? "OGG"
                                    : "WAV"}
                              </button>
                              {item.take.subtitles && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => handleDownloadSingleSubtitle(item, "srt")}
                                    title="Download .SRT"
                                    className="inline-flex h-7 items-center rounded border border-slate-200 bg-white px-2 text-[11px] font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                                  >
                                    SRT
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDownloadSingleSubtitle(item, "ass")}
                                    title="Download .ASS"
                                    className="inline-flex h-7 items-center rounded border border-slate-200 bg-white px-2 text-[11px] font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                                  >
                                    ASS
                                  </button>
                                </>
                              )}
                            </>
                          )}

                          {item.status === "error" && !isRunning && (
                            <button
                              type="button"
                              onClick={() => onRetryItem(item.id)}
                              title="Retry item"
                              className="inline-flex h-7 items-center gap-1 rounded border border-slate-200 bg-white px-2 text-[11px] font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                            >
                              <RotateCw className="h-3 w-3" />
                              Retry
                            </button>
                          )}

                          {!isItemBusy && (
                            <button
                              type="button"
                              onClick={() => onRemoveItem(item.id)}
                              aria-label="Remove row"
                              className="inline-flex h-7 w-7 items-center justify-center rounded text-slate-400 hover:bg-red-50 hover:text-red-600"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}

      {/* Batch Action Bar */}
      {items.length > 0 && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4 border-t border-slate-100 pt-4">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 font-mono-num">
            <span>
              {maxBatchItems === null
                ? `Cap: Unlimited (${planName})`
                : quotaPeriod === "daily"
                  ? `Daily batch allowance: ${remainingDailyBatch} / ${maxBatchItems} left today (${planName} · resets daily)`
                  : `Cap: ${counts.queued + counts.error} / ${maxBatchItems} per run (${planName})`}
            </span>
            {remainingDailyBatch !== null && counts.queued + counts.error > remainingDailyBatch && (
              <button
                type="button"
                onClick={() => onRequestUpgrade("standard")}
                className="font-sans font-medium text-blue-600 hover:text-blue-700 underline cursor-pointer"
              >
                Raise cap
              </button>
            )}
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 w-full sm:w-auto">
            {counts.done > 0 && (
              <button
                type="button"
                onClick={handleDownloadAllZip}
                className="inline-flex min-h-[40px] sm:min-h-0 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <FolderArchive className="h-3.5 w-3.5" />
                Download All .ZIP ({counts.done})
              </button>
            )}

            {isRunning ? (
              <button
                type="button"
                onClick={onStopBatch}
                className="inline-flex min-h-[40px] sm:min-h-0 items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Square className="h-3.5 w-3.5 fill-current" />
                Stop Batch
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  if (
                    remainingDailyBatch !== null &&
                    counts.queued + counts.error > remainingDailyBatch
                  ) {
                    onRequestUpgrade("standard");
                    return;
                  }
                  onStartBatch(true);
                }}
                disabled={counts.queued + counts.error === 0}
                className="inline-flex min-h-[40px] sm:min-h-0 items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Play className="h-3.5 w-3.5 fill-current" />
                Generate All ({counts.queued + counts.error})
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

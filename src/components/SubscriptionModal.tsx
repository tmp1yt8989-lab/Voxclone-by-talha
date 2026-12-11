import {
  ArrowLeft,
  Check,
  Copy,
  Download,
  ImageUp,
  Loader2,
  ShieldCheck,
  Smartphone,
  Trash2,
  X,
} from "lucide-react";
import { DragEvent, FormEvent, useEffect, useRef, useState } from "react";
import {
  BkashVerificationResult,
  PlanTier,
  SubscriptionInvoice,
  SubscriptionPlan,
  SubscriptionState,
} from "../types";

export interface BkashVerifyPayload {
  planId: PlanTier;
  screenshotBase64: string;
  screenshotMimeType: string;
  billingEmail: string;
  senderNumber: string;
  transactionId: string;
}

interface SubscriptionModalProps {
  isOpen: boolean;
  initialTab?: "plans" | "billing";
  highlightedPlan?: PlanTier | null;
  subscription: SubscriptionState;
  plans: SubscriptionPlan[];
  isSubmitting: boolean;
  errorMessage: string | null;
  onClose: () => void;
  onVerifyBkash: (payload: BkashVerifyPayload) => Promise<BkashVerificationResult | null>;
  onSwitchFree: () => Promise<boolean>;
  onCancel: (immediate: boolean) => Promise<void>;
  onResume: () => Promise<void>;
}

function formatShortDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function readFileAsBase64(file: File): Promise<{ base64: string; dataUrl: string; mimeType: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === "string" ? reader.result : "";
      const commaIdx = dataUrl.indexOf(",");
      if (commaIdx < 0) {
        reject(new Error("Could not read screenshot file."));
        return;
      }
      resolve({
        base64: dataUrl.slice(commaIdx + 1),
        dataUrl,
        mimeType: file.type || "image/png",
      });
    };
    reader.onerror = () => reject(new Error("Failed to read screenshot image."));
    reader.readAsDataURL(file);
  });
}

export default function SubscriptionModal({
  isOpen,
  initialTab = "plans",
  highlightedPlan = null,
  subscription,
  plans,
  isSubmitting,
  errorMessage,
  onClose,
  onVerifyBkash,
  onSwitchFree,
  onCancel,
  onResume,
}: SubscriptionModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [tab, setTab] = useState<"plans" | "billing">(initialTab);
  const [checkoutPlanId, setCheckoutPlanId] = useState<PlanTier | null>(null);

  const [billingEmail, setBillingEmail] = useState(
    subscription.billingEmail || "creator@harclone.studio"
  );
  const [senderNumber, setSenderNumber] = useState("");
  const [transactionId, setTransactionId] = useState("");
  const [screenshotFileName, setScreenshotFileName] = useState("");
  const [screenshotMimeType, setScreenshotMimeType] = useState("image/png");
  const [screenshotBase64, setScreenshotBase64] = useState("");
  const [screenshotPreviewUrl, setScreenshotPreviewUrl] = useState("");
  const [isDragging, setIsDragging] = useState(false);
  const [copiedNumber, setCopiedNumber] = useState(false);

  const [localValidationError, setLocalValidationError] = useState<string | null>(null);
  const [successNotice, setSuccessNotice] = useState<string | null>(null);

  const bkashNumber = subscription.bkashMerchantNumber || "01972628525";

  useEffect(() => {
    if (!isOpen) return;
    setTab(initialTab);
    setCheckoutPlanId(null);
    setLocalValidationError(null);
    setSuccessNotice(null);
    setBillingEmail(subscription.billingEmail || "creator@harclone.studio");
    setScreenshotBase64("");
    setScreenshotPreviewUrl("");
    setScreenshotFileName("");
    setSenderNumber("");
    setTransactionId("");
  }, [isOpen, initialTab, subscription.billingEmail]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const currentPlan =
    plans.find((p) => p.id === subscription.planId) || plans[0];
  const checkoutPlan = plans.find((p) => p.id === checkoutPlanId) || null;

  const handleCopyNumber = async () => {
    try {
      await navigator.clipboard.writeText(bkashNumber);
      setCopiedNumber(true);
      setTimeout(() => setCopiedNumber(false), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleSelectScreenshotFile = async (file: File | undefined) => {
    if (!file) return;
    setLocalValidationError(null);
    const allowed = ["image/png", "image/jpeg", "image/jpg", "image/webp"];
    if (!allowed.includes(file.type.toLowerCase())) {
      setLocalValidationError("Please upload a PNG, JPG, or WebP bKash screenshot.");
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      setLocalValidationError("Screenshot must be under 8 MB.");
      return;
    }

    try {
      const read = await readFileAsBase64(file);
      setScreenshotBase64(read.base64);
      setScreenshotPreviewUrl(read.dataUrl);
      setScreenshotMimeType(read.mimeType);
      setScreenshotFileName(file.name);
    } catch (err) {
      setLocalValidationError(
        err instanceof Error ? err.message : "Could not load screenshot file."
      );
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleDropScreenshot = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void handleSelectScreenshotFile(file);
  };

  const handleSelectPlanClick = async (plan: SubscriptionPlan) => {
    setLocalValidationError(null);
    setSuccessNotice(null);

    if (plan.id === subscription.planId) return;

    if (plan.id === "free") {
      const ok = await onSwitchFree();
      if (ok) {
        setSuccessNotice("Switched workspace to the Free plan.");
      }
      return;
    }

    setCheckoutPlanId(plan.id);
  };

  const handleVerifySubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!checkoutPlan) return;
    setLocalValidationError(null);
    setSuccessNotice(null);

    if (!screenshotBase64) {
      setLocalValidationError("Please upload your bKash payment confirmation screenshot first.");
      return;
    }

    if (!billingEmail.includes("@")) {
      setLocalValidationError("Enter a valid email address for your receipt.");
      return;
    }

    const result = await onVerifyBkash({
      planId: checkoutPlan.id,
      screenshotBase64,
      screenshotMimeType,
      billingEmail: billingEmail.trim(),
      senderNumber: senderNumber.trim(),
      transactionId: transactionId.trim(),
    });

    if (result?.verified) {
      setCheckoutPlanId(null);
      setTab("billing");
      setSuccessNotice(
        `bKash payment of ৳${result.amountBdtDetected} verified (TrxID: ${result.transactionIdDetected}). ${checkoutPlan.name} plan is now active!`
      );
    }
  };

  const handleDownloadReceipt = (invoice: SubscriptionInvoice) => {
    const lines = [
      "Harclone Studio — bKash Payment Receipt",
      "=======================================",
      `Invoice ID: ${invoice.id}`,
      `Date: ${formatShortDate(invoice.date)}`,
      `Billing Email: ${subscription.billingEmail}`,
      `Plan: ${invoice.planName}`,
      `Payment Method: ${invoice.paymentMethod}`,
      `Paid To bKash: ${invoice.bkashReceiver}`,
      `Sender: ${invoice.bkashSender}`,
      `Transaction ID (TrxID): ${invoice.transactionId}`,
      `Amount Paid: ৳${invoice.amountBdt} BDT`,
      `Status: ${invoice.status.toUpperCase()}`,
    ].join("\n");

    const blob = new Blob([lines], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${invoice.id.toLowerCase()}-bkash-receipt.txt`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const isDailyPlan = currentPlan?.quotaPeriod === "daily";
  const usedVoicesForDisplay = isDailyPlan
    ? subscription.dailyCustomVoicesUsed
    : subscription.customVoicesCount;
  const uploadPct = currentPlan
    ? Math.min(
        100,
        Math.round((usedVoicesForDisplay / Math.max(1, currentPlan.maxCustomVoices)) * 100)
      )
    : 0;
  const dailyWordPct =
    currentPlan?.maxWordsPerDay !== null && currentPlan?.maxWordsPerDay
      ? Math.min(100, Math.round((subscription.dailyWordsUsed / currentPlan.maxWordsPerDay) * 100))
      : 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-2 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="subscription-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-4xl rounded-xl border border-slate-200 bg-white shadow-xl overflow-hidden flex flex-col max-h-[94dvh] sm:max-h-[92vh]">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4 border-b border-slate-100 px-4 sm:px-6 py-3.5 sm:py-4">
          <div className="flex items-start justify-between gap-3 min-w-0">
            <div className="min-w-0">
              <h2
                id="subscription-modal-title"
                className="font-display text-base sm:text-lg font-semibold text-slate-900"
              >
                {checkoutPlan
                  ? `bKash Payment · ${checkoutPlan.name} (৳${checkoutPlan.priceBdt})`
                  : "Subscription & bKash Billing"}
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                {checkoutPlan
                  ? `Send ৳${checkoutPlan.priceBdt} via bKash to ${bkashNumber} and upload your screenshot to verify.`
                  : isDailyPlan
                    ? `Active plan: ${currentPlan?.name || "Free"} · ${subscription.dailyWordsUsed}/${currentPlan?.maxWordsPerDay ?? 300} words today · Restores tomorrow`
                    : `Active plan: ${currentPlan?.name || "Standard"} · ${subscription.customVoicesCount}/${currentPlan?.maxCustomVoices ?? 10} video/audio uploads used`}
              </p>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close subscription dialog"
              className="sm:hidden inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {!checkoutPlan && (
              <div className="grid grid-cols-2 sm:flex items-center gap-0.5 rounded-lg bg-slate-100 p-0.5 w-full sm:w-auto">
                <button
                  type="button"
                  onClick={() => setTab("plans")}
                  className={`min-h-[34px] sm:min-h-0 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    tab === "plans"
                      ? "bg-white text-slate-900 shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  Plans &amp; Pricing
                </button>
                <button
                  type="button"
                  onClick={() => setTab("billing")}
                  className={`min-h-[34px] sm:min-h-0 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    tab === "billing"
                      ? "bg-white text-slate-900 shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  Usage &amp; Billing
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={onClose}
              aria-label="Close subscription dialog"
              className="hidden sm:inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 sm:py-5 flex flex-col gap-5">
          {successNotice && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-800">
              {successNotice}
            </div>
          )}

          {(errorMessage || localValidationError) && (
            <div
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-800"
            >
              {localValidationError || errorMessage}
            </div>
          )}

          {/* BKASH CHECKOUT & SCREENSHOT VERIFICATION VIEW */}
          {checkoutPlan ? (
            <form
              onSubmit={handleVerifySubmit}
              className="grid grid-cols-1 lg:grid-cols-[1.25fr_0.75fr] gap-5 sm:gap-6"
            >
              <div className="flex flex-col gap-4">
                <button
                  type="button"
                  onClick={() => {
                    setCheckoutPlanId(null);
                    setLocalValidationError(null);
                  }}
                  className="inline-flex items-center gap-1.5 self-start text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  Back to Plans
                </button>

                {/* bKash Number & Instructions Box */}
                <div className="rounded-xl border border-[#E2136E]/25 bg-[#FFF5F9] p-4 flex flex-col gap-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#E2136E] text-white shrink-0">
                        <Smartphone className="h-4 w-4" />
                      </div>
                      <div>
                        <div className="text-xs font-semibold text-slate-900">
                          bKash Send Money / Payment
                        </div>
                        <div className="text-[11px] text-slate-600">
                          Send exact plan amount to this bKash number
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="font-mono-num text-base font-bold tracking-wide text-[#B80D58]">
                        {bkashNumber}
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleCopyNumber()}
                        className="inline-flex items-center gap-1 rounded-md border border-[#E2136E]/30 bg-white px-2.5 py-1 text-xs font-medium text-[#B80D58] hover:bg-[#E2136E]/5 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        {copiedNumber ? (
                          <>
                            <Check className="h-3 w-3" />
                            Copied
                          </>
                        ) : (
                          <>
                            <Copy className="h-3 w-3" />
                            Copy
                          </>
                        )}
                      </button>
                    </div>
                  </div>

                  <ol className="grid grid-cols-1 sm:grid-cols-3 gap-2 border-t border-[#E2136E]/15 pt-2.5 text-[11px] text-slate-700">
                    <li>
                      <span className="font-semibold text-slate-900">1.</span> Open bKash &amp; tap{" "}
                      <span className="font-semibold">Send Money</span>
                    </li>
                    <li>
                      <span className="font-semibold text-slate-900">2.</span> Send{" "}
                      <span className="font-mono-num font-bold text-[#B80D58]">
                        ৳{checkoutPlan.priceBdt}
                      </span>{" "}
                      to <span className="font-mono-num font-semibold">{bkashNumber}</span>
                    </li>
                    <li>
                      <span className="font-semibold text-slate-900">3.</span> Upload the
                      confirmation screenshot below
                    </li>
                  </ol>
                </div>

                {/* Screenshot Upload Dropzone */}
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Upload bKash Payment Screenshot (Required)
                  </label>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={(e) => void handleSelectScreenshotFile(e.target.files?.[0])}
                  />

                  {screenshotPreviewUrl ? (
                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <img
                          src={screenshotPreviewUrl}
                          alt="Uploaded bKash screenshot preview"
                          className="h-16 w-16 rounded-md border border-slate-200 object-cover bg-white shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-slate-900 truncate">
                            {screenshotFileName}
                          </div>
                          <div className="mt-0.5 text-[11px] text-emerald-700 font-medium">
                            Screenshot ready for verification
                          </div>
                          <button
                            type="button"
                            onClick={() => fileInputRef.current?.click()}
                            className="mt-1 text-[11px] font-medium text-blue-600 hover:text-blue-700 cursor-pointer"
                          >
                            Replace image
                          </button>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          setScreenshotBase64("");
                          setScreenshotPreviewUrl("");
                          setScreenshotFileName("");
                        }}
                        aria-label="Remove screenshot"
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  ) : (
                    <div
                      onDragOver={(e) => {
                        e.preventDefault();
                        setIsDragging(true);
                      }}
                      onDragLeave={() => setIsDragging(false)}
                      onDrop={handleDropScreenshot}
                      onClick={() => fileInputRef.current?.click()}
                      className={`rounded-lg border border-dashed px-4 py-6 text-center transition-colors cursor-pointer ${
                        isDragging
                          ? "border-[#E2136E] bg-[#FFF5F9]"
                          : "border-slate-300 bg-slate-50/70 hover:border-slate-400"
                      }`}
                    >
                      <ImageUp className="mx-auto h-6 w-6 text-slate-500" />
                      <p className="mt-2 text-xs font-semibold text-slate-900">
                        Click or drop your bKash confirmation screenshot here
                      </p>
                      <p className="mt-0.5 text-[11px] text-slate-500">
                        PNG, JPG, or WebP showing ৳{checkoutPlan.priceBdt} sent to {bkashNumber}
                      </p>
                    </div>
                  )}
                </div>

                {/* Optional Sender & TrxID & Email */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="bkash-sender-number"
                      className="block text-xs font-medium text-slate-700 mb-1.5"
                    >
                      Your bKash Number (Optional)
                    </label>
                    <input
                      id="bkash-sender-number"
                      type="tel"
                      value={senderNumber}
                      onChange={(e) => setSenderNumber(e.target.value)}
                      placeholder="01XXXXXXXXX"
                      className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 font-mono-num text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="bkash-trx-id"
                      className="block text-xs font-medium text-slate-700 mb-1.5"
                    >
                      TrxID (Optional)
                    </label>
                    <input
                      id="bkash-trx-id"
                      type="text"
                      value={transactionId}
                      onChange={(e) => setTransactionId(e.target.value.toUpperCase())}
                      placeholder="Auto-read from screenshot"
                      className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 font-mono-num text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="sub-billing-email"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    Receipt Email
                  </label>
                  <input
                    id="sub-billing-email"
                    type="email"
                    required
                    value={billingEmail}
                    onChange={(e) => setBillingEmail(e.target.value)}
                    className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>
              </div>

              {/* Order Summary */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-5 flex flex-col justify-between gap-5">
                <div className="flex flex-col gap-3">
                  <div className="text-xs font-semibold text-slate-500">Order Summary</div>
                  <div>
                    <div className="text-base font-semibold text-slate-900">
                      {checkoutPlan.name} Plan
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500">{checkoutPlan.audience}</p>
                  </div>

                  <dl className="border-t border-slate-200 pt-3 flex flex-col gap-2 text-xs">
                    <div className="flex justify-between">
                      <dt className="text-slate-600">Payment Method</dt>
                      <dd className="font-semibold text-[#B80D58]">bKash</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-slate-600">bKash Number</dt>
                      <dd className="font-mono-num font-medium text-slate-900">{bkashNumber}</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-slate-600">Word Limit</dt>
                      <dd className="font-mono-num text-slate-900">
                        {checkoutPlan.maxWordsPerGeneration === null
                          ? "Unlimited"
                          : `${checkoutPlan.maxWordsPerGeneration.toLocaleString()} words`}
                      </dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-slate-600">Video/Audio Uploads</dt>
                      <dd className="font-mono-num text-slate-900">
                        {checkoutPlan.maxCustomVoices}
                      </dd>
                    </div>
                    <div className="flex justify-between border-t border-slate-200 pt-2 text-sm font-semibold">
                      <dt className="text-slate-900">Total Amount</dt>
                      <dd className="font-mono-num text-slate-900">
                        ৳{checkoutPlan.priceBdt} Taka
                      </dd>
                    </div>
                  </dl>

                  <div className="flex items-start gap-2 text-[11px] text-slate-500 pt-1">
                    <ShieldCheck className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                    <span>
                      Your uploaded bKash screenshot is verified automatically to unlock{" "}
                      {checkoutPlan.name} access immediately.
                    </span>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={isSubmitting || !screenshotBase64}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#E2136E] px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#c80f60] disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {isSubmitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  {isSubmitting
                    ? "Verifying bKash Screenshot..."
                    : `Verify & Unlock ${checkoutPlan.name}`}
                </button>
              </div>
            </form>
          ) : tab === "plans" ? (
            /* PLANS TAB */
            <div className="flex flex-col gap-5">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-slate-50 px-4 py-2.5 text-xs">
                <div className="flex items-center gap-2 text-slate-700">
                  <Smartphone className="h-4 w-4 text-[#E2136E] shrink-0" />
                  <span>
                    Pay via <span className="font-semibold text-slate-900">bKash</span> to{" "}
                    <span className="font-mono-num font-bold text-[#B80D58]">{bkashNumber}</span>{" "}
                    and upload your payment screenshot to verify &amp; unlock access.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => void handleCopyNumber()}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {copiedNumber ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                  {copiedNumber ? "Copied" : "Copy Number"}
                </button>
              </div>

              {/* 3 Plan Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {plans.map((plan) => {
                  const isCurrent = plan.id === subscription.planId;
                  const isHighlighted =
                    highlightedPlan === plan.id ||
                    (!highlightedPlan && plan.id === "standard");

                  return (
                    <div
                      key={plan.id}
                      className={`rounded-xl border p-5 flex flex-col justify-between gap-5 ${
                        isHighlighted
                          ? "border-blue-600 bg-blue-50/20"
                          : "border-slate-200 bg-white"
                      }`}
                    >
                      <div className="flex flex-col gap-3">
                        <div>
                          <div className="flex items-center justify-between gap-2">
                            <h3 className="font-display text-base font-semibold text-slate-900">
                              {plan.name}
                            </h3>
                            {isCurrent && (
                              <span className="font-mono-num text-[11px] font-medium text-blue-700">
                                Current
                              </span>
                            )}
                          </div>
                          <p className="mt-1 text-xs leading-relaxed text-slate-500">
                            {plan.audience}
                          </p>
                        </div>

                        <div className="flex items-baseline gap-1.5 border-b border-slate-100 pb-4">
                          <span className="font-display text-3xl font-bold tracking-tight text-slate-900 font-mono-num">
                            ৳{plan.priceBdt}
                          </span>
                          <span className="text-xs text-slate-500">
                            {plan.priceBdt === 0 ? "Free · Daily restore" : "Taka / month"}
                          </span>
                        </div>

                        <ul className="flex flex-col gap-2.5 text-xs text-slate-700">
                          {plan.features.map((feat) => (
                            <li key={feat} className="flex items-start gap-2">
                              <Check className="h-3.5 w-3.5 text-blue-600 shrink-0 mt-0.5" />
                              <span>{feat}</span>
                            </li>
                          ))}
                        </ul>
                      </div>

                      <button
                        type="button"
                        disabled={isCurrent || isSubmitting}
                        onClick={() => void handleSelectPlanClick(plan)}
                        className={`w-full rounded-lg px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-default ${
                          isCurrent
                            ? "border border-slate-200 bg-slate-50 text-slate-500"
                            : isHighlighted
                              ? "bg-blue-600 text-white hover:bg-blue-700"
                              : "bg-slate-900 text-white hover:bg-slate-800"
                        }`}
                      >
                        {isCurrent
                          ? "Active Plan"
                          : plan.id === "free"
                            ? "Switch to Free"
                            : `Buy via bKash (৳${plan.priceBdt})`}
                      </button>
                    </div>
                  );
                })}
              </div>

              {/* Concrete Limits Matrix */}
              <div className="overflow-x-auto rounded-lg border border-slate-200">
                <table className="w-full min-w-[540px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/80 text-slate-500">
                      <th className="py-2.5 px-4 font-medium">Entitlement</th>
                      {plans.map((p) => (
                        <th key={p.id} className="py-2.5 px-4 font-semibold text-slate-900">
                          {p.name}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    <tr>
                      <td className="py-2 px-4 text-slate-600">Price (bKash)</td>
                      {plans.map((p) => (
                        <td key={p.id} className="py-2 px-4 font-mono-num font-semibold text-slate-900">
                          {p.priceBdt === 0 ? "Free" : `৳${p.priceBdt} Taka`}
                        </td>
                      ))}
                    </tr>
                    <tr>
                      <td className="py-2 px-4 text-slate-600">Quota Cycle</td>
                      {plans.map((p) => (
                        <td key={p.id} className="py-2 px-4 font-medium text-slate-900">
                          {p.quotaPeriod === "daily" ? "Daily (auto-restores every day)" : "Monthly"}
                        </td>
                      ))}
                    </tr>
                    <tr>
                      <td className="py-2 px-4 text-slate-600">Word Limit</td>
                      {plans.map((p) => (
                        <td key={p.id} className="py-2 px-4 font-mono-num text-slate-900">
                          {p.maxWordsPerDay !== null
                            ? `${p.maxWordsPerDay.toLocaleString()} words / day`
                            : p.maxWordsPerGeneration === null
                              ? "Unlimited"
                              : `${p.maxWordsPerGeneration.toLocaleString()} words / script`}
                        </td>
                      ))}
                    </tr>
                    <tr>
                      <td className="py-2 px-4 text-slate-600">Video / Audio &amp; YouTube Clones</td>
                      {plans.map((p) => (
                        <td key={p.id} className="py-2 px-4 font-mono-num text-slate-900">
                          {p.maxCustomVoices} {p.quotaPeriod === "daily" ? "/ day" : "/ month"}
                        </td>
                      ))}
                    </tr>
                    <tr>
                      <td className="py-2 px-4 text-slate-600">Batch Queue &amp; Subtitles</td>
                      {plans.map((p) => (
                        <td key={p.id} className="py-2 px-4 font-mono-num text-slate-900">
                          {p.maxBatchItems === null
                            ? "Unlimited"
                            : p.quotaPeriod === "daily"
                              ? `${p.maxBatchItems} scripts / day`
                              : `${p.maxBatchItems} scripts / run`}
                        </td>
                      ))}
                    </tr>
                    <tr>
                      <td className="py-2 px-4 text-slate-600">Audio formats &amp; channels</td>
                      {plans.map((p) => (
                        <td key={p.id} className="py-2 px-4 text-slate-900">
                          {p.allowOgg && p.allowStereo
                            ? "WAV, MP3, OGG · Mono/Stereo"
                            : "WAV, MP3 · Mono"}
                        </td>
                      ))}
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            /* USAGE & BILLING TAB */
            <div className="flex flex-col gap-6">
              {/* Active Subscription Summary */}
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-5">
                <div>
                  <div className="flex items-center gap-2 text-xs text-slate-500">
                    <span>Current Plan</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {currentPlan?.priceBdt
                        ? `৳${currentPlan.priceBdt} Taka / month`
                        : "Free tier · Daily restore"}
                    </span>
                    {subscription.cancelAtPeriodEnd && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-medium text-amber-700">
                          Ends on {formatShortDate(subscription.currentPeriodEnd)}
                        </span>
                      </>
                    )}
                  </div>
                  <div className="mt-1 font-display text-xl font-bold text-slate-900">
                    {currentPlan?.name || "Free"}
                  </div>
                  <p className="mt-0.5 text-xs text-slate-500 font-mono-num">
                    {isDailyPlan
                      ? `Daily cycle (${subscription.dailyResetDate}) · All Free quotas restore tomorrow`
                      : `Period: ${formatShortDate(subscription.currentPeriodStart)} – ${formatShortDate(subscription.currentPeriodEnd)}`}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setTab("plans")}
                    className="rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {subscription.planId === "free" ? "Upgrade via bKash" : "Change Plan"}
                  </button>

                  {subscription.planId !== "free" &&
                    (subscription.cancelAtPeriodEnd ? (
                      <button
                        type="button"
                        disabled={isSubmitting}
                        onClick={() => void onResume()}
                        className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        Resume Plan
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={isSubmitting}
                        onClick={() => void onCancel(false)}
                        className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        Cancel at Period End
                      </button>
                    ))}
                </div>
              </div>

              {/* Usage Quotas */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                <div className="flex flex-col gap-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-700">
                      {isDailyPlan ? "Voice Clones Today" : "Video / Audio Uploads"}
                    </span>
                    <span className="font-mono-num font-semibold text-slate-900">
                      {usedVoicesForDisplay} / {currentPlan?.maxCustomVoices ?? 1}
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                    <div
                      className="h-full bg-blue-600 transition-all"
                      style={{ width: `${uploadPct}%` }}
                    />
                  </div>
                  {isDailyPlan && (
                    <p className="text-[11px] text-emerald-700">Restores automatically tomorrow</p>
                  )}
                </div>

                <div className="flex flex-col justify-between gap-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-700">
                      {isDailyPlan ? "Daily Word Limit" : "Max Words / Script"}
                    </span>
                    <span className="font-mono-num font-semibold text-slate-900">
                      {isDailyPlan && currentPlan?.maxWordsPerDay !== null
                        ? `${subscription.dailyWordsUsed} / ${currentPlan?.maxWordsPerDay ?? 300}w`
                        : currentPlan?.maxWordsPerGeneration === null
                          ? "Unlimited"
                          : `${currentPlan?.maxWordsPerGeneration ?? 1000} words`}
                    </span>
                  </div>
                  {isDailyPlan ? (
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-full bg-blue-600 transition-all"
                        style={{ width: `${dailyWordPct}%` }}
                      />
                    </div>
                  ) : null}
                  <p className="text-[11px] text-slate-500 font-mono-num">
                    {subscription.wordsGenerated.toLocaleString()} total words generated
                  </p>
                </div>

                <div className="flex flex-col justify-between gap-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-700">
                      {isDailyPlan ? "Batch & Subtitles Today" : "Audio Takes & Subtitles"}
                    </span>
                    <span className="font-mono-num font-semibold text-slate-900">
                      {isDailyPlan
                        ? `${subscription.dailyBatchItemsUsed}/${currentPlan?.maxBatchItems ?? 5} · ${subscription.dailySubtitlesUsed}/${currentPlan?.maxSubtitlesPerDay ?? 5}`
                        : `${subscription.generationsUsed} / ${subscription.subtitleAlignmentsUsed}`}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500">
                    {isDailyPlan
                      ? "All daily features restore tomorrow"
                      : currentPlan?.maxBatchItems === null
                        ? "Unlimited batch queue"
                        : `Max ${currentPlan?.maxBatchItems ?? 30} batch scripts / run`}
                  </p>
                </div>
              </div>

              {/* Payment Method */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-slate-50 px-4 py-3 text-xs">
                <div className="flex items-center gap-2.5">
                  <Smartphone className="h-4 w-4 text-[#E2136E]" />
                  {subscription.paymentMethod ? (
                    <span className="font-medium text-slate-800">
                      bKash verified · To{" "}
                      <span className="font-mono-num">{subscription.paymentMethod.receiverNumber}</span> · TrxID{" "}
                      <span className="font-mono-num">{subscription.paymentMethod.lastTrxId}</span>
                    </span>
                  ) : (
                    <span className="text-slate-600">
                      Free tier · Upgrade anytime via bKash ({bkashNumber})
                    </span>
                  )}
                </div>
                <span className="text-slate-500">{subscription.billingEmail}</span>
              </div>

              {/* Invoices Table */}
              <div>
                <h3 className="text-xs font-semibold text-slate-700 mb-2.5">
                  bKash Payment History
                </h3>
                {subscription.invoices.length === 0 ? (
                  <div className="rounded-lg bg-slate-50 px-4 py-6 text-center text-xs text-slate-500">
                    No verified bKash payments yet. Verified screenshot receipts will appear here.
                  </div>
                ) : (
                  <div className="overflow-x-auto rounded-lg border border-slate-200">
                    <table className="w-full min-w-[580px] border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50/80 text-slate-500">
                          <th className="py-2 px-3 font-medium">Invoice</th>
                          <th className="py-2 px-3 font-medium">Date</th>
                          <th className="py-2 px-3 font-medium">Plan</th>
                          <th className="py-2 px-3 font-medium">TrxID</th>
                          <th className="py-2 px-3 font-medium">Amount</th>
                          <th className="py-2 px-3 font-medium">Status</th>
                          <th className="py-2 px-3 font-medium text-right">Receipt</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 bg-white">
                        {subscription.invoices.map((inv) => (
                          <tr key={inv.id}>
                            <td className="py-2 px-3 font-mono-num font-medium text-slate-900">
                              {inv.id}
                            </td>
                            <td className="py-2 px-3 text-slate-600">
                              {formatShortDate(inv.date)}
                            </td>
                            <td className="py-2 px-3 text-slate-800">{inv.planName}</td>
                            <td className="py-2 px-3 font-mono-num text-slate-700">
                              {inv.transactionId}
                            </td>
                            <td className="py-2 px-3 font-mono-num font-semibold text-slate-900">
                              ৳{inv.amountBdt}
                            </td>
                            <td className="py-2 px-3 capitalize text-emerald-700 font-medium">
                              {inv.status}
                            </td>
                            <td className="py-2 px-3 text-right">
                              <button
                                type="button"
                                onClick={() => handleDownloadReceipt(inv)}
                                className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
                              >
                                <Download className="h-3 w-3" />
                                .TXT
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

import { useEffect, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  ClipboardPaste,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";

const MAX_KEYS = 5;

interface SlotStatus {
  valid: boolean;
  error?: string;
  isQuotaError?: boolean;
}

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  apiKeys: string[];
  hasServerKey: boolean;
  nextKeyIndex: number;
  onSaveApiKeys: (newKeys: string[]) => void;
}

function padSlots(keys: string[]): string[] {
  const padded = keys.slice(0, MAX_KEYS);
  while (padded.length < MAX_KEYS) {
    padded.push("");
  }
  return padded;
}

export function SettingsModal({
  isOpen,
  onClose,
  apiKeys,
  hasServerKey,
  nextKeyIndex,
  onSaveApiKeys,
}: SettingsModalProps) {
  const [slotInputs, setSlotInputs] = useState<string[]>(() =>
    padSlots(apiKeys)
  );
  const [visibleSlots, setVisibleSlots] = useState<boolean[]>(
    Array(MAX_KEYS).fill(false)
  );
  const [slotStatuses, setSlotStatuses] = useState<(SlotStatus | null)[]>(
    Array(MAX_KEYS).fill(null)
  );
  const [showBulkPaste, setShowBulkPaste] = useState(false);
  const [bulkText, setBulkText] = useState("");
  const [isTesting, setIsTesting] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "success" | "warning" | "error";
    message: string;
  } | null>(null);

  useEffect(() => {
    if (isOpen) {
      setSlotInputs(padSlots(apiKeys));
      setVisibleSlots(Array(MAX_KEYS).fill(false));
      setSlotStatuses(Array(MAX_KEYS).fill(null));
      setShowBulkPaste(false);
      setBulkText("");
      setFeedback(null);
    }
  }, [isOpen, apiKeys]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const filledEntries = slotInputs
    .map((val, idx) => ({ val: val.trim(), idx }))
    .filter((item) => item.val.length > 0);
  const isUsingLocalKeys = apiKeys.length > 0;

  const handleSlotChange = (index: number, value: string) => {
    setSlotInputs((prev) => {
      const next = [...prev];
      next[index] = value;
      return next;
    });
    setSlotStatuses((prev) => {
      const next = [...prev];
      next[index] = null;
      return next;
    });
    if (feedback) setFeedback(null);
  };

  const handleApplyBulkPaste = () => {
    const parsed = bulkText
      .split(/[\n,]+/)
      .map((s) => s.trim())
      .filter((s) => s.length > 0);

    if (parsed.length === 0) return;

    const unique: string[] = [];
    for (const k of parsed) {
      if (!unique.includes(k) && unique.length < MAX_KEYS) {
        unique.push(k);
      }
    }

    setSlotInputs(padSlots(unique));
    setSlotStatuses(Array(MAX_KEYS).fill(null));
    setShowBulkPaste(false);
    setBulkText("");
    setFeedback(null);
  };

  const handleSaveAndVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (filledEntries.length === 0) {
      setFeedback({
        type: "error",
        message: "Masukkan minimal 1 Gemini API Key terlebih dahulu.",
      });
      return;
    }

    setIsTesting(true);
    setFeedback(null);

    try {
      const response = await fetch("/api/config/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          apiKeys: slotInputs.map((s) => s.trim()),
        }),
      });

      const payload = await response.json();
      const results: Array<{
        index: number;
        valid: boolean;
        empty?: boolean;
        error?: string;
        isQuotaError?: boolean;
      }> = Array.isArray(payload?.results) ? payload.results : [];

      const nextStatuses: (SlotStatus | null)[] = Array(MAX_KEYS).fill(null);
      const keysToSave: string[] = [];
      const seen = new Set<string>();
      const invalidSlotNumbers: number[] = [];
      let validCount = 0;

      for (const r of results) {
        if (r.empty) continue;
        nextStatuses[r.index] = {
          valid: r.valid,
          error: r.error,
          isQuotaError: r.isQuotaError,
        };

        const rawKey = slotInputs[r.index]?.trim() ?? "";
        if (r.valid || r.isQuotaError) {
          if (r.valid) validCount++;
          if (rawKey && !seen.has(rawKey)) {
            seen.add(rawKey);
            keysToSave.push(rawKey);
          }
        } else {
          invalidSlotNumbers.push(r.index + 1);
        }
      }

      setSlotStatuses(nextStatuses);

      if (keysToSave.length === 0) {
        setFeedback({
          type: "error",
          message:
            "Semua API Key yang dimasukkan tidak valid. Periksa kembali kode API Key Anda.",
        });
        return;
      }

      onSaveApiKeys(keysToSave);

      if (invalidSlotNumbers.length > 0) {
        setFeedback({
          type: "warning",
          message: `${keysToSave.length} API Key disimpan untuk rotasi, namun Key #${invalidSlotNumbers.join(", #")} tidak valid dan dilewati.`,
        });
      } else {
        setFeedback({
          type: "success",
          message: `${validCount} dari ${keysToSave.length} API Key valid & aktif! Sistem akan memutar pemakaian secara bergantian otomatis.`,
        });
      }
    } catch {
      setFeedback({
        type: "error",
        message: "Gagal terhubung ke server untuk memverifikasi API Key.",
      });
    } finally {
      setIsTesting(false);
    }
  };

  const handleClearAll = () => {
    setSlotInputs(Array(MAX_KEYS).fill(""));
    setSlotStatuses(Array(MAX_KEYS).fill(null));
    onSaveApiKeys([]);
    setFeedback({
      type: "success",
      message: hasServerKey
        ? "Daftar API Key browser dihapus. Aplikasi kembali menggunakan konfigurasi server (.env)."
        : "Semua API Key berhasil dihapus dari browser.",
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-modal-title"
        className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-xl"
      >
        {/* Header */}
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-100 bg-white/95 px-6 py-4 backdrop-blur-xs">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-50 text-blue-600">
              <KeyRound className="h-4.5 w-4.5" aria-hidden="true" />
            </div>
            <div>
              <h2
                id="settings-modal-title"
                className="text-base font-bold text-slate-900"
              >
                Pengaturan &amp; Rotasi Gemini API Key
              </h2>
              <p className="text-xs text-slate-500">
                Masukkan hingga 5 API Key agar sistem bergantian otomatis &amp; cadangan saat limit.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup pengaturan"
            className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-5 p-6">
          {/* Status Rotasi Saat Ini */}
          <div
            className={`flex items-start gap-3 rounded-xl border p-3.5 text-xs ${
              isUsingLocalKeys
                ? "border-emerald-200 bg-emerald-50/70 text-emerald-900"
                : hasServerKey
                  ? "border-blue-200 bg-blue-50/70 text-blue-900"
                  : "border-amber-200 bg-amber-50/80 text-amber-900"
            }`}
          >
            {isUsingLocalKeys ? (
              <RefreshCw
                className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600"
                aria-hidden="true"
              />
            ) : (
              <ShieldCheck
                className={`mt-0.5 h-4 w-4 shrink-0 ${
                  hasServerKey ? "text-blue-600" : "text-amber-600"
                }`}
                aria-hidden="true"
              />
            )}
            <div className="space-y-1">
              <p className="font-semibold">
                {isUsingLocalKeys
                  ? `Status: ${apiKeys.length} API Key Aktif (Rotasi Bergantian)`
                  : hasServerKey
                    ? "Status: Menggunakan API Key Server (.env)"
                    : "Status: API Key Belum Diatur"}
              </p>
              <p className="leading-relaxed opacity-90">
                {isUsingLocalKeys
                  ? `Setiap membuat audio, sistem memutar antrean Key #1 s/d #${apiKeys.length} (giliran berikutnya: Key #${(nextKeyIndex % apiKeys.length) + 1}). Jika salah satu kena batas kuota (429), sistem langsung mencoba key berikutnya.`
                  : hasServerKey
                    ? "Server sudah memiliki GEMINI_API_KEY bawaan. Anda tetap bisa mengisi 1–5 API Key pribadi di bawah."
                    : "Masukkan minimal 1 hingga 5 Gemini API Key di bawah ini. Disarankan memakai key dari akun/project Google yang berbeda agar kuotanya terpisah."}
              </p>
            </div>
          </div>

          {/* Form Multi-Key */}
          <form onSubmit={handleSaveAndVerify} className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-700">
                Daftar Gemini API Key (Maksimal {MAX_KEYS} Key)
              </span>
              <button
                type="button"
                onClick={() => setShowBulkPaste((prev) => !prev)}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700 transition-colors hover:bg-slate-100"
              >
                <ClipboardPaste className="h-3 w-3" aria-hidden="true" />
                {showBulkPaste ? "Tutup Tempel Sekaligus" : "Tempel 5 Key Sekaligus"}
              </button>
            </div>

            {showBulkPaste && (
              <div className="space-y-2 rounded-xl border border-blue-200 bg-blue-50/40 p-3">
                <label
                  htmlFor="bulk-keys-textarea"
                  className="block text-[11px] font-medium text-slate-700"
                >
                  Tempel hingga 5 API Key (pisahkan dengan baris baru atau koma):
                </label>
                <textarea
                  id="bulk-keys-textarea"
                  rows={4}
                  value={bulkText}
                  onChange={(e) => setBulkText(e.target.value)}
                  placeholder={"AIzaSy...\nAIzaSy...\nAIzaSy..."}
                  className="w-full rounded-lg border border-slate-200 bg-white p-2.5 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={handleApplyBulkPaste}
                    disabled={!bulkText.trim()}
                    className="rounded-md bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:bg-blue-400"
                  >
                    Isi ke Slot #1–#5
                  </button>
                </div>
              </div>
            )}

            <div className="space-y-2.5">
              {slotInputs.map((val, idx) => {
                const status = slotStatuses[idx];
                const isVisible = visibleSlots[idx];
                return (
                  <div key={idx} className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="w-14 shrink-0 font-mono text-xs font-semibold text-slate-500">
                        Key #{idx + 1}
                      </span>

                      <div className="relative flex-1">
                        <input
                          type={isVisible ? "text" : "password"}
                          value={val}
                          onChange={(e) => handleSlotChange(idx, e.target.value)}
                          placeholder={`Masukkan API Key #${idx + 1} (AIzaSy...)`}
                          autoComplete="off"
                          spellCheck={false}
                          className={`w-full rounded-lg border bg-slate-50/60 py-2 pl-3 pr-16 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 ${
                            status
                              ? status.valid
                                ? "border-emerald-300 focus:border-emerald-600 focus:ring-emerald-600/15"
                                : status.isQuotaError
                                  ? "border-amber-300 focus:border-amber-600 focus:ring-amber-600/15"
                                  : "border-red-300 focus:border-red-600 focus:ring-red-600/15"
                              : "border-slate-200 focus:border-blue-600 focus:ring-blue-600/15"
                          }`}
                        />

                        <div className="absolute inset-y-0 right-0 flex items-center gap-0.5 pr-1.5">
                          {val && (
                            <button
                              type="button"
                              onClick={() => handleSlotChange(idx, "")}
                              aria-label={`Kosongkan Key #${idx + 1}`}
                              className="rounded p-1 text-slate-400 hover:text-slate-700"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              setVisibleSlots((prev) => {
                                const next = [...prev];
                                next[idx] = !next[idx];
                                return next;
                              })
                            }
                            aria-label={
                              isVisible
                                ? `Sembunyikan Key #${idx + 1}`
                                : `Tampilkan Key #${idx + 1}`
                            }
                            className="rounded p-1 text-slate-400 hover:text-slate-700"
                          >
                            {isVisible ? (
                              <EyeOff className="h-3.5 w-3.5" />
                            ) : (
                              <Eye className="h-3.5 w-3.5" />
                            )}
                          </button>
                        </div>
                      </div>

                      {status && (
                        <span
                          className={`shrink-0 rounded-md px-2 py-1 text-[11px] font-semibold ${
                            status.valid
                              ? "bg-emerald-50 text-emerald-700"
                              : status.isQuotaError
                                ? "bg-amber-50 text-amber-700"
                                : "bg-red-50 text-red-700"
                          }`}
                        >
                          {status.valid
                            ? "Valid"
                            : status.isQuotaError
                              ? "Limit (429)"
                              : "Invalid"}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            <p className="text-[11px] leading-relaxed text-slate-500">
              Tips: Agar batas kuota tidak saling terhubung, gunakan API Key yang dibuat dari{" "}
              <strong>akun atau project Google Cloud yang berbeda</strong>. Semua key disimpan lokal di browser Anda.
            </p>

            {feedback && (
              <div
                role="alert"
                className={`flex items-start gap-2 rounded-lg border px-3 py-2.5 text-xs ${
                  feedback.type === "success"
                    ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                    : feedback.type === "warning"
                      ? "border-amber-200 bg-amber-50 text-amber-800"
                      : "border-red-200 bg-red-50 text-red-800"
                }`}
              >
                {feedback.type === "success" ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                ) : (
                  <AlertCircle
                    className={`mt-0.5 h-4 w-4 shrink-0 ${
                      feedback.type === "warning"
                        ? "text-amber-600"
                        : "text-red-600"
                    }`}
                  />
                )}
                <span>{feedback.message}</span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              {isUsingLocalKeys ? (
                <button
                  type="button"
                  onClick={handleClearAll}
                  disabled={isTesting}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 py-2 text-xs font-semibold text-red-600 transition-colors hover:bg-red-50 disabled:opacity-50"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Hapus Semua Key
                </button>
              ) : (
                <span />
              )}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900"
                >
                  Tutup
                </button>
                <button
                  type="submit"
                  disabled={isTesting || filledEntries.length === 0}
                  className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-blue-400"
                >
                  {isTesting ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Menguji {filledEntries.length} Key...
                    </>
                  ) : (
                    `Simpan & Uji (${filledEntries.length} Key)`
                  )}
                </button>
              </div>
            </div>
          </form>

          {/* Panduan Langkah-Langkah Mendapatkan API Key */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 pb-3">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                Langkah Mendapatkan Gemini API Key (Gratis)
              </h3>
              <a
                href="https://aistudio.google.com/apikey"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded-md bg-blue-600 px-2.5 py-1 text-[11px] font-semibold text-white transition-colors hover:bg-blue-700"
              >
                Buka Google AI Studio
                <ExternalLink className="h-3 w-3" aria-hidden="true" />
              </a>
            </div>

            <ol className="mt-3.5 space-y-2 text-xs leading-relaxed text-slate-700">
              <li className="flex items-start gap-2.5">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-blue-100 text-[11px] font-bold text-blue-700">
                  1
                </span>
                <span>
                  Klik <strong>Buka Google AI Studio</strong> atau kunjungi{" "}
                  <a
                    href="https://aistudio.google.com/apikey"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-medium text-blue-600 underline hover:text-blue-700"
                  >
                    aistudio.google.com/apikey
                  </a>{" "}
                  lalu login dengan akun Google Anda.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-blue-100 text-[11px] font-bold text-blue-700">
                  2
                </span>
                <span>
                  Klik <strong>&quot;Create API key&quot;</strong>, pilih project yang tersedia atau buat project baru (untuk kuota terpisah, buat dari akun/project berbeda).
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-blue-100 text-[11px] font-bold text-blue-700">
                  3
                </span>
                <span>
                  Salin kode key (<code className="rounded bg-slate-200/70 px-1 py-0.5 font-mono text-[11px]">AIzaSy...</code>) dan masukkan ke <strong>Key #1 s/d Key #5</strong> di atas, lalu klik <strong>Simpan &amp; Uji</strong>.
                </span>
              </li>
            </ol>
          </div>
        </div>
      </div>
    </div>
  );
}

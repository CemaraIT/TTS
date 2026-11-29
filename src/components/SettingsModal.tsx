import { useEffect, useState } from "react";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ClipboardPaste,
  Code2,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";

const MAX_KEYS = 5;
const ACCESS_KEY_STORAGE_KEY = "tutursuara_external_access_key";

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
  serverKeyCount: number;
  hasAccessKey: boolean;
  accessKeyMasked: string;
  nextKeyIndex: number;
  onSaveApiKeys: (newKeys: string[]) => Promise<void>;
  onRefreshServerStatus: () => Promise<void>;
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
  serverKeyCount,
  hasAccessKey,
  accessKeyMasked,
  nextKeyIndex,
  onSaveApiKeys,
  onRefreshServerStatus,
}: SettingsModalProps) {
  const [activeTab, setActiveTab] = useState<"gemini" | "external">("gemini");

  // Tab 1: Gemini API Keys (1-5)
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

  // Tab 2: External API Access Key
  const [accessKeyInput, setAccessKeyInput] = useState<string>(() => {
    try {
      return localStorage.getItem(ACCESS_KEY_STORAGE_KEY) ?? "";
    } catch {
      return "";
    }
  });
  const [showAccessKey, setShowAccessKey] = useState(false);
  const [isSavingAccessKey, setIsSavingAccessKey] = useState(false);
  const [accessFeedback, setAccessFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);
  const [codeLang, setCodeLang] = useState<"curl" | "js" | "python">("curl");
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedKey, setCopiedKey] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setSlotInputs(padSlots(apiKeys));
      setVisibleSlots(Array(MAX_KEYS).fill(false));
      setSlotStatuses(Array(MAX_KEYS).fill(null));
      setShowBulkPaste(false);
      setBulkText("");
      setFeedback(null);
      setAccessFeedback(null);
      setCopiedCode(false);
      setCopiedKey(false);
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
  const originUrl =
    typeof window !== "undefined" ? window.location.origin : "http://localhost:3005";
  const displayKeyForDocs =
    accessKeyInput.trim() || accessKeyMasked || "MASUKKAN_API_KEY_ANDA";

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

      await onSaveApiKeys(keysToSave);

      if (invalidSlotNumbers.length > 0) {
        setFeedback({
          type: "warning",
          message: `${keysToSave.length} API Key disimpan (browser & server), namun Key #${invalidSlotNumbers.join(", #")} tidak valid dan dilewati.`,
        });
      } else {
        setFeedback({
          type: "success",
          message: `${validCount} dari ${keysToSave.length} API Key valid & aktif di browser maupun server! Siap dipakai di web dan API Eksternal.`,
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

  const handleClearAll = async () => {
    setSlotInputs(Array(MAX_KEYS).fill(""));
    setSlotStatuses(Array(MAX_KEYS).fill(null));
    await onSaveApiKeys([]);
    setFeedback({
      type: "success",
      message: "Daftar API Key berhasil dihapus dari browser dan konfigurasi server.",
    });
  };

  const handleAccessKeyAction = async (action: "generate" | "set" | "clear") => {
    setIsSavingAccessKey(true);
    setAccessFeedback(null);
    try {
      const response = await fetch("/api/config/access-key", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          apiKey: action === "set" ? accessKeyInput.trim() : undefined,
        }),
      });
      const payload = await response.json();
      if (!response.ok) {
        setAccessFeedback({
          type: "error",
          message: payload?.error || "Gagal menyimpan TuturSuara API Key.",
        });
        return;
      }

      const savedKey = typeof payload.accessKey === "string" ? payload.accessKey : "";
      setAccessKeyInput(savedKey);
      if (action === "generate" || action === "set") {
        setShowAccessKey(true);
      }
      try {
        if (savedKey) {
          localStorage.setItem(ACCESS_KEY_STORAGE_KEY, savedKey);
        } else {
          localStorage.removeItem(ACCESS_KEY_STORAGE_KEY);
        }
      } catch {
        // Abaikan
      }
      await onRefreshServerStatus();
      setAccessFeedback({
        type: "success",
        message:
          action === "clear"
            ? "API Key eksternal berhasil dinonaktifkan."
            : action === "generate"
              ? "API Key baru berhasil dibuat dan diaktifkan di server!"
              : "API Key eksternal berhasil disimpan!",
      });
    } catch {
      setAccessFeedback({
        type: "error",
        message: "Gagal terhubung ke server.",
      });
    } finally {
      setIsSavingAccessKey(false);
    }
  };

  const codeSnippets: Record<"curl" | "js" | "python", string> = {
    curl: `curl -X POST "${originUrl}/api/v1/tts" \\
  -H "Content-Type: application/json" \\
  -H "x-api-key: ${displayKeyForDocs}" \\
  -d '{
    "text": "Halo, ini adalah suara otomatis dari sistem lain.",
    "voice": "Vindemiatrix",
    "style": "soft-life-story",
    "format": "mp3"
  }' \\
  --output hasil_suara.mp3`,
    js: `const res = await fetch("${originUrl}/api/v1/tts", {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    "x-api-key": "${displayKeyForDocs}",
  },
  body: JSON.stringify({
    text: "Halo, ini adalah suara otomatis dari sistem lain.",
    voice: "Leda",
    style: "kids-playful",
    format: "mp3", // "mp3", "wav", atau "json"
  }),
});

if (!res.ok) throw new Error(await res.text());
const arrayBuffer = await res.arrayBuffer();
// Simpan arrayBuffer menjadi file hasil_suara.mp3`,
    python: `import requests

res = requests.post(
    "${originUrl}/api/v1/tts",
    headers={"x-api-key": "${displayKeyForDocs}"},
    json={
        "text": "Halo, ini adalah suara otomatis dari sistem lain.",
        "voice": "Achird",
        "style": "soft-life-story",
        "format": "mp3",  # "mp3", "wav", atau "json"
    },
)
res.raise_for_status()

with open("hasil_suara.mp3", "wb") as f:
    f.write(res.content)`,
  };

  const copyText = async (text: string, which: "key" | "code") => {
    try {
      await navigator.clipboard.writeText(text);
      if (which === "key") {
        setCopiedKey(true);
        setTimeout(() => setCopiedKey(false), 1800);
      } else {
        setCopiedCode(true);
        setTimeout(() => setCopiedCode(false), 1800);
      }
    } catch {
      // Abaikan jika clipboard ditolak
    }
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
        <div className="sticky top-0 z-10 border-b border-slate-100 bg-white/95 px-6 pt-4 pb-3 backdrop-blur-xs">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-50 text-blue-600">
                <KeyRound className="h-4.5 w-4.5" aria-hidden="true" />
              </div>
              <div>
                <h2
                  id="settings-modal-title"
                  className="text-base font-bold text-slate-900"
                >
                  Pengaturan API &amp; Integrasi
                </h2>
                <p className="text-xs text-slate-500">
                  Kelola rotasi 5 Gemini API Key &amp; koneksi REST API untuk sistem eksternal.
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

          <div
            role="tablist"
            aria-label="Tab pengaturan"
            className="mt-3.5 inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "gemini"}
              onClick={() => setActiveTab("gemini")}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                activeTab === "gemini"
                  ? "bg-white text-slate-900 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
              Gemini Key (1–5)
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "external"}
              onClick={() => setActiveTab("external")}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                activeTab === "external"
                  ? "bg-white text-slate-900 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Code2 className="h-3.5 w-3.5" aria-hidden="true" />
              API Eksternal (Untuk Sistem Lain)
              {hasAccessKey && (
                <span className="h-2 w-2 rounded-full bg-emerald-500" />
              )}
            </button>
          </div>
        </div>

        {activeTab === "gemini" ? (
          <div className="space-y-5 p-6">
            {/* Status Rotasi Saat Ini */}
            <div
              className={`flex items-start gap-3 rounded-xl border p-3.5 text-xs ${
                isUsingLocalKeys || hasServerKey
                  ? "border-emerald-200 bg-emerald-50/70 text-emerald-900"
                  : "border-amber-200 bg-amber-50/80 text-amber-900"
              }`}
            >
              {isUsingLocalKeys || hasServerKey ? (
                <RefreshCw
                  className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600"
                  aria-hidden="true"
                />
              ) : (
                <ShieldCheck
                  className="mt-0.5 h-4 w-4 shrink-0 text-amber-600"
                  aria-hidden="true"
                />
              )}
              <div className="space-y-1">
                <p className="font-semibold">
                  {isUsingLocalKeys
                    ? `Status: ${apiKeys.length} API Key Aktif (Rotasi Bergantian)`
                    : hasServerKey
                      ? `Status: ${serverKeyCount} API Key Tersimpan di Server`
                      : "Status: API Key Belum Diatur"}
                </p>
                <p className="leading-relaxed opacity-90">
                  {isUsingLocalKeys
                    ? `Setiap membuat audio, sistem memutar Key #1 s/d #${apiKeys.length} (giliran berikutnya: Key #${(nextKeyIndex % apiKeys.length) + 1}). Key juga disinkronkan ke server agar API Eksternal bisa langsung memakainya.`
                    : hasServerKey
                      ? "Server sudah memiliki GEMINI_API_KEY aktif. Anda juga bisa mengisi hingga 5 key baru di bawah."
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
                  {showBulkPaste
                    ? "Tutup Tempel Sekaligus"
                    : "Tempel 5 Key Sekaligus"}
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
                            onChange={(e) =>
                              handleSlotChange(idx, e.target.value)
                            }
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
                <strong>akun atau project Google Cloud yang berbeda</strong>.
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
                {isUsingLocalKeys || hasServerKey ? (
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
        ) : (
          <div className="space-y-5 p-6">
            {/* Status API Eksternal */}
            <div
              className={`flex items-start gap-3 rounded-xl border p-3.5 text-xs ${
                hasAccessKey && (hasServerKey || isUsingLocalKeys)
                  ? "border-emerald-200 bg-emerald-50/70 text-emerald-900"
                  : "border-amber-200 bg-amber-50/80 text-amber-900"
              }`}
            >
              <ShieldCheck
                className={`mt-0.5 h-4 w-4 shrink-0 ${
                  hasAccessKey && (hasServerKey || isUsingLocalKeys)
                    ? "text-emerald-600"
                    : "text-amber-600"
                }`}
                aria-hidden="true"
              />
              <div className="space-y-1">
                <p className="font-semibold">
                  {hasAccessKey
                    ? `API Eksternal Aktif (${accessKeyMasked})`
                    : "API Eksternal Belum Aktif"}
                </p>
                <p className="leading-relaxed opacity-90">
                  {!hasAccessKey
                    ? "Buat TuturSuara API Key di bawah agar aplikasi lain milik Anda bisa terhubung dengan aman."
                    : hasServerKey || isUsingLocalKeys
                      ? `Siap dipakai! Sistem eksternal otomatis memakai ${serverKeyCount || apiKeys.length} Gemini API Key di server secara bergantian.`
                      : "TuturSuara API Key aktif, namun Anda belum mengisi Gemini API Key di tab 'Gemini Key (1–5)'."}
                </p>
              </div>
            </div>

            {/* Pengaturan TuturSuara Access API Key */}
            <div className="space-y-3 rounded-xl border border-slate-200 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-bold text-slate-900">
                    TuturSuara API Key (Untuk Autentikasi Sistem Lain)
                  </h3>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    Kunci ini wajib dikirim di header <code className="rounded bg-slate-100 px-1 py-0.5 font-mono">x-api-key</code> atau <code className="rounded bg-slate-100 px-1 py-0.5 font-mono">Authorization: Bearer ...</code>
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => handleAccessKeyAction("generate")}
                  disabled={isSavingAccessKey}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-slate-800 disabled:opacity-50"
                >
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  Buat Key Otomatis
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1">
                  <input
                    type={showAccessKey ? "text" : "password"}
                    value={accessKeyInput}
                    onChange={(e) => {
                      setAccessKeyInput(e.target.value);
                      if (accessFeedback) setAccessFeedback(null);
                    }}
                    placeholder={
                      accessKeyMasked
                        ? `Tersimpan di server (${accessKeyMasked}) atau ketik key baru...`
                        : "Klik 'Buat Key Otomatis' atau ketik API Key minimal 8 karakter"
                    }
                    className="w-full rounded-lg border border-slate-200 bg-slate-50/60 py-2 pl-3 pr-16 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/15"
                  />
                  <div className="absolute inset-y-0 right-0 flex items-center gap-0.5 pr-1.5">
                    {accessKeyInput && (
                      <button
                        type="button"
                        onClick={() => copyText(accessKeyInput, "key")}
                        aria-label="Salin API Key"
                        className="rounded p-1 text-slate-400 hover:text-slate-700"
                      >
                        {copiedKey ? (
                          <Check className="h-3.5 w-3.5 text-emerald-600" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setShowAccessKey((prev) => !prev)}
                      aria-label={showAccessKey ? "Sembunyikan" : "Tampilkan"}
                      className="rounded p-1 text-slate-400 hover:text-slate-700"
                    >
                      {showAccessKey ? (
                        <EyeOff className="h-3.5 w-3.5" />
                      ) : (
                        <Eye className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => handleAccessKeyAction("set")}
                  disabled={isSavingAccessKey || accessKeyInput.trim().length < 8}
                  className="rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-700 disabled:bg-blue-400"
                >
                  Simpan Key
                </button>

                {hasAccessKey && (
                  <button
                    type="button"
                    onClick={() => handleAccessKeyAction("clear")}
                    disabled={isSavingAccessKey}
                    className="rounded-lg border border-red-200 bg-white px-3 py-2 text-xs font-semibold text-red-600 hover:bg-red-50"
                  >
                    Nonaktifkan
                  </button>
                )}
              </div>

              {accessFeedback && (
                <div
                  role="alert"
                  className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-xs ${
                    accessFeedback.type === "success"
                      ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                      : "border-red-200 bg-red-50 text-red-800"
                  }`}
                >
                  {accessFeedback.type === "success" ? (
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                  ) : (
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                  )}
                  <span>{accessFeedback.message}</span>
                </div>
              )}
            </div>

            {/* Dokumentasi Endpoint & Contoh Kode */}
            <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                  Panduan Koneksi Endpoint REST API
                </h3>
                <div className="mt-2 space-y-1.5 text-xs text-slate-700">
                  <p>
                    <span className="inline-block w-12 rounded bg-blue-100 px-1.5 py-0.5 text-center font-mono text-[11px] font-bold text-blue-700">
                      POST
                    </span>{" "}
                    <code className="font-mono text-slate-900">
                      {originUrl}/api/v1/tts
                    </code>{" "}
                    <span className="text-slate-500">
                      — Generate suara &amp; langsung unduh file MP3 / WAV / JSON
                    </span>
                  </p>
                  <p>
                    <span className="inline-block w-12 rounded bg-emerald-100 px-1.5 py-0.5 text-center font-mono text-[11px] font-bold text-emerald-700">
                      GET
                    </span>{" "}
                    <code className="font-mono text-slate-900">
                      {originUrl}/api/v1/voices
                    </code>{" "}
                    <span className="text-slate-500">
                      — Lihat daftar semua suara &amp; gaya bicara
                    </span>
                  </p>
                </div>
              </div>

              <div className="rounded-lg border border-slate-200 bg-white p-3 text-[11px] text-slate-600">
                <p className="font-semibold text-slate-800">
                  Parameter JSON Body (<code className="font-mono">/api/v1/tts</code>):
                </p>
                <ul className="mt-1.5 space-y-1">
                  <li>
                    <code className="font-mono font-semibold text-slate-900">text</code>: Naskah teks Bahasa Indonesia (wajib, maks. 5000 karakter)
                  </li>
                  <li>
                    <code className="font-mono font-semibold text-slate-900">voice</code>: <code className="font-mono">Vindemiatrix</code>, <code className="font-mono">Sulafat</code>, <code className="font-mono">Achird</code>, <code className="font-mono">Algieba</code>, <code className="font-mono">Leda</code>, <code className="font-mono">Zephyr</code>, <code className="font-mono">Puck</code>, <code className="font-mono">Orus</code>, dll.
                  </li>
                  <li>
                    <code className="font-mono font-semibold text-slate-900">style</code>: <code className="font-mono">soft-life-story</code>, <code className="font-mono">kids-playful</code>, <code className="font-mono">cartoon-character</code>, <code className="font-mono">natural-casual</code>, <code className="font-mono">calm-deep</code>, atau instruksi bebas
                  </li>
                  <li>
                    <code className="font-mono font-semibold text-slate-900">format</code>: <code className="font-mono">&quot;mp3&quot;</code> (default, langsung dapat file MP3), <code className="font-mono">&quot;wav&quot;</code> (file WAV), atau <code className="font-mono">&quot;json&quot;</code> (base64 + metadata)
                  </li>
                </ul>
              </div>

              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="inline-flex rounded-lg bg-slate-200/70 p-0.5">
                    {(
                      [
                        { id: "curl", label: "cURL" },
                        { id: "js", label: "JavaScript" },
                        { id: "python", label: "Python" },
                      ] as const
                    ).map((lang) => (
                      <button
                        key={lang.id}
                        type="button"
                        onClick={() => setCodeLang(lang.id)}
                        className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                          codeLang === lang.id
                            ? "bg-white text-slate-900 shadow-xs"
                            : "text-slate-600 hover:text-slate-900"
                        }`}
                      >
                        {lang.label}
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={() => copyText(codeSnippets[codeLang], "code")}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    {copiedCode ? (
                      <>
                        <Check className="h-3 w-3 text-emerald-600" />
                        Tersalin
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" />
                        Salin Kode
                      </>
                    )}
                  </button>
                </div>

                <pre className="mt-2 overflow-x-auto rounded-lg bg-slate-900 p-3.5 font-mono text-[11px] leading-relaxed text-slate-100">
                  <code>{codeSnippets[codeLang]}</code>
                </pre>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

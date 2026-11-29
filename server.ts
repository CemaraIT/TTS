import "dotenv/config";
import express from "express";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { GoogleGenAI } from "@google/genai";
import { SPEAKING_STYLES, VOICE_OPTIONS } from "./src/data/ttsPresets.ts";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = path.resolve(__dirname, "data");
const SERVER_CONFIG_PATH = path.join(DATA_DIR, "server-config.json");
const ALLOWED_VOICES = new Set<string>(VOICE_OPTIONS.map((v) => v.id));
const VOICE_LOOKUP = new Map<string, string>(
  VOICE_OPTIONS.map((v) => [v.id.toLowerCase(), v.id])
);
const STYLE_LOOKUP = new Map<string, string>(
  SPEAKING_STYLES.map((s) => [s.id.toLowerCase(), s.promptStyle])
);
const MAX_TEXT_LENGTH = 5000;

interface ParsedWav {
  wavBuffer: Buffer;
  sampleRate: number;
  numChannels: number;
  bitsPerSample: number;
  pcmData: Buffer;
  durationSeconds: number;
}

function buildWavHeader(pcmByteLength: number, sampleRate = 24000, numChannels = 1, bitsPerSample = 16): Buffer {
  const header = Buffer.alloc(44);
  const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
  const blockAlign = (numChannels * bitsPerSample) / 8;

  header.write("RIFF", 0);
  header.writeUInt32LE(36 + pcmByteLength, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16); // PCM subchunk size
  header.writeUInt16LE(1, 20); // PCM format
  header.writeUInt16LE(numChannels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcmByteLength, 40);

  return header;
}

function parseOrWrapWav(rawBuffer: Buffer): ParsedWav {
  const isRiffWave =
    rawBuffer.length >= 44 &&
    rawBuffer.toString("ascii", 0, 4) === "RIFF" &&
    rawBuffer.toString("ascii", 8, 12) === "WAVE";

  if (!isRiffWave) {
    const sampleRate = 24000;
    const numChannels = 1;
    const bitsPerSample = 16;
    const wavHeader = buildWavHeader(rawBuffer.length, sampleRate, numChannels, bitsPerSample);
    const wavBuffer = Buffer.concat([wavHeader, rawBuffer]);
    const bytesPerSecond = (sampleRate * numChannels * bitsPerSample) / 8;
    return {
      wavBuffer,
      sampleRate,
      numChannels,
      bitsPerSample,
      pcmData: rawBuffer,
      durationSeconds: rawBuffer.length / bytesPerSecond,
    };
  }

  let sampleRate = 24000;
  let numChannels = 1;
  let bitsPerSample = 16;
  let dataOffset = 44;
  let dataSize = rawBuffer.length - 44;

  let offset = 12;
  while (offset + 8 <= rawBuffer.length) {
    const chunkId = rawBuffer.toString("ascii", offset, offset + 4);
    const chunkSize = rawBuffer.readUInt32LE(offset + 4);
    const chunkDataStart = offset + 8;

    if (chunkId === "fmt " && chunkDataStart + 16 <= rawBuffer.length) {
      numChannels = rawBuffer.readUInt16LE(chunkDataStart + 2);
      sampleRate = rawBuffer.readUInt32LE(chunkDataStart + 4);
      bitsPerSample = rawBuffer.readUInt16LE(chunkDataStart + 14);
    } else if (chunkId === "data") {
      dataOffset = chunkDataStart;
      dataSize = Math.min(chunkSize, rawBuffer.length - chunkDataStart);
      break;
    }

    offset = chunkDataStart + chunkSize + (chunkSize % 2);
  }

  const pcmData = rawBuffer.subarray(dataOffset, dataOffset + dataSize);
  const bytesPerSecond = Math.max(1, (sampleRate * numChannels * bitsPerSample) / 8);

  return {
    wavBuffer: rawBuffer,
    sampleRate,
    numChannels,
    bitsPerSample,
    pcmData,
    durationSeconds: pcmData.length / bytesPerSecond,
  };
}

async function encodePcmToMp3(pcmData: Buffer, sampleRate: number, numChannels: number): Promise<Buffer> {
  const { Mp3Encoder } = await import("@breezystack/lamejs");
  const usableByteLength = pcmData.length - (pcmData.length % 2);
  const alignedArrayBuffer = pcmData.buffer.slice(
    pcmData.byteOffset,
    pcmData.byteOffset + usableByteLength
  );
  const samples = new Int16Array(alignedArrayBuffer);
  const encoder = new Mp3Encoder(numChannels, sampleRate, 128);
  const mp3Chunks: Buffer[] = [];
  const blockSize = 1152;

  if (numChannels === 1) {
    for (let i = 0; i < samples.length; i += blockSize) {
      const chunk = samples.subarray(i, i + blockSize);
      const encoded = encoder.encodeBuffer(chunk);
      if (encoded.length > 0) {
        mp3Chunks.push(Buffer.from(encoded));
      }
    }
  } else {
    const frameCount = Math.floor(samples.length / 2);
    const left = new Int16Array(frameCount);
    const right = new Int16Array(frameCount);
    for (let i = 0; i < frameCount; i++) {
      left[i] = samples[i * 2];
      right[i] = samples[i * 2 + 1];
    }
    for (let i = 0; i < frameCount; i += blockSize) {
      const leftChunk = left.subarray(i, i + blockSize);
      const rightChunk = right.subarray(i, i + blockSize);
      const encoded = encoder.encodeBuffer(leftChunk, rightChunk);
      if (encoded.length > 0) {
        mp3Chunks.push(Buffer.from(encoded));
      }
    }
  }

  const finalChunk = encoder.flush();
  if (finalChunk.length > 0) {
    mp3Chunks.push(Buffer.from(finalChunk));
  }

  return Buffer.concat(mp3Chunks);
}

function extractWaveformPeaks(pcmData: Buffer, barCount = 48): number[] {
  const usableByteLength = pcmData.length - (pcmData.length % 2);
  if (usableByteLength < 4) {
    return Array.from({ length: barCount }, () => 0.2);
  }
  const alignedArrayBuffer = pcmData.buffer.slice(
    pcmData.byteOffset,
    pcmData.byteOffset + usableByteLength
  );
  const samples = new Int16Array(alignedArrayBuffer);
  const step = Math.max(1, Math.floor(samples.length / barCount));
  const rawPeaks: number[] = [];

  for (let bar = 0; bar < barCount; bar++) {
    const start = bar * step;
    const end = Math.min(samples.length, start + step);
    let maxAmp = 0;
    const stride = Math.max(1, Math.floor((end - start) / 40));
    for (let i = start; i < end; i += stride) {
      const amp = Math.abs(samples[i]) / 32768;
      if (amp > maxAmp) {
        maxAmp = amp;
      }
    }
    rawPeaks.push(maxAmp);
  }

  const peakMax = Math.max(0.05, ...rawPeaks);
  return rawPeaks.map((p) => Number(Math.max(0.14, Math.min(1, p / peakMax)).toFixed(2)));
}

const PLACEHOLDER_API_KEY = "MY_GEMINI_API_KEY";

function parseApiKeyList(value: unknown): string[] {
  const candidates: string[] = [];

  if (Array.isArray(value)) {
    for (const item of value) {
      if (typeof item === "string") {
        candidates.push(item);
      }
    }
  } else if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed.startsWith("[")) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) {
          for (const item of parsed) {
            if (typeof item === "string") {
              candidates.push(item);
            }
          }
        }
      } catch {
        // Fallback ke pemisahan koma/baris baru
      }
    }
    if (candidates.length === 0 && trimmed.length > 0) {
      for (const part of trimmed.split(/[\n,]+/)) {
        candidates.push(part);
      }
    }
  }

  const unique: string[] = [];
  const seen = new Set<string>();
  for (const raw of candidates) {
    const clean = raw.trim();
    if (!clean || clean === PLACEHOLDER_API_KEY || seen.has(clean)) {
      continue;
    }
    seen.add(clean);
    unique.push(clean);
  }
  return unique;
}

interface ServerConfig {
  geminiApiKeys: string[];
  accessApiKey: string;
}

function loadServerConfig(): ServerConfig {
  try {
    if (!fs.existsSync(SERVER_CONFIG_PATH)) {
      return { geminiApiKeys: [], accessApiKey: "" };
    }
    const raw = fs.readFileSync(SERVER_CONFIG_PATH, "utf8");
    const parsed = JSON.parse(raw) as Partial<ServerConfig>;
    return {
      geminiApiKeys: parseApiKeyList(parsed.geminiApiKeys),
      accessApiKey:
        typeof parsed.accessApiKey === "string"
          ? parsed.accessApiKey.trim()
          : "",
    };
  } catch {
    return { geminiApiKeys: [], accessApiKey: "" };
  }
}

function saveServerConfig(config: ServerConfig): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(SERVER_CONFIG_PATH, JSON.stringify(config, null, 2), "utf8");
}

function resolveAccessApiKey(): string {
  const fromEnv = (process.env.TUTURSUARA_API_KEY || "").trim();
  if (fromEnv) return fromEnv;
  return loadServerConfig().accessApiKey;
}

function maskSecretKey(key: string): string {
  if (!key) return "";
  if (key.length <= 10) return "••••" + key.slice(-3);
  return `${key.slice(0, 8)}••••${key.slice(-4)}`;
}

function isValidAccessKey(provided: string, expected: string): boolean {
  if (!provided || !expected) return false;
  const hashA = crypto.createHash("sha256").update(provided).digest();
  const hashB = crypto.createHash("sha256").update(expected).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function extractAccessKeyFromRequest(req: express.Request): string {
  const xApiKey = req.headers["x-api-key"];
  if (typeof xApiKey === "string" && xApiKey.trim()) {
    return xApiKey.trim();
  }
  const auth = req.headers.authorization;
  if (typeof auth === "string") {
    const match = auth.match(/^Bearer\s+(.+)$/i);
    if (match?.[1]) return match[1].trim();
  }
  return "";
}

function resolveApiKeyPool(rawKeys?: unknown, singleKey?: unknown): string[] {
  const fromList = parseApiKeyList(rawKeys);
  if (fromList.length > 0) {
    return fromList;
  }

  const fromSingle = parseApiKeyList(singleKey);
  if (fromSingle.length > 0) {
    return fromSingle;
  }

  const fromSaved = loadServerConfig().geminiApiKeys;
  if (fromSaved.length > 0) {
    return fromSaved;
  }

  return parseApiKeyList(process.env.GEMINI_API_KEY);
}

function createGeminiClientWithKey(apiKey: string): GoogleGenAI {
  return new GoogleGenAI({
    apiKey,
    apiVersion: "v1beta",
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

function classifyGeminiError(err: unknown): {
  status: number;
  message: string;
  isQuotaError: boolean;
  isInvalidKeyError: boolean;
} {
  const message = err instanceof Error ? err.message : String(err);
  const status =
    typeof (err as { status?: unknown })?.status === "number"
      ? (err as { status: number }).status
      : 500;
  const lower = message.toLowerCase();

  const isQuotaError =
    status === 429 ||
    message.includes("429") ||
    message.includes("RESOURCE_EXHAUSTED") ||
    lower.includes("quota");

  const isInvalidKeyError =
    status === 401 ||
    status === 403 ||
    message.includes("403") ||
    message.includes("PERMISSION_DENIED") ||
    message.includes("API_KEY_INVALID") ||
    lower.includes("api key not valid");

  return { status, message, isQuotaError, isInvalidKeyError };
}

class TtsHttpError extends Error {
  status: number;
  payload: Record<string, unknown>;

  constructor(status: number, payload: Record<string, unknown>) {
    super(String(payload.error ?? "TTS Error"));
    this.status = status;
    this.payload = payload;
  }
}

function resolveStylePrompt(styleInput?: unknown): string {
  if (typeof styleInput === "string" && styleInput.trim().length > 0) {
    const clean = styleInput.trim();
    const matchedPreset = STYLE_LOOKUP.get(clean.toLowerCase());
    return matchedPreset ?? clean;
  }
  return "Natural, warm, conversational Indonesian speaking style";
}

function resolveVoiceSelection(
  rawVoice: unknown,
  strictMode = false
): string {
  if (rawVoice === undefined || rawVoice === null || rawVoice === "") {
    return "Orus";
  }
  if (typeof rawVoice === "string") {
    const trimmed = rawVoice.trim();
    if (!trimmed) return "Orus";
    const matched = VOICE_LOOKUP.get(trimmed.toLowerCase());
    if (matched && ALLOWED_VOICES.has(matched)) {
      return matched;
    }
  }
  if (strictMode) {
    throw new TtsHttpError(400, {
      code: "INVALID_VOICE",
      error: `Pilihan suara '${String(rawVoice)}' tidak ditemukan. Gunakan GET /api/v1/voices untuk melihat daftar suara yang tersedia.`,
      availableVoices: Array.from(ALLOWED_VOICES),
    });
  }
  return "Orus";
}

async function synthesizeSpeech(params: {
  text: unknown;
  voiceName: unknown;
  stylePrompt: unknown;
  keyPool: string[];
  startKeyIndex: number;
  strictVoice?: boolean;
}) {
  const { text, voiceName, stylePrompt, keyPool, startKeyIndex, strictVoice } =
    params;

  if (keyPool.length === 0) {
    throw new TtsHttpError(401, {
      code: "MISSING_API_KEY",
      error:
        "Gemini API Key belum diatur. Silakan buka menu Pengaturan API untuk memasukkan 1–5 API key Gemini Anda.",
    });
  }

  if (typeof text !== "string" || text.trim().length === 0) {
    throw new TtsHttpError(400, { error: "Naskah teks tidak boleh kosong." });
  }

  const cleanText = text.trim();
  if (cleanText.length > MAX_TEXT_LENGTH) {
    throw new TtsHttpError(400, {
      error: `Naskah terlalu panjang. Maksimal ${MAX_TEXT_LENGTH} karakter.`,
    });
  }

  const selectedVoice = resolveVoiceSelection(voiceName, strictVoice);
  const cleanStyle = resolveStylePrompt(stylePrompt);
  const effectiveStyle = `Speak naturally in fluent Indonesian (Bahasa Indonesia) with authentic native pronunciation, natural breathing pauses, and human-like intonation. Delivery style: ${cleanStyle}`;

  const baseIndex = Math.abs(startKeyIndex) % keyPool.length;
  let response: Awaited<ReturnType<GoogleGenAI["models"]["generateContent"]>> | null =
    null;
  let usedKeyPosition = 0;
  let quotaFailures = 0;
  let invalidKeyFailures = 0;
  let lastError: unknown = null;

  for (let attempt = 0; attempt < keyPool.length; attempt++) {
    const keyIndex = (baseIndex + attempt) % keyPool.length;
    const candidateKey = keyPool[keyIndex];

    try {
      const ai = createGeminiClientWithKey(candidateKey);
      response = await ai.models.generateContent({
        model: "gemini-3.8-flash-tts",
        contents: [
          {
            role: "user",
            parts: [
              {
                text: cleanText,
                speechMetadata: {
                  style: effectiveStyle,
                },
              },
            ],
          },
        ],
        config: {
          responseModalities: ["AUDIO"],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: {
                voiceName: selectedVoice,
              },
            },
          },
        },
      });
      usedKeyPosition = keyIndex;
      break;
    } catch (err: unknown) {
      lastError = err;
      const info = classifyGeminiError(err);
      console.warn(
        `[TTS Key #${keyIndex + 1}/${keyPool.length} Error]:`,
        info.status,
        info.message
      );

      if (info.isQuotaError) {
        quotaFailures++;
        continue;
      }
      if (info.isInvalidKeyError) {
        invalidKeyFailures++;
        continue;
      }
      throw err;
    }
  }

  if (!response) {
    if (quotaFailures > 0 && invalidKeyFailures === 0) {
      throw new TtsHttpError(429, {
        error:
          keyPool.length > 1
            ? `Semua ${keyPool.length} API Key sedang mencapai batas kuota (429). Tunggu beberapa saat lalu coba lagi, atau tambahkan key dari akun/project lain di Pengaturan.`
            : "Kuota permintaan pada API Key Anda sementara penuh (429). Tambahkan beberapa API Key lain di Pengaturan agar sistem bisa bergantian otomatis.",
      });
    }
    if (invalidKeyFailures === keyPool.length) {
      throw new TtsHttpError(403, {
        code: "INVALID_API_KEY",
        error:
          keyPool.length > 1
            ? `Semua ${keyPool.length} API Key tidak valid atau aksesnya ditolak. Periksa kembali daftar API Key Anda di Pengaturan.`
            : "Akses Gemini API ditolak atau API key tidak valid. Periksa kembali API key Anda melalui menu Pengaturan.",
      });
    }
    if (quotaFailures + invalidKeyFailures === keyPool.length) {
      throw new TtsHttpError(429, {
        code: "INVALID_API_KEY",
        error: `Seluruh ${keyPool.length} API Key gagal digunakan (${quotaFailures} kena batas kuota, ${invalidKeyFailures} tidak valid). Periksa Pengaturan API.`,
      });
    }
    throw lastError ?? new Error("Gagal menghasilkan suara dari seluruh API key.");
  }

  const audioPart = response.candidates?.[0]?.content?.parts?.find(
    (part) => part.inlineData?.data
  );
  const base64Audio = audioPart?.inlineData?.data;

  if (!base64Audio) {
    throw new TtsHttpError(502, {
      error:
        "Model tidak mengembalikan data audio. Silakan coba lagi dengan naskah lain.",
    });
  }

  const rawBuffer = Buffer.from(base64Audio, "base64");
  const parsed = parseOrWrapWav(rawBuffer);
  const mp3Buffer = await encodePcmToMp3(
    parsed.pcmData,
    parsed.sampleRate,
    parsed.numChannels
  );
  const waveform = extractWaveformPeaks(parsed.pcmData, 48);

  return {
    voiceName: selectedVoice,
    sampleRate: parsed.sampleRate,
    channels: parsed.numChannels,
    durationSeconds: Number(parsed.durationSeconds.toFixed(2)),
    wavBuffer: parsed.wavBuffer,
    mp3Buffer,
    waveform,
    keyIndexUsed: usedKeyPosition + 1,
    totalKeys: keyPool.length,
    nextKeyIndex: (usedKeyPosition + 1) % keyPool.length,
  };
}

function sendTtsErrorResponse(res: express.Response, err: unknown): void {
  if (err instanceof TtsHttpError) {
    res.status(err.status).json(err.payload);
    return;
  }

  const info = classifyGeminiError(err);
  console.error("[TTS API Error]:", info.status, info.message, err);

  if (info.isInvalidKeyError) {
    res.status(403).json({
      code: "INVALID_API_KEY",
      error:
        "Akses Gemini API ditolak atau API key tidak valid. Periksa kembali API key Anda melalui menu Pengaturan.",
      detail: info.message,
    });
    return;
  }

  if (info.isQuotaError) {
    res.status(429).json({
      error: "Kuota permintaan sementara penuh. Tunggu beberapa saat lalu coba lagi.",
      detail: info.message,
    });
    return;
  }

  if (
    info.status === 400 ||
    info.status === 404 ||
    info.message.includes("INVALID_ARGUMENT") ||
    info.message.includes("NOT_FOUND")
  ) {
    res.status(info.status).json({
      error: `Permintaan TTS ditolak oleh model (${info.status}): ${info.message}`,
    });
    return;
  }

  res.status(500).json({
    error: `Gagal membuat suara dari naskah: ${info.message}`,
  });
}

const ADMIN_SESSION_COOKIE = "tutursuara_session";
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function getAdminPassword(): string {
  return (process.env.ADMIN_PASSWORD || "").trim();
}

function deriveSessionSecret(adminPassword: string): string {
  return crypto
    .createHmac("sha256", adminPassword)
    .update("tutursuara-session-secret-v1")
    .digest("hex");
}

function createSessionToken(adminPassword: string): string {
  const exp = Date.now() + SESSION_TTL_MS;
  const payload = Buffer.from(JSON.stringify({ exp }), "utf8").toString(
    "base64url"
  );
  const sig = crypto
    .createHmac("sha256", deriveSessionSecret(adminPassword))
    .update(payload)
    .digest("base64url");
  return `${payload}.${sig}`;
}

function verifySessionToken(token: string, adminPassword: string): boolean {
  if (!token || !adminPassword) return false;
  const parts = token.split(".");
  if (parts.length !== 2) return false;
  const [payload, sig] = parts;
  const expectedSig = crypto
    .createHmac("sha256", deriveSessionSecret(adminPassword))
    .update(payload)
    .digest("base64url");

  if (!isValidAccessKey(sig, expectedSig)) return false;

  try {
    const parsed = JSON.parse(
      Buffer.from(payload, "base64url").toString("utf8")
    ) as { exp?: number };
    return typeof parsed.exp === "number" && parsed.exp > Date.now();
  } catch {
    return false;
  }
}

function parseCookies(req: express.Request): Record<string, string> {
  const header = req.headers.cookie;
  const cookies: Record<string, string> = {};
  if (!header) return cookies;
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const name = part.slice(0, idx).trim();
    const val = decodeURIComponent(part.slice(idx + 1).trim());
    cookies[name] = val;
  }
  return cookies;
}

function isAdminAuthenticated(req: express.Request): boolean {
  const adminPassword = getAdminPassword();
  if (!adminPassword) return true;
  const cookies = parseCookies(req);
  const token = cookies[ADMIN_SESSION_COOKIE];
  if (token && verifySessionToken(token, adminPassword)) {
    return true;
  }
  const headerPass = req.headers["x-admin-password"];
  if (
    typeof headerPass === "string" &&
    isValidAccessKey(headerPass.trim(), adminPassword)
  ) {
    return true;
  }
  return false;
}

const LOGIN_MAX_ATTEMPTS = 5;
const LOGIN_LOCKOUT_MS = 15 * 60 * 1000;

interface LoginAttemptRecord {
  count: number;
  lockedUntil: number;
  lastAttempt: number;
}

function getClientIp(req: express.Request): string {
  return (req.ip || req.socket.remoteAddress || "unknown").trim();
}

async function startServer() {
  const app = express();
  app.set("trust proxy", 1);
  app.use(express.json({ limit: "1mb" }));
  let serverRoundRobinCounter = 0;
  const loginAttempts = new Map<string, LoginAttemptRecord>();

  const requireAdminIfConfigured: express.RequestHandler = (req, res, next) => {
    if (!isAdminAuthenticated(req)) {
      res.status(401).json({
        code: "ADMIN_AUTH_REQUIRED",
        error: "Sesi panel telah berakhir atau belum login. Silakan masuk dengan Admin Password.",
      });
      return;
    }
    next();
  };

  app.get("/api/health", (_req, res) => {
    res.json({
      status: "ok",
      uptimeSeconds: Math.round(process.uptime()),
    });
  });

  app.post("/api/auth/login", (req, res) => {
    const adminPassword = getAdminPassword();
    if (!adminPassword) {
      res.json({ authenticated: true, authRequired: false });
      return;
    }

    const now = Date.now();
    const clientIp = getClientIp(req);

    // Bersihkan catatan kadaluarsa jika map mulai besar
    if (loginAttempts.size > 500) {
      for (const [ip, rec] of loginAttempts.entries()) {
        if (now - rec.lastAttempt > LOGIN_LOCKOUT_MS && rec.lockedUntil < now) {
          loginAttempts.delete(ip);
        }
      }
    }

    const existing = loginAttempts.get(clientIp);
    if (existing && existing.lockedUntil > now) {
      const remainingSeconds = Math.ceil((existing.lockedUntil - now) / 1000);
      const remainingMinutes = Math.max(1, Math.ceil(remainingSeconds / 60));
      res.setHeader("Retry-After", String(remainingSeconds));
      res.status(429).json({
        code: "LOGIN_RATE_LIMITED",
        retryAfterSeconds: remainingSeconds,
        error: `Terlalu banyak percobaan login yang gagal. Silakan coba lagi dalam ${remainingMinutes} menit.`,
      });
      return;
    }

    const provided =
      typeof req.body?.password === "string" ? req.body.password.trim() : "";
    if (!isValidAccessKey(provided, adminPassword)) {
      const resetWindow =
        !existing ||
        existing.lockedUntil > 0 ||
        now - existing.lastAttempt > LOGIN_LOCKOUT_MS;
      const nextCount = resetWindow ? 1 : existing.count + 1;
      const lockedUntil =
        nextCount >= LOGIN_MAX_ATTEMPTS ? now + LOGIN_LOCKOUT_MS : 0;

      loginAttempts.set(clientIp, {
        count: nextCount,
        lockedUntil,
        lastAttempt: now,
      });

      if (lockedUntil > 0) {
        const retryAfterSeconds = Math.ceil(LOGIN_LOCKOUT_MS / 1000);
        res.setHeader("Retry-After", String(retryAfterSeconds));
        res.status(429).json({
          code: "LOGIN_RATE_LIMITED",
          retryAfterSeconds,
          error: `Terlalu banyak percobaan salah (${LOGIN_MAX_ATTEMPTS}x). Login dikunci sementara selama 15 menit.`,
        });
        return;
      }

      const remainingAttempts = LOGIN_MAX_ATTEMPTS - nextCount;
      res.status(401).json({
        remainingAttempts,
        error: `Password admin salah. Sisa percobaan: ${remainingAttempts} kali.`,
      });
      return;
    }

    loginAttempts.delete(clientIp);
    const token = createSessionToken(adminPassword);
    const isHttps =
      req.secure || req.headers["x-forwarded-proto"] === "https";
    res.cookie(ADMIN_SESSION_COOKIE, token, {
      httpOnly: true,
      sameSite: "lax",
      secure: isHttps,
      maxAge: SESSION_TTL_MS,
      path: "/",
    });
    res.json({ authenticated: true, authRequired: true });
  });

  app.post("/api/auth/logout", (_req, res) => {
    res.clearCookie(ADMIN_SESSION_COOKIE, { path: "/" });
    res.json({ ok: true });
  });

  const requireExternalApiKey: express.RequestHandler = (req, res, next) => {
    const expectedKey = resolveAccessApiKey();
    if (!expectedKey) {
      res.status(403).json({
        code: "EXTERNAL_API_NOT_CONFIGURED",
        error:
          "API Eksternal belum diaktifkan. Buat TuturSuara API Key terlebih dahulu di menu Pengaturan API > API Eksternal.",
      });
      return;
    }

    const providedKey = extractAccessKeyFromRequest(req);
    if (!providedKey || !isValidAccessKey(providedKey, expectedKey)) {
      res.status(401).json({
        code: "UNAUTHORIZED",
        error:
          "API Key tidak valid atau tidak ditemukan. Sertakan header 'x-api-key' atau 'Authorization: Bearer <API_KEY>'.",
      });
      return;
    }
    next();
  };

  app.get("/api/config/status", (req, res) => {
    const authRequired = Boolean(getAdminPassword());
    const authenticated = isAdminAuthenticated(req);
    if (authRequired && !authenticated) {
      res.json({
        authRequired: true,
        authenticated: false,
        hasServerKey: false,
        serverKeyCount: 0,
        hasAccessKey: false,
        accessKeyMasked: "",
        isEnvAccessKey: false,
      });
      return;
    }

    const serverKeys = resolveApiKeyPool();
    const accessKey = resolveAccessApiKey();
    res.json({
      authRequired,
      authenticated,
      hasServerKey: serverKeys.length > 0,
      serverKeyCount: serverKeys.length,
      hasAccessKey: Boolean(accessKey),
      accessKeyMasked: accessKey ? maskSecretKey(accessKey) : "",
      isEnvAccessKey: Boolean((process.env.TUTURSUARA_API_KEY || "").trim()),
    });
  });

  app.post("/api/config/server-keys", requireAdminIfConfigured, (req, res) => {
    const keys = parseApiKeyList(req.body?.apiKeys).slice(0, 5);
    const current = loadServerConfig();
    saveServerConfig({
      ...current,
      geminiApiKeys: keys,
    });
    res.json({
      saved: true,
      serverKeyCount: resolveApiKeyPool().length,
    });
  });

  app.post("/api/config/access-key", requireAdminIfConfigured, (req, res) => {
    const { action, apiKey } = req.body ?? {};
    const current = loadServerConfig();

    if (action === "clear") {
      saveServerConfig({
        ...current,
        accessApiKey: "",
      });
      res.json({
        hasAccessKey: Boolean((process.env.TUTURSUARA_API_KEY || "").trim()),
        accessKey: "",
        accessKeyMasked: resolveAccessApiKey()
          ? maskSecretKey(resolveAccessApiKey())
          : "",
      });
      return;
    }

    let nextKey = "";
    if (action === "generate") {
      nextKey = `ts_live_${crypto.randomBytes(16).toString("hex")}`;
    } else if (typeof apiKey === "string" && apiKey.trim().length >= 8) {
      nextKey = apiKey.trim();
    } else {
      res.status(400).json({
        error: "API Key minimal 8 karakter atau gunakan tombol Buat Key Baru.",
      });
      return;
    }

    saveServerConfig({
      ...current,
      accessApiKey: nextKey,
    });

    res.json({
      hasAccessKey: true,
      accessKey: nextKey,
      accessKeyMasked: maskSecretKey(nextKey),
    });
  });

  app.post("/api/config/verify", requireAdminIfConfigured, async (req, res) => {
    const rawKeys = req.body?.apiKeys ?? req.headers["x-gemini-api-keys"];
    const singleKey = req.headers["x-gemini-api-key"] ?? req.body?.apiKey;

    if (Array.isArray(rawKeys)) {
      const results = await Promise.all(
        rawKeys.map(async (raw, index) => {
          const clean = typeof raw === "string" ? raw.trim() : "";
          if (!clean || clean === PLACEHOLDER_API_KEY) {
            return { index, valid: false, empty: true, error: "Kosong" };
          }
          try {
            const ai = createGeminiClientWithKey(clean);
            await ai.models.list({ config: { pageSize: 1 } });
            return { index, valid: true, empty: false };
          } catch (err: unknown) {
            const info = classifyGeminiError(err);
            return {
              index,
              valid: false,
              empty: false,
              error: info.isQuotaError
                ? "Kuota key sedang penuh (429), namun key terdeteksi."
                : "API Key tidak valid atau ditolak.",
              isQuotaError: info.isQuotaError,
            };
          }
        })
      );

      const validCount = results.filter((r) => r.valid).length;
      const nonEmptyCount = results.filter((r) => !r.empty).length;
      res.json({
        valid: validCount > 0,
        validCount,
        totalCount: nonEmptyCount,
        results,
      });
      return;
    }

    try {
      const keys = resolveApiKeyPool(undefined, singleKey);
      if (keys.length === 0) {
        res.status(400).json({
          valid: false,
          error: "API Key tidak boleh kosong.",
        });
        return;
      }
      const ai = createGeminiClientWithKey(keys[0]);
      await ai.models.list({ config: { pageSize: 1 } });
      res.json({ valid: true, message: "API Key valid dan terhubung ke Gemini API." });
    } catch (err: unknown) {
      const info = classifyGeminiError(err);
      res.status(400).json({
        valid: false,
        error: "API Key tidak valid atau ditolak oleh Gemini API.",
        detail: info.message,
      });
    }
  });

  app.post("/api/tts", requireAdminIfConfigured, async (req, res) => {
    try {
      const { text, voiceName, stylePrompt, apiKey, apiKeys, startKeyIndex } =
        req.body ?? {};
      const headerApiKeys = req.headers["x-gemini-api-keys"];
      const headerApiKey = req.headers["x-gemini-api-key"];
      const headerKeyIndex = req.headers["x-gemini-key-index"];

      const keyPool = resolveApiKeyPool(
        headerApiKeys ?? apiKeys,
        typeof headerApiKey === "string" && headerApiKey.trim().length > 0
          ? headerApiKey
          : apiKey
      );

      const requestedStart = Number(headerKeyIndex ?? startKeyIndex);
      const startIndex =
        Number.isInteger(requestedStart) && requestedStart >= 0
          ? requestedStart
          : serverRoundRobinCounter++;

      const result = await synthesizeSpeech({
        text,
        voiceName,
        stylePrompt,
        keyPool,
        startKeyIndex: startIndex,
      });

      res.json({
        voiceName: result.voiceName,
        sampleRate: result.sampleRate,
        channels: result.channels,
        durationSeconds: result.durationSeconds,
        wavBytes: result.wavBuffer.length,
        mp3Bytes: result.mp3Buffer.length,
        wavBase64: result.wavBuffer.toString("base64"),
        mp3Base64: result.mp3Buffer.toString("base64"),
        waveform: result.waveform,
        keyIndexUsed: result.keyIndexUsed,
        totalKeys: result.totalKeys,
        nextKeyIndex: result.nextKeyIndex,
      });
    } catch (err: unknown) {
      sendTtsErrorResponse(res, err);
    }
  });

  // ==========================================
  // External Integration REST API (v1)
  // ==========================================
  app.get("/api/v1/voices", requireExternalApiKey, (_req, res) => {
    res.json({
      voices: VOICE_OPTIONS.map((v) => ({
        id: v.id,
        name: v.name,
        gender: v.gender,
        category: v.category,
        character: v.character,
        description: v.description,
      })),
      styles: SPEAKING_STYLES.map((s) => ({
        id: s.id,
        label: s.label,
        description: s.shortDesc,
      })),
    });
  });

  app.post("/api/v1/tts", requireExternalApiKey, async (req, res) => {
    try {
      const {
        text,
        voice,
        voiceName,
        style,
        styleId,
        stylePrompt,
        format,
        geminiApiKey,
        geminiApiKeys,
      } = req.body ?? {};

      const requestedFormat =
        typeof format === "string" ? format.trim().toLowerCase() : "mp3";
      if (!["mp3", "wav", "json"].includes(requestedFormat)) {
        res.status(400).json({
          code: "INVALID_FORMAT",
          error: "Parameter 'format' harus berupa 'mp3', 'wav', atau 'json'.",
        });
        return;
      }

      const keyPool = resolveApiKeyPool(geminiApiKeys, geminiApiKey);
      const result = await synthesizeSpeech({
        text,
        voiceName: voice ?? voiceName,
        stylePrompt: stylePrompt ?? style ?? styleId,
        keyPool,
        startKeyIndex: serverRoundRobinCounter++,
        strictVoice: true,
      });

      const safeVoice = result.voiceName.toLowerCase();
      const stamp = Date.now();

      if (requestedFormat === "json") {
        res.json({
          voiceName: result.voiceName,
          sampleRate: result.sampleRate,
          channels: result.channels,
          durationSeconds: result.durationSeconds,
          wavBytes: result.wavBuffer.length,
          mp3Bytes: result.mp3Buffer.length,
          wavBase64: result.wavBuffer.toString("base64"),
          mp3Base64: result.mp3Buffer.toString("base64"),
          keyIndexUsed: result.keyIndexUsed,
          totalKeys: result.totalKeys,
        });
        return;
      }

      const isWav = requestedFormat === "wav";
      const fileBuffer = isWav ? result.wavBuffer : result.mp3Buffer;
      const mimeType = isWav ? "audio/wav" : "audio/mpeg";
      const ext = isWav ? "wav" : "mp3";

      res.setHeader("Content-Type", mimeType);
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="tutursuara-${safeVoice}-${stamp}.${ext}"`
      );
      res.setHeader("Content-Length", String(fileBuffer.length));
      res.setHeader("X-Voice-Used", result.voiceName);
      res.setHeader("X-Audio-Duration", String(result.durationSeconds));
      res.setHeader(
        "X-Key-Used",
        `${result.keyIndexUsed}/${result.totalKeys}`
      );
      res.send(fileBuffer);
    } catch (err: unknown) {
      sendTtsErrorResponse(res, err);
    }
  });

  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, "dist");
    app.use(express.static(distPath));
    app.get("/{*path}", (_req, res) => {
      const indexFile = path.join(distPath, "index.html");
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send("Build files not found.");
      }
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`TuturSuara server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});

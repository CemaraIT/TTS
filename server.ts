import "dotenv/config";
import express from "express";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { GoogleGenAI } from "@google/genai";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const ALLOWED_VOICES = new Set([
  "Puck",
  "Charon",
  "Fenrir",
  "Orus",
  "Achird",
  "Algieba",
  "Enceladus",
  "Vindemiatrix",
  "Sulafat",
  "Achernar",
  "Aoede",
  "Leda",
  "Zephyr",
  "Laomedeia",
]);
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

function resolveApiKeyPool(rawKeys?: unknown, singleKey?: unknown): string[] {
  const fromList = parseApiKeyList(rawKeys);
  if (fromList.length > 0) {
    return fromList;
  }

  const fromSingle = parseApiKeyList(singleKey);
  if (fromSingle.length > 0) {
    return fromSingle;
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

async function startServer() {
  const app = express();
  app.use(express.json({ limit: "1mb" }));
  let serverRoundRobinCounter = 0;

  app.get("/api/config/status", (_req, res) => {
    const serverKeys = resolveApiKeyPool();
    res.json({
      hasServerKey: serverKeys.length > 0,
      serverKeyCount: serverKeys.length,
    });
  });

  app.post("/api/config/verify", async (req, res) => {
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

  app.post("/api/tts", async (req, res) => {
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

      if (keyPool.length === 0) {
        res.status(401).json({
          code: "MISSING_API_KEY",
          error:
            "Gemini API Key belum diatur. Silakan buka menu Pengaturan API di kanan atas untuk memasukkan 1–5 API key Anda.",
        });
        return;
      }

      if (typeof text !== "string" || text.trim().length === 0) {
        res.status(400).json({ error: "Naskah teks tidak boleh kosong." });
        return;
      }

      const cleanText = text.trim();
      if (cleanText.length > MAX_TEXT_LENGTH) {
        res.status(400).json({
          error: `Naskah terlalu panjang. Maksimal ${MAX_TEXT_LENGTH} karakter.`,
        });
        return;
      }

      const selectedVoice =
        typeof voiceName === "string" && ALLOWED_VOICES.has(voiceName)
          ? voiceName
          : "Orus";

      const cleanStyle =
        typeof stylePrompt === "string" && stylePrompt.trim().length > 0
          ? stylePrompt.trim()
          : "Natural, warm, conversational Indonesian speaking style";

      const effectiveStyle = `Speak naturally in fluent Indonesian (Bahasa Indonesia) with authentic native pronunciation, natural breathing pauses, and human-like intonation. Delivery style: ${cleanStyle}`;

      const requestedStart = Number(headerKeyIndex ?? startKeyIndex);
      const baseIndex =
        Number.isInteger(requestedStart) && requestedStart >= 0
          ? requestedStart % keyPool.length
          : serverRoundRobinCounter % keyPool.length;
      serverRoundRobinCounter = (baseIndex + 1) % Math.max(1, keyPool.length);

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
          // Non-key error (e.g., invalid payload/text) - tidak perlu retry ke key lain
          throw err;
        }
      }

      if (!response) {
        if (quotaFailures > 0 && invalidKeyFailures === 0) {
          res.status(429).json({
            error:
              keyPool.length > 1
                ? `Semua ${keyPool.length} API Key sedang mencapai batas kuota (429). Tunggu beberapa saat lalu coba lagi, atau tambahkan key dari akun/project lain di Pengaturan.`
                : "Kuota permintaan pada API Key Anda sementara penuh (429). Tambahkan beberapa API Key lain di Pengaturan agar sistem bisa bergantian otomatis.",
          });
          return;
        }
        if (invalidKeyFailures === keyPool.length) {
          res.status(403).json({
            code: "INVALID_API_KEY",
            error:
              keyPool.length > 1
                ? `Semua ${keyPool.length} API Key tidak valid atau aksesnya ditolak. Periksa kembali daftar API Key Anda di Pengaturan.`
                : "Akses Gemini API ditolak atau API key tidak valid. Periksa kembali API key Anda melalui menu Pengaturan.",
          });
          return;
        }
        if (quotaFailures + invalidKeyFailures === keyPool.length) {
          res.status(429).json({
            code: "INVALID_API_KEY",
            error: `Seluruh ${keyPool.length} API Key gagal digunakan (${quotaFailures} kena batas kuota, ${invalidKeyFailures} tidak valid). Periksa Pengaturan API.`,
          });
          return;
        }
        throw lastError ?? new Error("Gagal menghasilkan suara dari seluruh API key.");
      }

      const audioPart = response.candidates?.[0]?.content?.parts?.find(
        (part) => part.inlineData?.data
      );
      const base64Audio = audioPart?.inlineData?.data;

      if (!base64Audio) {
        res.status(502).json({
          error: "Model tidak mengembalikan data audio. Silakan coba lagi dengan naskah lain.",
        });
        return;
      }

      const rawBuffer = Buffer.from(base64Audio, "base64");
      const parsed = parseOrWrapWav(rawBuffer);
      const mp3Buffer = await encodePcmToMp3(
        parsed.pcmData,
        parsed.sampleRate,
        parsed.numChannels
      );
      const waveform = extractWaveformPeaks(parsed.pcmData, 48);

      res.json({
        voiceName: selectedVoice,
        sampleRate: parsed.sampleRate,
        channels: parsed.numChannels,
        durationSeconds: Number(parsed.durationSeconds.toFixed(2)),
        wavBytes: parsed.wavBuffer.length,
        mp3Bytes: mp3Buffer.length,
        wavBase64: parsed.wavBuffer.toString("base64"),
        mp3Base64: mp3Buffer.toString("base64"),
        waveform,
        keyIndexUsed: usedKeyPosition + 1,
        totalKeys: keyPool.length,
        nextKeyIndex: (usedKeyPosition + 1) % keyPool.length,
      });
    } catch (err: unknown) {
      const info = classifyGeminiError(err);
      console.error("[TTS API Error]:", info.status, info.message, err);

      if (info.isInvalidKeyError) {
        res.status(403).json({
          code: "INVALID_API_KEY",
          error: "Akses Gemini API ditolak atau API key tidak valid. Periksa kembali API key Anda melalui menu Pengaturan.",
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

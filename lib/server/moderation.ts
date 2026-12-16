import "server-only";
import sharp from "sharp";
import { SHARP_OPTS } from "./blur";
import type { ClaudeReview } from "./claudeReview";

// MODERATION_PROVIDER=local (sidecar ONNX ARM64 na VPS) ou none.
const provider = process.env.MODERATION_PROVIDER ?? "none";
const LOCAL_URL = process.env.LOCAL_MODERATION_URL ?? "http://127.0.0.1:3001/detect";
const LOCAL_TIMEOUT_MS = Number(process.env.LOCAL_MODERATION_TIMEOUT_MS ?? 30_000);
const LOCAL_MAX_QUEUE = Number(process.env.LOCAL_MODERATION_MAX_QUEUE ?? 16);
const LOCAL_TOKEN = process.env.LOCAL_MODERATION_TOKEN ?? "";

const PLATE = /^[A-Z]{3}\d[A-Z0-9]\d{2}$/;
const TO_LETTER: Record<string, string> = { "0": "O", "1": "I", "5": "S", "8": "B", "2": "Z", "6": "G" };
const TO_DIGIT: Record<string, string> = { O: "0", Q: "0", D: "0", I: "1", L: "1", S: "5", B: "8", Z: "2", G: "6" };

export function looksLikePlate(text: string) {
  const t = text.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (t.length !== 7 || (t.match(/\d/g) ?? []).length < 2) return false;
  const fixed = [...t]
    .map((c, i) => (i < 3 ? (TO_LETTER[c] ?? c) : i === 4 ? c : (TO_DIGIT[c] ?? c)))
    .join("");
  return PLATE.test(fixed);
}

export function looksLikePlateOnVehicle(text: string) {
  const t = text.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return t.length >= 5 && t.length <= 8 && /[A-Z]/.test(t) && /\d/.test(t) && !/^BRASIL/.test(t);
}

export type Box = { left: number; top: number; width: number; height: number; kind: "face" | "plate" };
export type ModerationResult = {
  approved: boolean;
  provider: string;
  labels: { name: string; parent?: string; confidence: number }[];
  faces: number;
  plates: number;
  ms?: number;
  claude?: ClaudeReview;
};

export class LocalQueueFullError extends Error {
  constructor() {
    super("Fila local de moderação lotada");
    this.name = "LocalQueueFullError";
  }
}

// Semáforo + fila limitada no Node para evitar estouro de timeout em rajadas
let activeLocal = 0;
const waitQueue: (() => void)[] = [];

export function isLocalQueueFull() {
  return provider === "local" && activeLocal + waitQueue.length >= LOCAL_MAX_QUEUE;
}

async function withLocalSlot<T>(fn: () => Promise<T>): Promise<T> {
  if (activeLocal + waitQueue.length >= LOCAL_MAX_QUEUE) {
    throw new LocalQueueFullError();
  }
  if (activeLocal > 0) {
    await new Promise<void>((resolve) => waitQueue.push(resolve));
  }
  activeLocal++;
  try {
    return await fn();
  } finally {
    activeLocal--;
    const next = waitQueue.shift();
    if (next) next();
  }
}

type LocalDetectResponse = {
  approved: boolean;
  labels?: { name: string; parent?: string; confidence: number }[];
  boxes?: Box[];
  faces?: number;
  plates?: number;
  ms?: number;
};

async function callSidecar(jpeg: Buffer): Promise<LocalDetectResponse> {
  const headers: Record<string, string> = { "content-type": "image/jpeg" };
  if (LOCAL_TOKEN) headers["x-blur-token"] = LOCAL_TOKEN;
  const res = await fetch(LOCAL_URL, {
    method: "POST",
    headers,
    body: new Uint8Array(jpeg),
    signal: AbortSignal.timeout(LOCAL_TIMEOUT_MS),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`local moderation HTTP ${res.status}`);
  return (await res.json()) as LocalDetectResponse;
}

async function inspectLocal(bytes: Uint8Array): Promise<{ result: ModerationResult; boxes: Box[] }> {
  return withLocalSlot(async () => {
    const t0 = Date.now();
    // Redimensiona para no máximo 1280 px (suficiente para YuNet/YOLOv9-640/NudeNet) com SHARP_OPTS
    const jpeg = await sharp(bytes, SHARP_OPTS)
      .rotate()
      .resize(1280, 1280, { fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 82 })
      .toBuffer();

    let data: LocalDetectResponse;
    try {
      data = await callSidecar(jpeg);
    } catch {
      // 1 retry rápido em falha transitória (ex.: restart momentâneo do sidecar)
      await new Promise((r) => setTimeout(r, 300));
      data = await callSidecar(jpeg);
    }

    const boxes = (data.boxes ?? []).filter(
      (b) => b && (b.kind === "face" || b.kind === "plate") && b.width > 0 && b.height > 0,
    );
    const faces = data.faces ?? boxes.filter((b) => b.kind === "face").length;
    const plates = data.plates ?? boxes.filter((b) => b.kind === "plate").length;
    return {
      result: {
        approved: Boolean(data.approved),
        provider: "local",
        labels: data.labels ?? [],
        faces,
        plates,
        ms: data.ms ?? Date.now() - t0,
      },
      boxes,
    };
  });
}

export async function inspect(bytes: Uint8Array): Promise<{ result: ModerationResult; boxes: Box[] }> {
  if (provider === "local") return inspectLocal(bytes);
  return { result: { approved: true, provider, labels: [], faces: 0, plates: 0 }, boxes: [] };
}

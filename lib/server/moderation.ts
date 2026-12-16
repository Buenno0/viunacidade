import "server-only";
import sharp from "sharp";
import type { ClaudeReview } from "./claudeReview";

// MODERATION_PROVIDER=local (sidecar ONNX ARM64 na VPS) ou none.
const provider = process.env.MODERATION_PROVIDER ?? "none";
const LOCAL_URL = process.env.LOCAL_MODERATION_URL ?? "http://127.0.0.1:3001/detect";
const LOCAL_TIMEOUT_MS = Number(process.env.LOCAL_MODERATION_TIMEOUT_MS ?? 15000);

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

type LocalDetectResponse = {
  approved: boolean;
  labels?: { name: string; parent?: string; confidence: number }[];
  boxes?: Box[];
  faces?: number;
  plates?: number;
  ms?: number;
};

async function inspectLocal(bytes: Uint8Array): Promise<{ result: ModerationResult; boxes: Box[] }> {
  const t0 = Date.now();
  const jpeg = await sharp(bytes).rotate().jpeg({ quality: 90 }).toBuffer();
  const res = await fetch(LOCAL_URL, {
    method: "POST",
    headers: { "content-type": "image/jpeg" },
    body: new Uint8Array(jpeg),
    signal: AbortSignal.timeout(LOCAL_TIMEOUT_MS),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`local moderation HTTP ${res.status}`);
  const data = (await res.json()) as LocalDetectResponse;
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
}

export async function inspect(bytes: Uint8Array): Promise<{ result: ModerationResult; boxes: Box[] }> {
  if (provider === "local") return inspectLocal(bytes);
  return { result: { approved: true, provider, labels: [], faces: 0, plates: 0 }, boxes: [] };
}

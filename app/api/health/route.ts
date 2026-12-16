import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const HEALTH_TTL_MS = 10_000;

type CachedHealth = {
  ts: number;
  status: number;
  body: Record<string, unknown>;
};

let cached: CachedHealth | null = null;

async function probe(): Promise<CachedHealth> {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!supabaseUrl) {
    return { ts: Date.now(), status: 503, body: { ok: false, error: "missing_supabase_url" } };
  }

  const moderation = process.env.MODERATION_PROVIDER ?? "none";
  const localUrl = (process.env.LOCAL_MODERATION_URL ?? "http://127.0.0.1:3001/detect").replace(/\/detect$/, "/health");

  const [supaRes, blurOk] = await Promise.all([
    fetch(`${supabaseUrl}/auth/v1/health`, {
      headers: anonKey ? { apikey: anonKey } : undefined,
      signal: AbortSignal.timeout(3000),
      cache: "no-store",
    }).catch(() => null),
    moderation === "local"
      ? fetch(localUrl, { signal: AbortSignal.timeout(2000), cache: "no-store" })
          .then((r) => r.ok)
          .catch(() => false)
      : Promise.resolve(undefined),
  ]);

  if (!supaRes) {
    return { ts: Date.now(), status: 503, body: { ok: false, error: "supabase_unreachable", ...(blurOk !== undefined ? { blur: blurOk } : {}) } };
  }
  if (!supaRes.ok) {
    return { ts: Date.now(), status: 503, body: { ok: false, supabase: supaRes.status, ...(blurOk !== undefined ? { blur: blurOk } : {}) } };
  }
  if (blurOk === false) {
    return {
      ts: Date.now(),
      status: 503,
      body: { ok: false, storage: process.env.STORAGE_PROVIDER ?? "supabase", moderation, blur: false },
    };
  }

  return {
    ts: Date.now(),
    status: 200,
    body: {
      ok: true,
      storage: process.env.STORAGE_PROVIDER ?? "supabase",
      moderation,
      ...(blurOk !== undefined ? { blur: blurOk } : {}),
    },
  };
}

// Healthcheck leve com cache de 10 s (use ?deep=1 para forçar consulta ao vivo).
export async function GET(request: Request) {
  const deep = new URL(request.url).searchParams.get("deep") === "1";
  const now = Date.now();
  if (!deep && cached && now - cached.ts < HEALTH_TTL_MS) {
    return NextResponse.json({ ...cached.body, cached: true }, { status: cached.status });
  }
  const fresh = await probe();
  if (fresh.status === 200) cached = fresh;
  return NextResponse.json({ ...fresh.body, cached: false }, { status: fresh.status });
}

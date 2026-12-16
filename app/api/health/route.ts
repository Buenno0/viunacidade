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

  try {
    const res = await fetch(`${supabaseUrl}/auth/v1/health`, {
      headers: anonKey ? { apikey: anonKey } : undefined,
      signal: AbortSignal.timeout(3000),
      cache: "no-store",
    });
    if (!res.ok) {
      return { ts: Date.now(), status: 503, body: { ok: false, supabase: res.status } };
    }

    const moderation = process.env.MODERATION_PROVIDER ?? "none";
    let blurOk: boolean | undefined;
    if (moderation === "local") {
      const localUrl = (process.env.LOCAL_MODERATION_URL ?? "http://127.0.0.1:3001/detect").replace(/\/detect$/, "/health");
      blurOk = await fetch(localUrl, { signal: AbortSignal.timeout(2000), cache: "no-store" })
        .then((r) => r.ok)
        .catch(() => false);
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
  } catch {
    return { ts: Date.now(), status: 503, body: { ok: false, error: "supabase_unreachable" } };
  }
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

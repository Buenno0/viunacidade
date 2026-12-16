import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

// Healthcheck leve para Caddy / monitor externo (timeout curto de 3 s).
export async function GET() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!supabaseUrl) {
    return NextResponse.json({ ok: false, error: "missing_supabase_url" }, { status: 503 });
  }

  try {
    const res = await fetch(`${supabaseUrl}/auth/v1/health`, {
      headers: anonKey ? { apikey: anonKey } : undefined,
      signal: AbortSignal.timeout(3000),
      cache: "no-store",
    });
    if (!res.ok) return NextResponse.json({ ok: false, supabase: res.status }, { status: 503 });

    const moderation = process.env.MODERATION_PROVIDER ?? "none";
    let blurOk: boolean | undefined;
    if (moderation === "local") {
      const localUrl = (process.env.LOCAL_MODERATION_URL ?? "http://127.0.0.1:3001/detect").replace(/\/detect$/, "/health");
      blurOk = await fetch(localUrl, { signal: AbortSignal.timeout(2000), cache: "no-store" })
        .then((r) => r.ok)
        .catch(() => false);
    }

    return NextResponse.json({
      ok: true,
      storage: process.env.STORAGE_PROVIDER ?? "supabase",
      moderation,
      ...(blurOk !== undefined ? { blur: blurOk } : {}),
    });
  } catch {
    return NextResponse.json({ ok: false, error: "supabase_unreachable" }, { status: 503 });
  }
}

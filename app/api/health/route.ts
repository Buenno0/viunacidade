import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

// Healthcheck leve para Caddy / monitor externo (timeout curto de 3 s).
export async function GET() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!supabaseUrl) {
    return NextResponse.json({ ok: false, error: "missing_supabase_url" }, { status: 503 });
  }

  try {
    const res = await fetch(`${supabaseUrl}/auth/v1/health`, {
      signal: AbortSignal.timeout(3000),
      cache: "no-store",
    });
    if (!res.ok) return NextResponse.json({ ok: false, supabase: res.status }, { status: 503 });
    return NextResponse.json({ ok: true, storage: process.env.STORAGE_PROVIDER ?? "supabase" });
  } catch {
    return NextResponse.json({ ok: false, error: "supabase_unreachable" }, { status: 503 });
  }
}

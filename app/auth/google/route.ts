import { timingSafeEqual } from "node:crypto";
import { createServerClient } from "@supabase/ssr";
import { NextResponse } from "next/server";

const CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID ?? "";
const COOKIE = "g_oauth";

function random() {
  return Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url");
}

async function sha256Hex(s: string) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Buffer.from(hash).toString("hex");
}

function siteOrigin(request: Request) {
  return process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "") || new URL(request.url).origin;
}

function sameSecret(a: string, b: string) {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

function back(request: Request, ok: boolean, clearCookie = false) {
  const url = new URL("/mapa", siteOrigin(request));
  if (!ok) url.searchParams.set("login", "erro");
  const res = NextResponse.redirect(url, 303);
  if (clearCookie) res.cookies.delete({ name: COOKIE, path: "/auth/google" });
  return res;
}

export async function GET(request: Request) {
  if (!CLIENT_ID) return back(request, false);
  const state = random();
  const nonce = random();
  const auth = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  auth.search = new URLSearchParams({
    client_id: CLIENT_ID,
    redirect_uri: new URL("/auth/google", siteOrigin(request)).toString(),
    response_type: "id_token",
    response_mode: "form_post",
    scope: "openid email profile",
    prompt: "select_account",
    state,
    nonce: await sha256Hex(nonce),
  }).toString();
  const res = NextResponse.redirect(auth);
  res.cookies.set(COOKIE, `${state}.${nonce}`, {
    httpOnly: true,
    secure: true,
    sameSite: "none",
    path: "/auth/google",
    maxAge: 600,
  });
  return res;
}

export async function POST(request: Request) {
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return back(request, false, true);
  }
  const token = form.get("id_token");
  const formState = form.get("state");
  const [state, nonce] = (request.headers.get("cookie") ?? "")
    .split("; ")
    .find((c) => c.startsWith(`${COOKIE}=`))
    ?.slice(COOKIE.length + 1)
    .split(".") ?? [];
  if (
    typeof token !== "string" ||
    typeof formState !== "string" ||
    !state ||
    !nonce ||
    !sameSecret(formState, state)
  ) {
    return back(request, false, true);
  }

  const res = back(request, true, true);
  const supabase = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: {
      getAll: () => [],
      setAll: (list) => list.forEach(({ name, value, options }) => res.cookies.set(name, value, options)),
    },
  });
  const { error } = await supabase.auth.signInWithIdToken({ provider: "google", token, nonce });
  if (error) {
    console.error("auth/google", error.message);
    return back(request, false, true);
  }
  return res;
}

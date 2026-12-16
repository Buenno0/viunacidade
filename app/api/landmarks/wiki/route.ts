import { createClient } from "@supabase/supabase-js";

// Resumo e foto da Wikipédia para um marco. Só para páginas que estão
// cadastradas em algum marco (não é um proxy aberto) e com cache de 1 dia.
// O texto é CC BY-SA: a ficha sempre mostra a fonte e o link.
export const revalidate = 86400;

const TITLE_CACHE_TTL_MS = 5 * 60_000;
let cachedTitles: { ts: number; set: Set<string> } | null = null;

function supabaseAnon() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false },
  });
}

async function isRegisteredTitle(title: string): Promise<boolean> {
  const now = Date.now();
  if (cachedTitles && now - cachedTitles.ts < TITLE_CACHE_TTL_MS) {
    return cachedTitles.set.has(title);
  }
  const supabase = supabaseAnon();
  const { data, error } = await supabase.from("landmarks").select("wiki_title, about_title");
  if (!error && data) {
    const set = new Set<string>();
    for (const row of data) {
      if (row.wiki_title) set.add(row.wiki_title);
      if (row.about_title) set.add(row.about_title);
    }
    cachedTitles = { ts: now, set };
    return set.has(title);
  }
  // Fallback parametrizado sem .or() interpolado
  const [byWiki, byAbout] = await Promise.all([
    supabase.from("landmarks").select("id").eq("wiki_title", title).limit(1),
    supabase.from("landmarks").select("id").eq("about_title", title).limit(1),
  ]);
  return Boolean(byWiki.data?.length || byAbout.data?.length);
}

export async function GET(request: Request) {
  const title = new URL(request.url).searchParams.get("title") ?? "";
  if (!/^[\p{L}\p{N}_().'-]{1,120}$/u.test(title)) {
    return Response.json({ error: "título inválido" }, { status: 400 });
  }

  if (!(await isRegisteredTitle(title))) {
    return Response.json({ error: "página não cadastrada" }, { status: 404 });
  }

  let res: Response;
  try {
    res = await fetch(`https://pt.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`, {
      headers: { "User-Agent": "DeOlhoNaCidade/0.1 (https://viunacidade.com.br; contato@viunacidade.com.br)" },
      signal: AbortSignal.timeout(5000),
      next: { revalidate },
    });
  } catch {
    return Response.json({ error: "Wikipédia indisponível" }, { status: 502 });
  }
  if (!res.ok) return Response.json({ error: "Wikipédia indisponível" }, { status: 502 });
  const w = (await res.json()) as {
    title: string;
    extract?: string;
    thumbnail?: { source: string };
    originalimage?: { source: string };
    content_urls?: { desktop?: { page?: string } };
  };
  return Response.json(
    {
      title: w.title,
      extract: w.extract ?? "",
      image: w.originalimage?.source ?? w.thumbnail?.source ?? null,
      url: w.content_urls?.desktop?.page ?? `https://pt.wikipedia.org/wiki/${encodeURIComponent(title)}`,
    },
    { headers: { "Cache-Control": "public, s-maxage=86400, stale-while-revalidate=604800" } },
  );
}

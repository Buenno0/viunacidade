import { createSignedUploads } from "@/lib/server/storage";
import { ownPendingPost, userFromRequest } from "@/lib/server/supabase";

// Emite URLs assinadas de upload exclusivamente para o bucket privado posts-uploads.
// A foto original nunca toca o bucket público antes da moderação e do desfoque.
export async function POST(request: Request, ctx: RouteContext<"/api/posts/[id]/uploads">) {
  const user = await userFromRequest(request);
  if (!user) return new Response("Unauthorized", { status: 401 });
  const { id } = await ctx.params;
  const post = await ownPendingPost(id, user.id);
  if (!post) return Response.json({ error: "Post não encontrado" }, { status: 404 });

  const signed = await createSignedUploads(post.photo_path);
  return Response.json({ provider: "supabase-signed", ...signed });
}

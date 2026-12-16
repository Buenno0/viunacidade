import { adminClient, userFromRequest } from "@/lib/server/supabase";

export async function GET(request: Request) {
  const user = await userFromRequest(request);
  if (!user) return new Response("Unauthorized", { status: 401 });
  const { data: profile } = await adminClient().from("profiles").select("is_admin").eq("id", user.id).maybeSingle();
  if (!profile?.is_admin) return Response.json({ error: "Acesso restrito à moderação" }, { status: 403 });
  return Response.json(
    { error: "Painel de custos AWS desativado (ambiente operando em modo Zero AWS).", code: "AwsDisabledError" },
    { status: 503 },
  );
}

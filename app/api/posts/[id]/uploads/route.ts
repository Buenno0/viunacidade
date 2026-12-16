import { storageProvider } from "@/lib/server/storage";

// No modo Supabase o upload vai direto ao Storage, protegido pela policy can_upload_post_photo.
export async function POST() {
  return Response.json({ provider: storageProvider });
}

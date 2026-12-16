import "server-only";
import { THUMB_SUFFIX } from "@/lib/media";
import { adminClient } from "./supabase";

// Armazenamento 100% no Supabase Storage (Zero AWS):
// - posts-uploads (privado): recebe a foto original enviada pelo navegador antes do desfoque.
// - posts (público): recebe apenas a foto já desfocada e sem metadados EXIF.
export type StorageProvider = "supabase";
export const storageProvider: StorageProvider = "supabase";

export const PUBLIC_BUCKET = "posts";
export const UPLOAD_BUCKET = "posts-uploads";

export const originalPath = (path: string) => path;
export const allPaths = (photoPath: string) => [photoPath, photoPath + THUMB_SUFFIX];

export async function createSignedUploads(photoPath: string) {
  const bucket = adminClient().storage.from(UPLOAD_BUCKET);
  const [photo, thumb] = await Promise.all([
    bucket.createSignedUploadUrl(photoPath, { upsert: true }),
    bucket.createSignedUploadUrl(photoPath + THUMB_SUFFIX, { upsert: true }),
  ]);
  if (photo.error || !photo.data) throw photo.error ?? new Error("falha ao assinar upload da foto");
  if (thumb.error || !thumb.data) throw thumb.error ?? new Error("falha ao assinar upload da miniatura");
  return {
    bucket: UPLOAD_BUCKET,
    photo: { path: photo.data.path, token: photo.data.token },
    thumb: { path: thumb.data.path, token: thumb.data.token },
  };
}

export async function uploadExists(path: string) {
  const [dir, name] = [path.slice(0, path.lastIndexOf("/")), path.slice(path.lastIndexOf("/") + 1)];
  const { data } = await adminClient().storage.from(UPLOAD_BUCKET).list(dir, { search: name, limit: 5 });
  return Boolean(data?.some((f) => f.name === name));
}

export async function readOriginalBytes(path: string): Promise<Uint8Array> {
  const { data, error } = await adminClient().storage.from(UPLOAD_BUCKET).download(path);
  if (error || !data) throw error ?? new Error("foto original não encontrada");
  return new Uint8Array(await data.arrayBuffer());
}

export async function removeOriginals(paths: string[]) {
  if (paths.length === 0) return;
  const { error } = await adminClient().storage.from(UPLOAD_BUCKET).remove(paths);
  if (error) throw error;
}

// Escrita pelo servidor (somente a foto já desfocada no bucket público)
export async function writeBytes(path: string, bytes: Uint8Array, contentType: string) {
  const { error } = await adminClient().storage.from(PUBLIC_BUCKET).upload(path, bytes, { contentType, upsert: true, cacheControl: "43200" });
  if (error) throw error;
}

// Limpeza de expirados: remove tanto do bucket público quanto eventuais órfãos no bucket privado
export async function remove(paths: string[]) {
  if (paths.length === 0) return;
  const storage = adminClient().storage;
  const [pub] = await Promise.all([
    storage.from(PUBLIC_BUCKET).remove(paths),
    storage.from(UPLOAD_BUCKET).remove(paths).catch(() => null),
  ]);
  if (pub.error) throw pub.error;
}

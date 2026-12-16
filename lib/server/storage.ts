import "server-only";
import { THUMB_SUFFIX } from "@/lib/media";
import { adminClient } from "./supabase";

// Armazenamento 100% no Supabase Storage (Zero AWS).
export type StorageProvider = "supabase";
export const storageProvider: StorageProvider = "supabase";

export const originalPath = (path: string) => path;
export const allPaths = (photoPath: string) =>
  [...new Set([photoPath, originalPath(photoPath)])].flatMap((p) => [p, p + THUMB_SUFFIX]);

export async function exists(path: string) {
  const [dir, name] = [path.slice(0, path.lastIndexOf("/")), path.slice(path.lastIndexOf("/") + 1)];
  const { data } = await adminClient().storage.from("posts").list(dir, { search: name, limit: 5 });
  return Boolean(data?.some((f) => f.name === name));
}

export async function readBytes(path: string): Promise<Uint8Array> {
  const { data, error } = await adminClient().storage.from("posts").download(path);
  if (error || !data) throw error ?? new Error("foto não encontrada");
  return new Uint8Array(await data.arrayBuffer());
}

// Escrita pelo servidor (a foto já desfocada)
export async function writeBytes(path: string, bytes: Uint8Array, contentType: string) {
  const { error } = await adminClient().storage.from("posts").upload(path, bytes, { contentType, upsert: true, cacheControl: "43200" });
  if (error) throw error;
}

export async function remove(paths: string[]) {
  if (paths.length === 0) return;
  const { error } = await adminClient().storage.from("posts").remove(paths);
  if (error) throw error;
}

import "server-only";
import type { AwsCosts } from "@/lib/admin/types";

export async function awsCosts(): Promise<AwsCosts> {
  const err = new Error("Infraestrutura operando em modo Zero AWS (Oracle Cloud Always Free + Supabase).");
  err.name = "AwsDisabledError";
  throw err;
}

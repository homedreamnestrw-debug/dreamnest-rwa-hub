import { FunctionsHttpError } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";

export type DriveStatus = {
  configured: boolean;
  connected: boolean;
  /** Google has just refused the saved access. */
  stopped?: boolean;
  email: string | null;
  connected_at: string | null;
  redirect_uri: string;
};

export type UploadedReceipt = { file_id: string; name: string; url: string; folder_url: string };

export class DriveError extends Error {
  code?: string;
  constructor(message: string, code?: string) { super(message); this.code = code; }
}

async function call<T>(body: Record<string, unknown> | FormData): Promise<T> {
  const { data, error } = await supabase.functions.invoke("google-drive", { body });
  if (error) {
    let message = error.message;
    let code: string | undefined;
    if (error instanceof FunctionsHttpError) {
      try {
        const j = await error.context.json();
        message = j?.error || message;
        code = j?.code;
      } catch { /* keep default message */ }
    }
    throw new DriveError(message, code);
  }
  return data as T;
}

export const getDriveStatus = (check = false) => call<DriveStatus>({ action: "status", check });

export async function connectDrive() {
  const returnTo = `${window.location.origin}/admin/settings`;
  const { url } = await call<{ url: string }>({ action: "connect", return_to: returnTo });
  window.location.href = url;
}

export const disconnectDrive = () => call<{ ok: true }>({ action: "disconnect" });

/** Phone photos are often 4-8 MB; shrink big images so uploads are quick on mobile data. */
export async function shrinkImage(file: File): Promise<Blob> {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size < 1.5 * 1024 * 1024) return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 2200 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.85));
    return blob && blob.size < file.size ? blob : file;
  } catch {
    return file;
  }
}

export async function uploadReceipt(file: File, meta: { expense_date: string; category: string; amount: number; description?: string }) {
  const blob = await shrinkImage(file);
  const name = blob === file ? file.name : file.name.replace(/\.[^.]+$/, "") + ".jpg";
  const fd = new FormData();
  fd.append("action", "upload");
  fd.append("file", blob, name);
  fd.append("expense_date", meta.expense_date);
  fd.append("category", meta.category);
  fd.append("amount", String(meta.amount || 0));
  fd.append("description", meta.description || "");
  return call<UploadedReceipt>(fd);
}

import { FunctionsHttpError } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { hoursLines, type OpeningHours } from "@/lib/openingHours";
import { settingLabel } from "@/lib/shopSettings";
import { TEXT_LABELS } from "@/lib/websiteTexts";

/* The generated database types do not know these lists yet. */
const list = (name: string) => (supabase.from as any)(name);
const call = (name: string) => (supabase.rpc as any)(name);
const NOT_THERE = ["PGRST202", "PGRST205", "42P01"];

async function answer<T>(asked: PromiseLike<{ data: T; error: { code?: string; message: string } | null }>, what: string): Promise<T> {
  const { data, error } = await asked;
  if (error && NOT_THERE.includes(error.code ?? "")) throw new Error(`${what} shows here after the database update has been run.`);
  if (error) throw new Error(`${what} could not be loaded.`);
  return data;
}

// ---------- Copies in Google Drive ----------

export interface DriveRun {
  status: "asked" | "running" | "ok" | "failed"; automatic: boolean; detail: string | null;
  file_url: string | null; size_bytes: number | null; row_count: number | null; created_at: string; finished_at: string | null;
}
export const loadBackups = () => answer<DriveRun[]>(list("drive_runs")
  .select("status, automatic, detail, file_url, size_bytes, row_count, created_at, finished_at")
  .eq("kind", "backup").order("created_at", { ascending: false }).limit(5), "The weekly backup");

const WAIT = 5 * 60_000;
/** Still being made. After five minutes without an answer it no longer counts. */
export const isRunning = (r: DriveRun | undefined, now = Date.now()) =>
  !!r && (r.status === "asked" || r.status === "running") && now - new Date(r.created_at).getTime() < WAIT;
/** Why the newest copy is no good, or null. */
export const backupProblem = (r: DriveRun | undefined, now = Date.now()) =>
  !r || r.status === "ok" || isRunning(r, now) ? null : r.detail ?? "Google Drive backup did not answer.";

export async function makeBackup() {
  const { error } = await call("make_drive_backup");
  if (error) throw new Error(error.message);
}

// ---------- Supabase usage ----------

export interface Usage { item: "database" | "files" | "users"; used: number; allowed: number }
export const loadUsage = () => answer<Usage[]>(call("supabase_usage"), "The Supabase usage");

/** Same step as the daily check in the database (check_supabase_usage). */
export const ALERT_AT = 80;
export const usedPercent = ({ used, allowed }: Usage) => (used / allowed) * 100;
export const megabytes = (bytes: number) => {
  const mb = bytes / 1048576;
  return `${mb < 10 ? mb.toFixed(1) : Math.round(mb).toLocaleString("en-US")} MB`;
};

// ---------- History of changes ----------

export interface Change { id: string; changed_at: string; changed_by_name: string | null; area: "settings" | "texts"; field: string; old_value: string | null; new_value: string | null }
export const HISTORY_PAGE = 30;
export const loadHistory = (from: number) => answer<Change[]>(list("settings_history")
  .select("id, changed_at, changed_by_name, area, field, old_value, new_value")
  .order("changed_at", { ascending: false }).order("id").range(from, from + HISTORY_PAGE - 1), "The history");

/** The same detail on the website, written together with the one in Shop details. */
const WEBSITE_COPIES: Record<string, string> = { contact_address: "Address", contact_phone: "Phone", contact_email: "Email", contact_whatsapp: "WhatsApp" };
export const changeLabel = ({ area, field }: Change) => {
  if (area === "settings") return settingLabel(field);
  return WEBSITE_COPIES[field] ? `${WEBSITE_COPIES[field]} on the website` : TEXT_LABELS[field] ?? field;
};

export function changeValue(field: string, value: string | null): string {
  if (value === null) return "empty";
  if (value === "true") return "on";
  if (value === "false") return "off";
  if (field === "opening_hours") {
    try {
      const hours = JSON.parse(value) as OpeningHours;
      const closed = hours.closed.length ? `, ${hours.closed.length} closed ${hours.closed.length === 1 ? "day" : "days"}` : "";
      return hoursLines(hours).map((l) => `${l.days} ${l.hours}`).join(", ") + closed;
    } catch { return value; }
  }
  if (/^\d+\.\d+$/.test(value)) return String(Number(value));
  return value;
}

// ---------- Email ----------

/** Sends a short email through the shop's mailbox. Throws what the mail server said. */
export async function sendTestEmail(to: string) {
  const { error } = await supabase.functions.invoke("notify-customer", {
    body: { to, subject: "DreamNest test email", html: "<p>The shop's mailbox works. This test was sent from Settings in the DreamNest admin.</p>" },
  });
  if (!error) return;
  const said = error instanceof FunctionsHttpError ? await error.context.json().catch(() => null) : null;
  throw new Error(said?.reason ? `The mail server said: ${said.reason}` : "The email could not be sent. Check the mailbox, the mail server and its password in Supabase.");
}

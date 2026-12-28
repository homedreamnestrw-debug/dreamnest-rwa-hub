import { supabase } from "@/integrations/supabase/client";
import { BACKUP_GROUPS, type BackupList } from "../../supabase/functions/_shared/backupLists";

export { BACKUP_GROUPS };
export type BackupRow = Record<string, unknown>;
export interface BackupResult { lists: { list: BackupList; rows: BackupRow[] }[]; missing: string[] }

const PAGE = 1000;
/** Excel refuses longer text in one cell. */
const CELL = 32_767;

/** Reads a whole list. The database answers a limited number of rows at a time, so it goes page by page. */
export async function readAll(page: (from: number, to: number) => PromiseLike<{ data: BackupRow[] | null; count: number | null; error: { message: string } | null }>) {
  const rows: BackupRow[] = [];
  for (;;) {
    const { data, count, error } = await page(rows.length, rows.length + PAGE - 1);
    if (error) throw new Error(error.message);
    rows.push(...(data ?? []));
    if (!data?.length || rows.length >= (count ?? 0)) {
      if (rows.length < (count ?? 0)) throw new Error("The list stopped before its end");
      return rows;
    }
  }
}

const readList = ({ table, key = "id", rpc }: BackupList) =>
  readAll((from, to) => {
    const query = rpc
      ? (supabase.rpc as any)(rpc, {}, { count: "exact" }).select("*")
      : (supabase.from as any)(table).select("*", { count: "exact" });
    return query.order(key).range(from, to);
  });

/** Reads every list of the chosen groups. One that cannot be read is named, never left out silently. */
export async function readBackup(groups: string[], onList?: (title: string) => void): Promise<BackupResult> {
  const result: BackupResult = { lists: [], missing: [] };
  for (const list of BACKUP_GROUPS.filter((g) => groups.includes(g.id)).flatMap((g) => g.lists)) {
    onList?.(list.title);
    try {
      result.lists.push({ list, rows: await readList(list) });
    } catch (e) {
      console.error("backup", list.table, e);
      result.missing.push(list.title);
    }
  }
  return result;
}

const cell = (v: unknown) => {
  if (v === null || v === undefined) return null;
  if (typeof v === "number" || typeof v === "boolean") return v;
  return (typeof v === "string" ? v : JSON.stringify(v)).slice(0, CELL);
};

export async function backupExcel({ lists }: BackupResult): Promise<Blob> {
  const ExcelJS = (await import("exceljs")).default;
  const book = new ExcelJS.Workbook();
  for (const { list, rows } of lists) {
    const sheet = book.addWorksheet(list.title, { views: [{ state: "frozen", ySplit: 1 }] });
    const columns = [...new Set(rows.flatMap((r) => Object.keys(r)))];
    sheet.addRow(columns.length ? columns : ["Empty"]).font = { bold: true };
    for (const row of rows) sheet.addRow(columns.map((c) => cell(row[c])));
  }
  return new Blob([await book.xlsx.writeBuffer()], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}

export const backupJson = ({ lists }: BackupResult) =>
  new Blob([JSON.stringify(Object.fromEntries(lists.map(({ list, rows }) => [list.table, rows])), null, 2)], { type: "application/json" });

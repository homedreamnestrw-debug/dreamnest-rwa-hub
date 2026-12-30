import { toDataUrl } from "@/lib/imageDataUrl";
import { COLUMNS } from "@/lib/supplierList";

// The Excel and PDF tools are large, so they are only loaded when a file is chosen.

export interface Sheet { cells: string[][]; /** Pictures in the sheet, by the row they start in (from 1). */ pictures: { row: number; file: File }[] }

export async function readSheet(file: File): Promise<Sheet> {
  if (/\.csv$/i.test(file.name)) return { cells: csvCells(decode(await file.arrayBuffer())), pictures: [] };
  const ExcelJS = (await import("exceljs")).default;
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(await file.arrayBuffer());
  const sheet = book.worksheets.find((w) => w.state === "visible" && w.actualRowCount > 1) ?? book.worksheets[0];
  if (!sheet) return { cells: [], pictures: [] };
  const cells: string[][] = [];
  const last = Math.min(sheet.rowCount, 1000);
  const wide = Math.min(sheet.columnCount, 40);
  for (let r = 1; r <= last; r++) {
    const row: string[] = [];
    for (let c = 1; c <= wide; c++) {
      const cell = sheet.getCell(r, c);
      // A merged name counts for its first row only for numbers, but its text belongs to every row.
      const value = cell.isMerged && cell.master !== cell && typeof cell.master.value === "number" ? null : cell.value;
      row.push(cellText(value));
    }
    cells.push(row);
  }
  const pictures = sheet.getImages().flatMap((i) => {
    const image = book.getImage(Number(i.imageId));
    if (!image?.buffer) return [];
    const type = `image/${String(image.extension).replace("jpg", "jpeg")}`;
    // A picture often starts a little above its row, so its middle counts.
    const from = i.range.tl.nativeRow, to = i.range.br?.nativeRow ?? from;
    return [{ row: Math.floor((from + to) / 2) + 1, file: new File([image.buffer as BlobPart], `row ${from + 1}.${image.extension}`, { type }) }];
  });
  return { cells, pictures };
}

function cellText(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v !== "object") return String(v);
  const o = v as { result?: unknown; richText?: { text: string }[]; text?: unknown };
  if (o.richText) return o.richText.map((t) => t.text).join("");
  return "result" in o ? cellText(o.result) : "text" in o ? cellText(o.text) : "";
}

/** Chinese programs often save CSV in their own alphabet. */
function decode(bytes: ArrayBuffer): string {
  try { return new TextDecoder("utf-8", { fatal: true }).decode(bytes); } catch { return new TextDecoder("gb18030").decode(bytes); }
}
export function csvCells(text: string): string[][] {
  const first = text.split("\n", 1)[0];
  const mark = [",", ";", "\t"].sort((a, b) => first.split(b).length - first.split(a).length)[0];
  const rows: string[][] = [[""]];
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i], row = rows[rows.length - 1];
    if (c === '"') { if (quoted && text[i + 1] === '"') { row[row.length - 1] += c; i++; } else quoted = !quoted; }
    else if (!quoted && c === mark) row.push("");
    else if (!quoted && c === "\n") rows.push([""]);
    else if (c !== "\r") row[row.length - 1] += c;
  }
  return rows;
}

export const MAX_PAGES = 15;
/** The pages of a PDF as pictures, so scanned lists can be read too. */
export async function pdfPages(file: File): Promise<{ pages: (() => Promise<string>)[]; more: number; close: () => void }> {
  const [pdf, { default: worker }, { ChineseMaps }] = await Promise.all([
    import("pdfjs-dist/legacy/build/pdf.mjs"), import("pdfjs-dist/legacy/build/pdf.worker.min.mjs?url"), import("@/lib/pdfChineseMaps"),
  ]);
  pdf.GlobalWorkerOptions.workerSrc = worker;
  const doc = await pdf.getDocument({ data: await file.arrayBuffer(), CMapReaderFactory: ChineseMaps, isEvalSupported: false }).promise;
  return {
    more: Math.max(0, doc.numPages - MAX_PAGES),
    close: () => { void doc.destroy(); },
    pages: Array.from({ length: Math.min(doc.numPages, MAX_PAGES) }, (_, i) => async () => {
      const page = await doc.getPage(i + 1);
      const size = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: 1800 / Math.max(size.width, size.height) });
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      await page.render({ canvasContext: canvas.getContext("2d")!, viewport }).promise;
      return canvas.toDataURL("image/jpeg", 0.85);
    }),
  };
}

export const photoPage = (file: File) => toDataUrl(file, 1800);

/** Our empty list, with the shop's categories to choose from. */
export async function emptyList(categories: string[]): Promise<Blob> {
  const ExcelJS = (await import("exceljs")).default;
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet("Products");
  sheet.addRow(COLUMNS.map((c) => c.title));
  sheet.getRow(1).font = { bold: true };
  sheet.columns.forEach((c, i) => { c.width = [24, 28, 32, 14, 16, 14, 20, 10, 14, 14, 14][i]; });
  if (categories.length) {
    const names = book.addWorksheet("Categories");
    categories.forEach((c) => names.addRow([c]));
    const column = COLUMNS.findIndex((c) => c.key === "category") + 1;
    for (let r = 2; r <= 301; r++) sheet.getCell(r, column).dataValidation = { type: "list", allowBlank: true, showErrorMessage: false, formulae: [`Categories!$A$1:$A$${categories.length}`] };
  }
  return new Blob([await book.xlsx.writeBuffer()], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}

import { EXPORT_COLUMNS } from "@/lib/expenses";
import { formatInt } from "@/lib/reportAggregations";

/** The whole list as a table, however long it is. */
export async function downloadExpensePdf(fileName: string, period: string, totals: [string, number][], rows: (string | number)[][]) {
  const [{ default: jsPDF }, { default: autoTable }] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
  const pdf = new jsPDF({ unit: "pt", format: "a4", orientation: "landscape" });
  pdf.setFont("helvetica", "bold").setFontSize(15).text("DreamNest expenses", 32, 38);
  pdf.setFont("helvetica", "normal").setFontSize(10).text(period, 32, 54);
  pdf.text(totals.map(([label, n]) => `${label}: RWF ${formatInt(n)}`).join("     "), 32, 70);
  const receipt = EXPORT_COLUMNS.indexOf("Receipt");
  const amount = EXPORT_COLUMNS.length - 1;
  autoTable(pdf, {
    startY: 82, margin: { left: 32, right: 32 }, theme: "grid", showFoot: "lastPage",
    head: [[...EXPORT_COLUMNS]],
    body: rows.map((r) => r.map((v, i) => (i === receipt ? (v ? "Yes" : "Missing") : i === amount ? formatInt(Number(v)) : String(v)))),
    foot: [[{ content: "Total", colSpan: amount }, formatInt(rows.reduce((sum, r) => sum + Number(r[amount]), 0))]],
    styles: { fontSize: 8, cellPadding: 4, overflow: "linebreak" },
    headStyles: { fillColor: [74, 55, 40] }, footStyles: { fillColor: [245, 240, 232], textColor: 40, halign: "right" },
    columnStyles: { 0: { cellWidth: 58 }, 1: { cellWidth: 190 }, [amount]: { halign: "right", cellWidth: 76 } },
    didParseCell: (d) => { if (d.section === "head" && d.column.index === amount) d.cell.styles.halign = "right"; },
  });
  pdf.save(fileName);
}

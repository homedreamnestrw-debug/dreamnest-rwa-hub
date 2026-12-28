import { format } from "date-fns";
import { dueDay, payments, saleItems, type Debtor } from "@/lib/credit";
import { creditDue, stillOwed } from "@/lib/dayBoard";
import { methodLabel } from "@/lib/pos";
import { formatInt } from "@/lib/reportAggregations";

/** What a customer bought on credit and paid, oldest first, with the balance after every line. */
export function statementRows(d: Debtor) {
  const number = new Map(d.sales.map((s) => [s.id, s.order_number]));
  // A sale that is marked paid without payment lines was settled in another way.
  const settled = d.sales.filter((s) => !stillOwed(s)).map((s) => ({
    s, amount: Number(s.total) - s.credit_payments.reduce((sum, p) => sum + Number(p.amount), 0),
  })).filter((x) => x.amount > 0);
  const lines = [
    ...d.sales.map((s) => ({ at: s.created_at, what: [`Sale #${s.order_number}`, saleItems(s)].filter(Boolean).join(": "), amount: Number(s.total) })),
    ...payments(d.sales).map((p) => ({
      at: p.at, what: `Paid with ${methodLabel(p.method)} for ${p.orders.map((id) => `#${number.get(id)}`).join(", ")}`, amount: -p.amount,
    })),
    ...settled.map(({ s, amount }) => ({ at: s.created_at, what: `Paid for #${s.order_number}`, amount: -amount })),
  ].sort((a, b) => a.at.localeCompare(b.at) || b.amount - a.amount);
  let balance = 0;
  return lines.map((l) => ({ ...l, balance: (balance += l.amount) }));
}

/** Makes the statement. A phone offers to send it, for example with WhatsApp; a computer saves it. */
export async function shareStatement(d: Debtor) {
  const [{ default: jsPDF }, { default: autoTable }] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
  const pdf = new jsPDF({ unit: "pt", format: "a4" });
  pdf.setFont("helvetica", "bold").setFontSize(16).text("DreamNest", 40, 48);
  pdf.setFontSize(12).text("Statement of account", 40, 68);
  pdf.setFont("helvetica", "normal").setFontSize(10)
    .text([d.name, ...(d.phone ? [d.phone] : []), format(new Date(), "d MMMM yyyy")], 555, 48, { align: "right", lineHeightFactor: 1.4 });
  autoTable(pdf, {
    startY: 96, margin: { left: 40, right: 40 }, theme: "grid", showFoot: "lastPage",
    head: [["Date", "What", "Sales", "Paid", "Still open"]],
    body: statementRows(d).map((r) => [
      format(new Date(r.at), "d MMM yyyy"), r.what, r.amount > 0 ? formatInt(r.amount) : "", r.amount < 0 ? formatInt(-r.amount) : "", formatInt(r.balance),
    ]),
    foot: [[{ content: "Still open, RWF", colSpan: 4 }, formatInt(d.owed)]],
    styles: { fontSize: 9, cellPadding: 5, overflow: "linebreak" },
    headStyles: { fillColor: [74, 55, 40] }, footStyles: { fillColor: [245, 240, 232], textColor: 40, halign: "right" },
    columnStyles: { 0: { cellWidth: 70 }, 2: { halign: "right", cellWidth: 65 }, 3: { halign: "right", cellWidth: 65 }, 4: { halign: "right", cellWidth: 75 } },
    didParseCell: (c) => { if (c.section === "head" && c.column.index > 1) c.cell.styles.halign = "right"; },
  });
  const end = (pdf as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 22;
  if (d.open.length) pdf.text(d.open.map((s) => `Sale #${s.order_number}: ${formatInt(stillOwed(s))} RWF to pay by ${dueDay(creditDue(s))}`), 40, Math.min(end, 780));

  const name = `DreamNest-statement-${d.name.replace(/[^\p{L}\p{N}]+/gu, "-")}.pdf`;
  const file = new File([pdf.output("blob")], name, { type: "application/pdf" });
  if (matchMedia("(pointer: coarse)").matches && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: "DreamNest statement" });
      return;
    } catch (e) {
      if ((e as { name?: string }).name === "AbortError") return;
    }
  }
  pdf.save(name);
}

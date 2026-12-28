import { format } from "date-fns";
import { stillOwed } from "@/lib/dayBoard";
import { customerName, customerPhone } from "@/lib/orderCustomer";
import type { ShopOrder } from "@/lib/orders";
import { formatInt } from "@/lib/reportAggregations";
import { sharePdf } from "@/lib/sharePdf";

/** One A5 page that travels with the goods. It has no prices, only what the driver has to collect. */
export async function shareDeliveryNote(o: ShopOrder, shop: { address: string; phone: string }) {
  const [{ default: jsPDF }, { default: autoTable }] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
  const pdf = new jsPDF({ unit: "pt", format: "a5" });
  const right = pdf.internal.pageSize.getWidth() - 32;
  const bottom = pdf.internal.pageSize.getHeight() - 32;
  pdf.setFont("helvetica", "bold").setFontSize(16).text("DreamNest", 32, 44);
  pdf.setFontSize(12).text(`Delivery note, order #${o.order_number}`, 32, 62);
  pdf.setFont("helvetica", "normal").setFontSize(8)
    .text([...pdf.splitTextToSize(shop.address, 150), shop.phone, format(new Date(), "d MMMM yyyy")], right, 40, { align: "right", lineHeightFactor: 1.4 });

  const owed = stillOwed(o);
  const row = (label: string, value: string | null | undefined) => (value?.trim() ? [[label, value.trim()]] : []);
  const table = { margin: { left: 32, right: 32, bottom: 32 }, styles: { fontSize: 10, cellPadding: 4, overflow: "linebreak" as const, textColor: 30 } };
  const end = () => (pdf as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;
  autoTable(pdf, {
    ...table, startY: 84, theme: "plain",
    body: [
      ...row("Customer", customerName(o)), ...row("Phone", customerPhone(o)),
      ...row("Deliver to", [o.shipping_address, o.shipping_city].filter(Boolean).join(", ")),
      ...row("Customer's note", o.notes), ...row("Brought by", o.delivery_by), ...row("Expected", o.delivery_expected),
    ],
    columnStyles: { 0: { cellWidth: 90, textColor: 110 } },
  });
  autoTable(pdf, {
    ...table, startY: end() + 10, theme: "grid",
    head: [["Item", "Pieces"]],
    body: o.order_items.filter((i) => i.quantity > 0).map((i) => [[i.products?.name ?? "Deleted product", i.product_variants?.variant_name].filter(Boolean).join(", "), String(i.quantity)]),
    headStyles: { fillColor: [74, 55, 40], textColor: 255 }, columnStyles: { 1: { halign: "right", cellWidth: 60 } },
    didParseCell: (c) => { if (c.section === "head" && c.column.index === 1) c.cell.styles.halign = "right"; },
  });
  let y = end() + 26;
  // The amount and the signature stay together.
  if (y + 90 > bottom) { pdf.addPage(); y = 60; }
  pdf.setFont("helvetica", "bold").setFontSize(12).text(owed > 0 ? `To collect: ${formatInt(owed)} RWF` : "Paid, nothing to collect", 32, y);
  pdf.setFont("helvetica", "normal").setFontSize(9).text("I received everything on this list.", 32, y + 24);
  pdf.line(32, y + 66, 200, y + 66).line(220, y + 66, right, y + 66);
  pdf.text("Name and signature", 32, y + 78).text("Date", 220, y + 78);
  await sharePdf(pdf, `DreamNest-delivery-${o.order_number}.pdf`, `Delivery note, order #${o.order_number}`);
}

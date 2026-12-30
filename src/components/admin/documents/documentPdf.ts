import type jsPDF from "jspdf";
import type { Paper } from "@/lib/documentPaper";

type Colour = [number, number, number];
const BROWN: Colour = [95, 65, 45], INK: Colour = [43, 29, 20], QUIET: Colour = [107, 90, 77], RED: Colour = [160, 47, 20], SAND: Colour = [246, 241, 235];

/** The logo as something a PDF takes, or null when it cannot be loaded: a document without its logo is better than none. */
async function loadLogo(url: string): Promise<HTMLImageElement | null> {
  const img = new Image();
  img.crossOrigin = "anonymous";
  img.src = url;
  try {
    await img.decode();
    return img;
  } catch {
    return null;
  }
}

/** One A4 page, or more when there are many products. Draws the same as DocumentPaper. */
export async function documentPdf(p: Paper): Promise<jsPDF> {
  const [{ default: JsPdf }, { default: autoTable }] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
  const logo = await loadLogo(p.shop.logo);
  const pdf = new JsPdf({ unit: "pt", format: "a4", compress: true });
  const left = 42, right = pdf.internal.pageSize.getWidth() - 42, bottom = pdf.internal.pageSize.getHeight() - 48;
  const write = (text: string | string[], x: number, y: number, { size = 10, bold = false, colour = INK, align = "left" as "left" | "right" | "center" } = {}) =>
    pdf.setFont("helvetica", bold ? "bold" : "normal").setFontSize(size).setTextColor(...colour).text(text, x, y, { align, lineHeightFactor: 1.35 });
  const wrap = (text: string, width: number, size = 10) => pdf.setFont("helvetica", "normal").setFontSize(size).splitTextToSize(text, width) as string[];

  let x = left;
  if (logo) {
    const scale = Math.min(48 / logo.naturalHeight, (p.shop.logoHasName ? 230 : 130) / logo.naturalWidth);
    pdf.addImage(logo, "PNG", left, p.shop.logoHasName ? 44 : 38, logo.naturalWidth * scale, logo.naturalHeight * scale, undefined, "FAST");
    x += logo.naturalWidth * scale + 12;
  }
  if (!logo || !p.shop.logoHasName) {
    write(p.shop.name, x, 58, { size: 17, bold: true });
    if (p.shop.tagline) write(p.shop.tagline, x, 74, { size: 9, colour: QUIET });
  }
  const shopLines = p.shop.lines.flatMap((l) => wrap(l, 200, 9));
  write(shopLines, right, 46, { size: 9, colour: QUIET, align: "right" });
  let y = Math.max(94, 46 + shopLines.length * 12.2);
  pdf.setDrawColor(...BROWN).setLineWidth(1.4).line(left, y, right, y);

  y += 28;
  write(`${p.title} ${p.number}`, right, y, { size: 17, bold: true, align: "right" });
  let factY = y + 18;
  p.facts.forEach((f) => { write(`${f.label}: ${f.value}`, right, factY, { bold: f.strong, align: "right" }); factY += 14; });
  let forY = y;
  if (p.customer.length) {
    write(p.forLabel, left, forY, { size: 9, colour: QUIET });
    p.customer.forEach((line, i) => {
      const lines = wrap(line, 240, i ? 10 : 12);
      forY += i ? 14 : 16;
      write(lines, left, forY, { size: i ? 10 : 12, bold: !i });
      forY += (lines.length - 1) * 13.5;
    });
  }

  autoTable(pdf, {
    startY: Math.max(factY, forY + 14) + 10, theme: "plain", margin: { left, right: 42, top: 48, bottom: 56 },
    head: [["Product", "Quantity", "Price", "Amount"]], body: p.items.map((i) => [i.description, i.quantity, i.price, i.amount]),
    styles: { fontSize: 10, cellPadding: { vertical: 7, horizontal: 8 }, overflow: "linebreak", textColor: INK, lineColor: [230, 223, 215] },
    headStyles: { fillColor: SAND, textColor: QUIET, fontStyle: "normal", fontSize: 9 }, bodyStyles: { lineWidth: { bottom: 0.6 } },
    columnStyles: { 1: { halign: "right", cellWidth: 68 }, 2: { halign: "right", cellWidth: 88 }, 3: { halign: "right", cellWidth: 98, fontStyle: "bold" } },
    didParseCell: (c) => { if (c.section === "head" && c.column.index) c.cell.styles.halign = "right"; },
    rowPageBreak: "avoid",
  });
  y = (pdf as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 22;
  /** Keeps a part together: the next page when it does not fit. */
  const room = (height: number) => { if (y + height > bottom) { pdf.addPage(); y = 60; } };

  room(p.totals.length * 17 + 10);
  const edge = right - 8, from = right - 250;
  p.totals.forEach((t) => {
    if (t.look === "total") { pdf.setDrawColor(...INK).setLineWidth(1).line(from, y - 7, right, y - 7); y += 8; }
    const style = t.look === "total" ? { size: 12, bold: true } : t.look === "owed" ? { bold: true, colour: RED } : t.look === "quiet" ? { size: 9, colour: QUIET } : {};
    write(t.label, from, y, style);
    write(t.amount, edge, y, { ...style, align: "right" });
    y += 17;
  });

  if (p.howToPay.length) {
    const lines = p.howToPay.flatMap((l) => wrap(l, right - left - 28));
    const height = 34 + lines.length * 13.5;
    room(height + 14);
    y += 6;
    pdf.setFillColor(...SAND).roundedRect(left, y, right - left, height, 6, 6, "F");
    write("How to pay", left + 14, y + 20, { bold: true });
    write(lines, left + 14, y + 35);
    y += height + 20;
  }
  if (p.notes) {
    y += 8;
    room(40);
    write("Notes", left, y, { bold: true });
    y += 14;
    wrap(p.notes, right - left).forEach((line) => { room(14); write(line, left, y); y += 13.5; });
  }
  if (p.cancelled) {
    y += 10;
    room(24);
    write(p.cancelled, left, y, { size: 13, bold: true, colour: RED });
  }
  const pages = pdf.getNumberOfPages();
  const footer = p.footer ? wrap(p.footer, right - left, 9).slice(0, 4) : [];
  for (let n = 1; n <= pages; n++) {
    pdf.setPage(n);
    if (n === pages && footer.length) {
      // Under the text, or on the bottom edge when there is space.
      write(footer, (left + right) / 2, pdf.internal.pageSize.getHeight() - 22 - (footer.length - 1) * 12, { size: 9, colour: QUIET, align: "center" });
    }
    if (pages > 1) write(`${p.number}, page ${n} of ${pages}`, left, 28, { size: 8, colour: QUIET });
  }
  return pdf;
}

export const pdfName = (p: Paper) => `DreamNest-${p.title}-${p.number}.pdf`.replace(/[^\w.]+/g, "-");

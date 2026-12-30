import { createPortal } from "react-dom";
import { printPaper } from "@/components/admin/documents/PrintPaper";
import { VAT, type Costing } from "@/lib/landedCost";
import type { Shipment } from "@/lib/shipments";

const n = (x: number) => Math.round(x).toLocaleString("en-US");
// While this is on the page, printing gives the list alone, without the admin around it.
const STYLE = `@page { size: A4 landscape; margin: 12mm; }
@media print {
  body > *:not([data-print-paper]) { display: none !important; }
  html, body { background: #fff !important; overflow: visible !important; margin: 0 !important; padding: 0 !important; }
  [data-print-paper] tr { break-inside: avoid; }
}`;
const HEADS = ["Product", "Pieces", "Bought at", "Fees", "Duty, levies", "Import VAT", "Landed cost", "Price now", "New price", "You keep"];

export const printCosting = (number: string) => printPaper(`${number} costs and prices`);

/** The costs as they go to the printer, never seen on the screen. */
export function CostingPrint({ shipment, costing: c, detailed }: { shipment: Shipment; costing: Costing; detailed: boolean }) {
  // One column for each tax, the same for all products. The rate of the duty differs by product.
  const taxes = c.lines[0]?.parts.filter((x) => x.kind !== "fees") ?? [];
  const taxHeads = taxes.map((x) => `${x.label}${x.key === "duty" || x.rate === null || c.taxes.usesPaid ? "" : ` ${x.rate}%`}${x.kind === "apart" ? ", not in the cost" : ""}`);
  return createPortal(
    <div data-print-paper="" aria-hidden="true" className="hidden text-[12px] text-black print:block">
      <style>{STYLE}</style>
      <h1 className="text-lg font-semibold">{shipment.shipment_number}: cost and price of each product</h1>
      <p className="mb-3">RWF for one piece. {c.groups.map((g) => `${g.name}: duty ${g.duty ?? "?"}%, margin ${g.margin ?? "?"}%`).join(". ")}. VAT {VAT}%.{c.problems.length > 0 && " Estimate, not complete yet."}</p>
      <table className="w-full border-collapse tabular-nums">
        <thead><tr>{HEADS.map((h) => <th key={h} className="border-b border-black py-1 text-right first:text-left">{h}</th>)}</tr></thead>
        <tbody>
          {c.lines.map((l) => (
            <tr key={l.key}>
              {[[l.name, l.option].filter(Boolean).join(", "), n(l.quantity), n(l.each.goods), n(l.each.fees), n(l.each.duty), n(l.each.vat), n(l.landed), n(l.priceNow), n(l.price), n(l.keep)]
                .map((x, i) => <td key={HEADS[i]} className="border-b border-neutral-300 py-1.5 text-right first:text-left">{x}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
      {detailed && (
        <table className="mt-4 w-full border-collapse tabular-nums">
          <thead><tr>{["Every tax, for one piece", "Bought at", "Fees", ...taxHeads, "Landed cost"].map((h) => <th key={h} className="border-b border-black py-1 pl-2 text-right align-bottom first:pl-0 first:text-left">{h}</th>)}</tr></thead>
          <tbody>
            {c.lines.map((l) => (
              <tr key={l.key}>
                {[[l.name, l.option].filter(Boolean).join(", "), n(l.each.goods), n(l.each.fees), ...taxes.map((x) => n(l.parts.find((y) => y.key === x.key && y.kind !== "fees")?.amount ?? 0)), n(l.landed)]
                  .map((x, i) => <td key={i} className="border-b border-neutral-300 py-1.5 pl-2 text-right first:pl-0 first:text-left">{x}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="mt-3">Goods {n(c.totals.goods)}, transport and fees {n(c.totals.fees)}, import duty {n(c.totals.duty)}, levies and processing {n(c.totals.levies)}, import VAT {n(c.totals.vat)}{c.taxes.withholding === "cost" && `, withholding tax ${n(c.totals.withholding)}`}. Whole shipment: Rwf {n(c.totals.all)}.</p>
      <table className="mt-4 w-1/2 border-collapse tabular-nums">
        <thead><tr>{["Customs, calculated", "Counted on", "Rate", "RWF"].map((h) => <th key={h} className="border-b border-black py-1 text-right first:text-left">{h}</th>)}</tr></thead>
        <tbody>
          {c.taxes.lines.map((t) => (
            <tr key={t.key}>{[t.label, t.key === "processing" ? "1" : n(t.base), t.key === "processing" ? n(t.rate ?? 0) : `${t.rate ?? "?"}%`, n(t.amount)].map((x, i) => <td key={i} className="border-b border-neutral-300 py-1 text-right first:text-left">{x}</td>)}</tr>
          ))}
          <tr><td colSpan={3} className="py-1 font-semibold">To pay at customs</td><td className="py-1 text-right font-semibold">{n(c.taxes.calculated)}</td></tr>
        </tbody>
      </table>
      {c.taxes.usesPaid && <p className="mt-2">The products carry the {n(c.taxes.paid)} that was paid.</p>}
      {c.totals.withholding > 0 && c.taxes.withholding === "apart" && <p className="mt-2">Withholding tax is not in the product cost, because it can be deducted from income tax.</p>}
    </div>, document.body);
}

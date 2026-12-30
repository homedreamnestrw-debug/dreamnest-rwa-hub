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
const HEADS = ["Product", "Pieces", "Bought at", "Fees", "Duty", "Import VAT", "Landed cost", "Price now", "New price", "You keep"];

export const printCosting = (number: string) => printPaper(`${number} costs and prices`);

/** The costs as they go to the printer, never seen on the screen. */
export function CostingPrint({ shipment, costing: c }: { shipment: Shipment; costing: Costing }) {
  return createPortal(
    <div data-print-paper="" aria-hidden="true" className="hidden text-[12px] text-black print:block">
      <style>{STYLE}</style>
      <h1 className="text-lg font-semibold">{shipment.shipment_number}: cost and price of each product</h1>
      <p className="mb-3">RWF for one piece. {c.groups.map((g) => `${g.name}: tax ${g.duty ?? "?"}%, margin ${g.margin ?? "?"}%`).join(". ")}. VAT {VAT}%.{c.problems.length > 0 && " Estimate, not complete yet."}</p>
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
      <p className="mt-3">Goods {n(c.totals.goods)}, transport and fees {n(c.totals.fees)}, duty {n(c.totals.duty)}, import VAT {n(c.totals.vat)}. Whole shipment: Rwf {n(c.totals.all)}.</p>
    </div>, document.body);
}

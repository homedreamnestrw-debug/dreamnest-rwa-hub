import type { Paper } from "@/lib/documentPaper";
import { cn } from "@/lib/utils";

/** The document as the customer sees it. documentPdf draws the same. */
export function DocumentPaper({ paper: p }: { paper: Paper }) {
  return (
    <article aria-label={`${p.title} ${p.number}`} className="border bg-white p-5 text-[13px] leading-relaxed text-[#2b1d14] shadow-sm print:border-0 print:p-0 print:shadow-none sm:p-8">
      <header className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 border-b-2 border-[#5f412d] pb-4">
        <div className="flex items-center gap-3">
          <img src={p.shop.logo} alt={p.shop.logoHasName ? p.shop.name : ""} className={p.shop.logoHasName ? "h-auto w-[17rem] max-w-full" : "h-14 max-w-[8rem] object-contain"} />
          {!p.shop.logoHasName && (
            <div>
              <p className="font-serif text-xl font-semibold">{p.shop.name}</p>
              <p className="text-xs text-[#6b5a4d]">{p.shop.tagline}</p>
            </div>
          )}
        </div>
        <div className="text-xs text-[#6b5a4d] sm:text-right">{p.shop.lines.map((l) => <p key={l}>{l}</p>)}</div>
      </header>
      <div className="mt-5 flex flex-col-reverse justify-between gap-4 sm:flex-row">
        <div className="min-w-0">
          {p.customer.length > 0 && <p className="text-xs text-[#6b5a4d]">{p.forLabel}</p>}
          {p.customer.map((l, i) => <p key={i} className={cn("break-words", !i && "text-[15px] font-semibold")}>{l}</p>)}
        </div>
        <div className="shrink-0 sm:text-right">
          <h2 className="font-sans text-xl font-semibold">{p.title} {p.number}</h2>
          {p.facts.map((f) => <p key={f.label} className={cn(f.strong && "font-semibold")}>{f.label}: {f.value}</p>)}
        </div>
      </div>
      <table className="mt-5 w-full tabular-nums">
        <thead>
          <tr className="bg-[#f6f1eb] text-xs text-[#6b5a4d]">
            <th className="p-2 text-left font-normal">Product</th>
            <th className="p-2 text-right font-normal">Quantity</th>
            <th className="hidden p-2 text-right font-normal sm:table-cell">Price</th>
            <th className="p-2 text-right font-normal">Amount</th>
          </tr>
        </thead>
        <tbody>
          {p.items.map((i, n) => (
            <tr key={n} className="border-b border-[#e6dfd7]">
              <td className="break-words p-2">{i.description}<span className="block text-xs text-[#6b5a4d] sm:hidden">{i.price} each</span></td>
              <td className="p-2 text-right">{i.quantity}</td>
              <td className="hidden p-2 text-right sm:table-cell">{i.price}</td>
              <td className="p-2 text-right font-semibold">{i.amount}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <dl className="ml-auto mt-3 w-full max-w-[20rem] pr-2 tabular-nums">
        {p.totals.map((t, n) => (
          <div key={n} className={cn("flex justify-between gap-4 py-1", t.look === "total" && "mt-1 border-t-2 border-[#2b1d14] pt-2 text-[15px] font-semibold",
            t.look === "owed" && "font-semibold text-[#a02f14]", t.look === "quiet" && "text-xs text-[#6b5a4d]")}>
            <dt>{t.label}</dt><dd className="whitespace-nowrap">{t.amount}</dd>
          </div>
        ))}
      </dl>
      {p.howToPay.length > 0 && (
        <section className="mt-4 rounded-lg bg-[#f6f1eb] px-4 py-3">
          <h3 className="font-sans text-[13px] font-semibold">How to pay</h3>
          {p.howToPay.map((l) => <p key={l}>{l}</p>)}
        </section>
      )}
      {p.notes && <section className="mt-4"><h3 className="font-sans text-[13px] font-semibold">Notes</h3><p className="whitespace-pre-wrap break-words">{p.notes}</p></section>}
      {p.cancelled && <p className="mt-4 text-base font-semibold text-[#a02f14]">{p.cancelled}</p>}
      {p.footer && <footer className="mt-5 whitespace-pre-wrap text-center text-xs text-[#6b5a4d]">{p.footer}</footer>}
    </article>
  );
}

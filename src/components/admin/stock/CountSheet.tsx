import { useEffect, useRef, useState } from "react";
import { Check, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ProductThumb } from "@/components/ui/product-thumb";
import { toast } from "@/hooks/use-toast";
import type { StockLine } from "@/lib/stock";
import { cancelCount, countResult, finishCount, keyOf, saveCountLine, type CountLine, type StockCount } from "@/lib/stockCounts";
import { lineName } from "@/lib/stockMoves";
import { cn, visibleImages } from "@/lib/utils";
import { ChipButton } from "./ChipButton";

/** The sheet to walk along the shelf with. Every number is saved as soon as it is written. */
export function CountSheet({ count, lines, branch, refresh, refreshStock, onClose }: {
  count: StockCount; lines: StockLine[]; branch: string; refresh: () => Promise<unknown>; refreshStock: () => Promise<unknown>; onClose: () => void;
}) {
  const [search, setSearch] = useState("");
  const [leftOnly, setLeftOnly] = useState(false);
  const [busy, setBusy] = useState(false);
  /** Numbers still being saved; finishing waits for them. */
  const saving = useRef(new Set<Promise<boolean>>());

  const counted = new Map(count.stock_count_lines.map((l) => [keyOf(l), l]));
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = lines.filter((l) => {
    const text = [l.product.name, l.option?.variant_name, l.product.sku, l.option?.sku].join(" ").toLowerCase();
    return (!leftOnly || !counted.has(l.key)) && words.every((w) => text.includes(w));
  });
  const left = lines.filter((l) => !counted.has(l.key)).length;
  const result = countResult(count.stock_count_lines);

  const save = (l: StockLine, value: number | null) => {
    const job = saveCountLine(count.id, l, value).then(async ({ error }) => {
      if (error) toast({ title: `${l.product.name} is not saved`, description: error, variant: "destructive" });
      await refresh();
      return !error;
    }).finally(() => saving.current.delete(job));
    saving.current.add(job);
    return job;
  };

  const leftNow = useRef(left);
  leftNow.current = left;

  const finish = async () => {
    // On an iPhone a tap on a button does not leave the box, and the last number would be missed.
    (document.activeElement as HTMLElement | null)?.blur();
    setBusy(true);
    if ((await Promise.all([...saving.current])).includes(false)) return setBusy(false);
    if (leftNow.current && !window.confirm(`${leftNow.current} not counted. They stay as they are. Finish the count?`)) return setBusy(false);
    const { data, error } = await finishCount(count.id);
    setBusy(false);
    if (error) return void toast({ title: "The stock is not corrected", description: error, variant: "destructive" });
    toast({ title: data ? `${data} corrected in ${branch}` : `Everything matches in ${branch}` });
    onClose();
    void refresh();
    void refreshStock();
  };
  const cancel = async () => {
    if (!window.confirm("Throw this count away? The stock stays as it is.")) return;
    setBusy(true);
    const { error } = await cancelCount(count.id);
    setBusy(false);
    if (error) return void toast({ title: "Not cancelled", description: error, variant: "destructive" });
    onClose();
    void refresh();
  };

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="font-serif text-xl font-semibold">Count: {count.title}</h2>
          <p className="text-sm text-muted-foreground">{branch}. Write what is on the shelf, 0 when there is none. You can keep selling while you count.</p>
        </div>
        <Button variant="outline" size="sm" onClick={onClose}>Pause</Button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-1 basis-48">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input aria-label="Find a product" placeholder="Find a product" value={search} onChange={(e) => setSearch(e.target.value)} className="pl-10" />
        </div>
        <ChipButton on={leftOnly} onClick={() => setLeftOnly(!leftOnly)}>Not counted {left}</ChipButton>
      </div>
      {shown.length === 0 ? (
        <p className="rounded-lg border bg-card py-12 text-center text-muted-foreground">{lines.length ? "Nothing here." : "There are no products in this category."}</p>
      ) : (
        <ul className="divide-y rounded-lg border bg-card">
          {shown.map((l) => (
            <li key={l.key} className="flex items-center gap-3 px-3 py-2.5">
              <ProductThumb src={visibleImages(l.product)[0]} alt={l.product.name} className="h-11 w-11" />
              <span className="min-w-0 flex-1 text-sm">
                <span className="block font-medium leading-snug">{l.product.name}</span>
                {l.option && <span className="block text-xs text-muted-foreground">{l.option.variant_name}</span>}
              </span>
              <CountBox label={`Counted ${[l.product.name, l.option?.variant_name].filter(Boolean).join(", ")}`} saved={counted.get(l.key)?.counted ?? null} onSave={(n) => save(l, n)} />
            </li>
          ))}
        </ul>
      )}
      {result.counted > 0 && (
        <section aria-label="Result" className="space-y-2">
          <h3 className="text-sm font-semibold">Result</h3>
          <Differences lines={count.stock_count_lines} />
        </section>
      )}
      <Button className="h-12 w-full" disabled={busy || !result.counted} onClick={finish}>{result.differences ? "Correct the stock" : "Finish the count"}</Button>
      <p className="text-center text-xs text-muted-foreground">The history keeps who counted and when.</p>
      <Button variant="ghost" className="w-full text-muted-foreground" disabled={busy} onClick={cancel}>Throw this count away</Button>
    </div>
  );
}

/** Empty means not counted, which is not the same as 0. Saves when the person leaves the box, or the box leaves the page. */
function CountBox({ saved, label, onSave }: { saved: number | null; label: string; onSave: (n: number | null) => Promise<boolean> }) {
  const asText = saved === null ? "" : String(saved);
  const [text, setText] = useState(asText);
  const editing = useRef(false);
  /** The last number the database has, or is being given. */
  const sent = useRef(asText);
  const leave = async () => {
    editing.current = false;
    if (text === sent.current) return;
    const before = sent.current;
    sent.current = text;
    const ok = await onSave(text === "" ? null : Number(text));
    if (!ok && sent.current === text) {
      sent.current = before;
      if (!editing.current) setText(before);
    }
  };
  // Somebody else counting the same shelf fills in boxes too.
  useEffect(() => {
    if (editing.current) return;
    sent.current = asText;
    setText(asText);
  }, [asText]);
  const leaveNow = useRef(leave);
  leaveNow.current = leave;
  useEffect(() => () => void leaveNow.current(), []);
  return (
    <div className="flex items-center gap-2">
      <Check className={cn("h-4 w-4 text-green-700", (saved === null || text !== asText) && "invisible")} aria-hidden />
      <Input inputMode="numeric" pattern="[0-9]*" autoComplete="off" aria-label={label} value={text} className="h-11 w-20 text-center text-base font-semibold tabular-nums"
        onFocus={(e) => { editing.current = true; e.target.select(); }} onBlur={leave}
        onChange={(e) => setText(e.target.value.replace(/\D/g, "").slice(0, 6))} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />
    </div>
  );
}

/** "4 of 5 match", and each one that does not. */
export function Differences({ lines }: { lines: CountLine[] }) {
  const { counted, matching, differences } = countResult(lines);
  const different = lines.filter((l) => l.counted !== l.system_quantity).sort((a, b) => (a.counted - a.system_quantity) - (b.counted - b.system_quantity));
  return (
    <div className="rounded-lg border bg-card text-sm">
      <p className="px-4 py-3">{matching} of {counted} match. {differences > 0 && <b>{differences} difference{differences === 1 ? "" : "s"}.</b>}</p>
      {differences > 0 && (
        <ul className="divide-y border-t">
          {different.map((l) => {
            const change = l.counted - l.system_quantity;
            return (
              <li key={keyOf(l)} className="flex items-center gap-3 px-4 py-2.5">
                <span className="min-w-0 flex-1"><span className="block font-medium">{lineName(l)}</span><span className="block text-xs text-muted-foreground">System {l.system_quantity}, counted {l.counted}</span></span>
                <span className={cn("font-semibold tabular-nums", change < 0 ? "text-destructive" : "text-green-800")}>{change > 0 ? "+" : "−"}{Math.abs(change)}</span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

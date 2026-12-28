import { cn } from "@/lib/utils";
import { movementDelta } from "@/lib/inventoryLedger";
import { moveLabel, moveNote, type StockMove } from "@/lib/stock";

const when = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Kigali", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

/** One line of the stock history. `item` names the product where the list mixes products. */
export function MoveRow({ move, item, person, where }: { move: StockMove; item?: string; person: string | null; where?: string | null }) {
  const change = movementDelta(move);
  const note = moveNote(move);
  return (
    <li className="flex items-start gap-3 py-2.5 text-sm">
      <span className={cn("w-12 shrink-0 text-right text-base font-semibold tabular-nums", change < 0 ? "text-destructive" : "text-green-800")}>
        {change > 0 ? "+" : change < 0 ? "−" : ""}{Math.abs(change)}
      </span>
      <span className="min-w-0 flex-1">
        {item && <span className="block font-medium">{item}</span>}
        <span className="block">{moveLabel(move)}{note && <span className="text-muted-foreground"> · {note}</span>}</span>
        <span className="block text-xs text-muted-foreground">{[person ?? "Person not recorded", where, when.format(new Date(move.created_at))].filter(Boolean).join(" · ")}</span>
      </span>
      <span className="shrink-0 whitespace-nowrap text-xs tabular-nums text-muted-foreground">{move.previous_stock} → {move.new_stock}</span>
    </li>
  );
}

import { format } from "date-fns";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { endsSoon, mustSend, stateOf, type EGift } from "@/lib/eGift";
import { methodLabel } from "@/lib/pos";
import { formatInt } from "@/lib/reportAggregations";
import { EGiftStateTag } from "./EGiftState";

interface Props { rows: EGift[]; now: Date; onOpen: (g: EGift) => void; onDecide?: (g: EGift) => void; onSend?: (g: EGift) => void; onMoreTime?: (g: EGift) => void }

export function EGiftList({ rows, now, onOpen, onDecide, onSend, onMoreTime }: Props) {
  const paid = (g: EGift) => g.payment_approved;
  const waits = (g: EGift) => stateOf(g, now) === "waiting";
  const name = (g: EGift) => (
    <button type="button" className="block max-w-full text-left" onClick={() => onOpen(g)}>
      <span className="block truncate font-medium underline-offset-4 hover:underline">
        {paid(g) && g.code ? <span className="font-mono tracking-wider">{g.code}</span> : `${formatInt(g.amount)} RWF`}
      </span>
      <span className="block truncate text-xs text-muted-foreground">From {g.buyer_name}{waits(g) && `, ${methodLabel(g.payment_method)}`}</span>
    </button>
  );
  const left = (g: EGift) => paid(g) && <><b className="font-semibold">{formatInt(g.balance)}</b> of {formatInt(g.amount)}</>;
  const until = (g: EGift) => (paid(g) ? format(new Date(g.expires_at), "d MMM yyyy") : "");
  const action = (g: EGift) => {
    switch (stateOf(g, now)) {
      case "waiting": return onDecide && <Button size="sm" onClick={() => onDecide(g)}>Check payment</Button>;
      case "usable": return onSend && (
        <Button size="sm" variant={mustSend(g, now) ? "default" : "outline"} onClick={() => onSend(g)}>{!endsSoon(g, now) ? "Send" : g.reminded_at ? "Remind again" : "Remind"}</Button>
      );
      case "ended": return onMoreTime && <Button size="sm" variant="ghost" onClick={() => onMoreTime(g)}>Give more time</Button>;
      default: return null;
    }
  };
  return (
    <>
      {/* Computer */}
      <div className="hidden rounded-lg border bg-card md:block">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Card</TableHead><TableHead>For</TableHead><TableHead>Left to spend</TableHead><TableHead />
              <TableHead className="hidden 2xl:table-cell">Bought</TableHead><TableHead>Use before</TableHead><TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((g) => (
              <TableRow key={g.id}>
                <TableCell className="max-w-[16rem]">{name(g)}</TableCell>
                <TableCell className="max-w-[12rem] truncate">{g.recipient_name}</TableCell>
                <TableCell className="whitespace-nowrap tabular-nums">{left(g)}</TableCell>
                <TableCell><EGiftStateTag card={g} now={now} /></TableCell>
                <TableCell className="hidden whitespace-nowrap text-muted-foreground 2xl:table-cell">{format(new Date(g.created_at), "d MMM yyyy")}</TableCell>
                <TableCell className="whitespace-nowrap">{until(g)}</TableCell>
                <TableCell className="text-right">{action(g)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      {/* Phone */}
      <ul className="space-y-2 md:hidden">
        {rows.map((g) => (
          <li key={g.id} className="rounded-lg border bg-card p-3 text-sm">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">{name(g)}</div>
              <div className="shrink-0 space-y-1 text-right"><p className="tabular-nums">{left(g)}</p><EGiftStateTag card={g} now={now} /></div>
            </div>
            <div className="mt-2 flex items-center justify-between gap-2">
              <span className="min-w-0 truncate text-xs text-muted-foreground">For {g.recipient_name}{paid(g) && `, until ${until(g)}`}</span>{action(g)}
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}

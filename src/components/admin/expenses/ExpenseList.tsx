import { format, parseISO } from "date-fns";
import { Paperclip, Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { isStockPayment, type Expense } from "@/lib/expenses";
import { methodLabel } from "@/lib/pos";
import { formatInt } from "@/lib/reportAggregations";

interface Props {
  rows: Expense[];
  /** False until the database update has been run. */
  full: boolean;
  branchName: (id: string) => string;
  names: Record<string, string>;
  selected: Set<string>;
  onSelected: (s: Set<string>) => void;
  onOpen: (e: Expense) => void;
}

const dayLabel = (date: string) => format(parseISO(date), "d MMM yyyy");
const title = (e: Expense) => e.description || e.paid_to || e.category;
const Category = ({ e }: { e: Expense }) =>
  isStockPayment(e) ? <span className="whitespace-nowrap rounded bg-sky-100 px-1.5 py-0.5 text-xs font-medium text-sky-900">{e.shipment_id ? "Shipment" : e.category}</span> : <>{e.category}</>;
const Receipt = ({ e }: { e: Expense }) => e.receipt_url ? (
  <a href={e.receipt_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-primary underline-offset-2 hover:underline"><Paperclip className="h-3.5 w-3.5" /> Open</a>
) : <span className="whitespace-nowrap rounded bg-amber-100 px-1.5 py-0.5 text-xs font-medium text-amber-900">No receipt</span>;

export function ExpenseList({ rows, full, branchName, names, selected, onSelected, onOpen }: Props) {
  const toggle = (id: string, on: boolean) => {
    const next = new Set(selected);
    if (on) next.add(id); else next.delete(id);
    onSelected(next);
  };
  const branch = (e: Expense) => (e.location_id ? branchName(e.location_id) : "All branches");
  const author = (e: Expense) => (e.created_by && names[e.created_by]) || "";
  const days = [...new Set(rows.map((e) => e.expense_date))];
  return (
    <>
      {/* Computer */}
      <div className="hidden rounded-lg border bg-card md:block">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-10">
                <Checkbox aria-label="Select all shown" checked={rows.length > 0 && rows.every((e) => selected.has(e.id))}
                  onCheckedChange={(c) => onSelected(c ? new Set(rows.map((e) => e.id)) : new Set())} />
              </TableHead>
              <TableHead>Date</TableHead><TableHead>What</TableHead><TableHead>Category</TableHead><TableHead>Branch</TableHead>
              {full && <TableHead>Paid with</TableHead>}
              <TableHead>Added by</TableHead><TableHead>Receipt</TableHead><TableHead className="text-right">Amount</TableHead><TableHead className="w-12" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((e) => (
              <TableRow key={e.id}>
                <TableCell><Checkbox aria-label={`Select ${title(e)}`} checked={selected.has(e.id)} onCheckedChange={(c) => toggle(e.id, !!c)} /></TableCell>
                <TableCell className="whitespace-nowrap">{dayLabel(e.expense_date)}</TableCell>
                <TableCell className="max-w-[16rem]">
                  <span className="block truncate font-medium" title={title(e)}>{title(e)}</span>
                  {e.description && e.paid_to && <span className="block truncate text-xs text-muted-foreground">{e.paid_to}</span>}
                </TableCell>
                <TableCell><Category e={e} /></TableCell>
                <TableCell>{branch(e)}</TableCell>
                {full && <TableCell className="whitespace-nowrap">{methodLabel(e.payment_method) || <span className="text-muted-foreground">Not noted</span>}</TableCell>}
                <TableCell>{author(e) || <span className="text-muted-foreground">Not known</span>}</TableCell>
                <TableCell><Receipt e={e} /></TableCell>
                <TableCell className="text-right font-semibold tabular-nums">{formatInt(e.amount)}</TableCell>
                <TableCell><Button variant="ghost" size="icon" className="h-8 w-8" aria-label={`Change ${title(e)}`} onClick={() => onOpen(e)}><Pencil className="h-3.5 w-3.5" /></Button></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      {/* Phone */}
      <div className="space-y-4 md:hidden">
        {days.map((date) => (
          <section key={date} aria-label={dayLabel(date)}>
            <h3 className="mb-1.5 text-sm font-medium text-muted-foreground">{dayLabel(date)}</h3>
            <ul className="divide-y rounded-lg border bg-card">
              {rows.filter((e) => e.expense_date === date).map((e) => (
                <li key={e.id} className="flex items-start gap-3 p-3 text-sm">
                  <button type="button" className="min-w-0 flex-1 text-left" onClick={() => onOpen(e)}>
                    <span className="block truncate font-medium">{title(e)}</span>
                    <span className="block text-xs text-muted-foreground">
                      {[!isStockPayment(e) && e.category, e.description && e.paid_to, methodLabel(e.payment_method), branch(e), author(e)].filter(Boolean).join(" · ")}
                    </span>
                    {isStockPayment(e) && <Category e={e} />}
                  </button>
                  <div className="shrink-0 space-y-1 text-right">
                    <p className="font-semibold tabular-nums">{formatInt(e.amount)}</p>
                    <Receipt e={e} />
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </>
  );
}

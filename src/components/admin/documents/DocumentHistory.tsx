import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import { Ask } from "@/components/admin/orders/Ask";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/contexts/AuthContext";
import { loadDocChanges, removeDocumentPayment, type Doc, type DocPayment } from "@/lib/documents";
import { methodLabel } from "@/lib/pos";
import { formatInt, formatRWF } from "@/lib/reportAggregations";

const FIELD: Record<string, string> = {
  total: "Total", subtotal: "Subtotal", discount: "Discount", delivery_fee: "Delivery", vat_mode: "VAT", tax_rate: "VAT rate", due_date: "Last day", deposit: "Deposit", notes: "Notes", products: "Products",
  private_note: "Private note", client_name: "Customer", client_phone: "Phone", client_email: "Email", client_address: "Address", client_tin: "Customer's TIN", ebm_number: "EBM number",
};
const STATUS: Record<string, string> = { draft: "Changed, to be sent again", sent: "Sent", paid: "Paid", accepted: "Marked as accepted", declined: "Marked as refused", cancelled: "Cancelled" };
const VAT: Record<string, string> = { added: "added to subtotal", included: "already in prices", none: "no VAT" };

function said(field: string, value: string | null) {
  if (!value) return "empty";
  if (["total", "subtotal", "discount", "delivery_fee", "deposit"].includes(field)) return formatInt(Number(value));
  if (field === "due_date") return format(parseISO(value), "d MMM yyyy");
  return field === "vat_mode" ? VAT[value] ?? value : field === "tax_rate" ? `${Number(value)}%` : value;
}

interface Step { key: string; at: string; title: string; detail?: string; payment?: DocPayment }

export function DocumentHistory({ doc, names, onChanged }: { doc: Doc; names: Record<string, string>; onChanged: () => void }) {
  const { isAdmin } = useAuth();
  const [removing, setRemoving] = useState<DocPayment | null>(null);
  const [reason, setReason] = useState("");
  const changes = useQuery({ queryKey: ["document-changes", doc.id, doc.updated_at], queryFn: () => loadDocChanges(doc.id) });
  const by = (id: string | null | undefined) => (id ? ` by ${names[id] ?? "a former colleague"}` : "");
  const steps: Step[] = [
    { key: "made", at: doc.created_at, title: `Made${by(doc.created_by)}` },
    ...(doc.document_links?.first_opened_at ? [{ key: "opened", at: doc.document_links.first_opened_at, title: "Opened by the customer" }] : []),
    ...(changes.data ?? []).filter((c) => c.field_name !== "cancellation_reason").map((c) => (c.field_name === "message"
      ? { key: c.id, at: c.created_at, title: `${c.old_value === "reminder" ? "Reminder" : "Document"} ${c.new_value === "email" ? "emailed" : "opened in WhatsApp"}${by(c.changed_by)}` }
      : c.field_name === "status" && c.new_value === "accepted" && !c.changed_by ? { key: c.id, at: c.created_at, title: "Accepted by the customer on the private link" }
      : c.field_name === "status"
      ? { key: c.id, at: c.created_at, title: `${STATUS[c.new_value ?? ""] ?? c.new_value}${by(c.changed_by)}`, detail: c.new_value === "cancelled" ? doc.cancellation_reason ?? "" : "" }
      : { key: c.id, at: c.created_at, title: `${FIELD[c.field_name] ?? c.field_name} changed${by(c.changed_by)}`, detail: `${said(c.field_name, c.old_value)} to ${said(c.field_name, c.new_value)}` })),
    ...(doc.invoice_payments ?? []).flatMap((p): Step[] => [
      { key: p.id, at: p.created_at, title: `Money received${by(p.received_by)}`, detail: [methodLabel(p.payment_method), p.reference].filter(Boolean).join(", "), payment: p },
      ...(p.removed_at ? [{ key: `${p.id}-gone`, at: p.removed_at, title: `Payment of ${formatInt(Number(p.amount))} ${p.remove_reason?.startsWith("Moved to sale") ? "moved to the sale" : "removed"}${by(p.removed_by)}`, detail: p.remove_reason ?? "" }] : []),
    ]),
  ].sort((a, b) => a.at.localeCompare(b.at));
  return (
    <section>
      <h3 className="mb-2 font-sans text-sm font-medium">What happened</h3>
      {changes.isError && <p role="alert" className="mb-2 text-sm text-destructive">The changes could not be loaded.</p>}
      <ul className="rounded-lg border px-3">
        {steps.map((s) => (
          <li key={s.key} className="flex items-start justify-between gap-3 border-b py-2.5 text-sm last:border-0">
            <div className="min-w-0">
              <p className="font-medium">{s.title}</p>
              <p className="line-clamp-3 break-words text-xs text-muted-foreground">{[format(new Date(s.at), "d MMM yyyy, HH:mm"), s.detail].filter(Boolean).join(". ")}</p>
            </div>
            {s.payment && (
              <div className="shrink-0 text-right">
                <p className={s.payment.removed_at ? "tabular-nums line-through" : "font-semibold tabular-nums"}>{formatInt(Number(s.payment.amount))}</p>
                {isAdmin && !s.payment.removed_at && doc.status !== "cancelled" && (
                  <button type="button" className="text-xs underline underline-offset-4" onClick={() => { setReason(""); setRemoving(s.payment!); }}>Remove</button>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
      {removing && (
        <Ask title="Remove this payment?" button="Remove payment" destructive disabled={reason.trim().length < 3} onClose={() => setRemoving(null)}
          detail={`${formatRWF(Number(removing.amount))}, ${methodLabel(removing.payment_method)}. The customer owes this money again. The payment and your reason stay in the history. A day that is already closed does not change.`}
          onSave={async () => { await removeDocumentPayment(removing.id, reason.trim()); setRemoving(null); onChanged(); }}>
          <div className="space-y-2"><Label htmlFor="doc-remove-reason">Why?</Label><Input id="doc-remove-reason" maxLength={300} placeholder="Wrong amount, wrong document…" value={reason} onChange={(e) => setReason(e.target.value)} /></div>
        </Ask>
      )}
    </section>
  );
}

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Download, Pencil, Printer, Send } from "lucide-react";
import { Link } from "react-router-dom";
import { CancellationDialog } from "@/components/admin/CancellationDialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "@/hooks/use-toast";
import { loadPublicSettings, usePublicSettings } from "@/hooks/usePublicSettings";
import { DOC_LABEL, docName, docStage, isOffer, loadDoc, makeOrderDocument, owedOn, setDocumentStatus, type Doc } from "@/lib/documents";
import { documentPaper } from "@/lib/documentPaper";
import { sharePdf } from "@/lib/sharePdf";
import { loadStaffNames } from "@/lib/staffNames";
import { DocumentHistory } from "./DocumentHistory";
import { DocumentPaper } from "./DocumentPaper";
import { documentPdf, pdfName } from "./documentPdf";
import { PrintPaper, printPaper } from "./PrintPaper";

/** One document: what the customer sees, what can be done with it and what happened. */
export function DocumentDialog({ id, canSave, canSell, onClose, onEdit, onMoney, onSend, onSale, onHandOver, onOpen, onChanged }: {
  id: string; canSave: boolean; canSell: boolean; onSale: (d: Doc) => void; onHandOver: (d: Doc) => void; onClose: () => void; onEdit: (d: Doc) => void; onMoney: (d: Doc) => void; onSend: (d: Doc) => void; onOpen: (id: string) => void; onChanged: () => void;
}) {
  const { data: settings } = usePublicSettings();
  const found = useQuery({ queryKey: ["documents", "one", id], queryFn: () => loadDoc(id) });
  const names = useQuery({ queryKey: ["staff-names"], queryFn: loadStaffNames, staleTime: 60_000 });
  const [busy, setBusy] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const doc = found.data;
  const paper = doc && settings ? documentPaper(doc, settings, doc.created_by ? names.data?.[doc.created_by] : null) : null;

  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await work();
    } catch (e) {
      toast({ title: "That did not work", description: (e as { message?: string }).message || "Please check the connection and try again.", variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };
  const mark = (status: "sent" | "accepted" | "declined") => run(async () => { await setDocumentStatus(id, status); onChanged(); });
  const stage = doc && docStage(doc);
  const owed = doc ? owedOn(doc) : 0;
  const became = !!doc && isOffer(doc) && !!doc.order_id;
  const online = doc?.orders?.channel === "online";
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[94vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{doc ? `${DOC_LABEL[doc.document_type]} ${doc.document_number}` : "Document"}</DialogTitle>
          <DialogDescription>{doc ? docName(doc) : found.isError ? "" : "Loading the document…"}</DialogDescription>
        </DialogHeader>
        {found.isError && <div role="alert" className="flex items-center justify-between gap-3 rounded-md border border-destructive/50 p-3 text-sm">The document could not be loaded.<Button size="sm" variant="outline" onClick={() => void found.refetch()}>Try again</Button></div>}
        {doc && paper && (
          <div className="grid min-w-0 gap-4">
            <div className="flex flex-wrap gap-2">
              {canSell && stage === "accepted" && <Button size="sm" onClick={() => onSale(doc)}>Make the invoice</Button>}
              {stage === "goods" && <Button size="sm" onClick={() => onHandOver(doc)}>Hand over goods</Button>}
              {canSave && owed > 0 && !online && <Button size="sm" variant={stage === "send" || stage === "accepted" ? "outline" : "default"} onClick={() => onMoney(doc)}>Money received</Button>}
              {owed > 0 && online && <Button size="sm" variant="outline" asChild><Link to="/admin/orders">Take the money on Orders</Link></Button>}
              {canSave && stage !== "cancelled" && !became && <Button size="sm" variant={stage === "send" ? "default" : "outline"} onClick={() => onSend(doc)}><Send className="mr-1.5 h-4 w-4" /> Send</Button>}
              {canSave && stage === "send" && <Button size="sm" variant="outline" disabled={busy} onClick={() => void mark("sent")}>Mark as sent</Button>}
              {canSave && isOffer(doc) && ["answer", "send"].includes(stage!) && (
                <>
                  <Button size="sm" variant="outline" disabled={busy} onClick={() => void mark("accepted")}>Customer accepted</Button>
                  <Button size="sm" variant="outline" disabled={busy} onClick={() => void mark("declined")}>Customer refused</Button>
                </>
              )}
              <Button size="sm" variant="outline" onClick={() => printPaper(pdfName(paper).replace(/\.pdf$/, ""))}><Printer className="mr-1.5 h-4 w-4" /> Print</Button>
              <Button size="sm" variant="outline" disabled={busy} onClick={() => void run(async () => {
                const latest = await loadPublicSettings();
                const p = latest ? documentPaper(doc, latest, doc.created_by ? names.data?.[doc.created_by] : null) : paper;
                await sharePdf(await documentPdf(p), pdfName(p), `${p.title} ${p.number}`);
              })}><Download className="mr-1.5 h-4 w-4" /> PDF</Button>
              {canSave && stage !== "cancelled" && !became && <Button size="sm" variant="outline" onClick={() => onEdit(doc)}><Pencil className="mr-1.5 h-4 w-4" /> Change</Button>}
              {canSave && doc.order_id && doc.document_type === "receipt" && stage !== "cancelled" && doc.orders?.payment_status !== "refunded" && (
                <Button size="sm" variant="outline" disabled={busy} onClick={() => void run(async () => { const made = await makeOrderDocument(doc.order_id!, "invoice"); onChanged(); onOpen(made); })}>Invoice of this sale</Button>
              )}
              {canSell && doc.document_type === "invoice" && !doc.order_id && stage !== "cancelled" && <Button size="sm" variant="outline" onClick={() => onSale(doc)}>Add to sales and stock</Button>}
              {canSave && stage !== "cancelled" && !became && doc.orders?.payment_status !== "refunded" && <Button size="sm" variant="outline" className="text-destructive" onClick={() => setCancelling(true)}>Cancel</Button>}
            </div>
            {doc.orders && (
              <p className="text-sm text-muted-foreground">{became ? `The customer accepted this, and it became sale #${doc.orders.order_number}.` : `This belongs to ${online ? "order" : "sale"} #${doc.orders.order_number}.`} <Link className="underline underline-offset-4" to={`/admin/orders?order=${doc.order_id}`}>Open the {online ? "order" : "sale"}</Link></p>
            )}
            {doc.private_note && <p className="whitespace-pre-wrap break-words rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950"><b className="font-medium">Private note, not printed.</b> {doc.private_note.replace(/\s*\[catalogue [^\]]+\]/, "")}</p>}
            <DocumentPaper paper={paper} />
            <PrintPaper paper={paper} />
            <DocumentHistory doc={doc} names={names.data ?? {}} onChanged={onChanged} />
          </div>
        )}
        <CancellationDialog
          target={cancelling && doc ? { orderId: doc.order_id, invoiceId: doc.id, reference: doc.document_number, order: doc.orders } : null}
          onOpenChange={setCancelling} onCancelled={() => { setCancelling(false); onChanged(); }} />
      </DialogContent>
    </Dialog>
  );
}

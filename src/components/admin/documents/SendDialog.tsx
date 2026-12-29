import { useState } from "react";
import { Copy, Download, Mail, MessageCircle } from "lucide-react";
import { ChipButton } from "@/components/admin/stock/ChipButton";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/hooks/use-toast";
import type { PublicSettings } from "@/hooks/usePublicSettings";
import { emailDocument } from "@/lib/documentEmail";
import { documentMessage, documentPaper } from "@/lib/documentPaper";
import { docName, docPhone, logDocumentMessage, type Doc } from "@/lib/documents";
import { whatsAppNumber } from "@/lib/purchasing";
import { sharePdf } from "@/lib/sharePdf";
import { documentLink } from "@/lib/sharedDocument";
import { whatsappChatUrl, whatsappShareUrl } from "@/lib/whatsapp";
import { documentPdf, pdfName } from "./documentPdf";

/** Sends a document, or a reminder of it, by WhatsApp or by email. */
export function SendDialog({ doc, reminder, settings, onClose, onSent }: { doc: Doc; reminder: boolean; settings: PublicSettings; onClose: () => void; onSent: () => void }) {
  const link = documentLink(doc);
  const number = whatsAppNumber(docPhone(doc));
  const [way, setWay] = useState<"whatsapp" | "email">(!number && doc.client_email ? "email" : "whatsapp");
  const [text, setText] = useState(() => documentMessage(doc, settings, { link, reminder }));
  const [to, setTo] = useState(doc.client_email ?? "");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  const keep = async (kind: "whatsapp" | "email") => {
    try {
      await logDocumentMessage(doc, kind, reminder);
      onSent();
    } catch (e) {
      toast({ title: "The message is not in the history", description: (e as { message?: string }).message || "Please check the connection.", variant: "destructive" });
    }
  };
  const email = async () => {
    setBusy(true);
    setResult(null);
    try {
      await emailDocument(doc, to.trim(), text, link, reminder);
      setResult({ ok: true, text: `Email sent to ${to.trim()}` });
      await keep("email");
    } catch {
      setResult({ ok: false, text: "The email was not sent. Try again, or use WhatsApp." });
    }
    setBusy(false);
  };
  const share = async () => {
    setBusy(true);
    try {
      const paper = documentPaper(doc, settings);
      await sharePdf(await documentPdf(paper), pdfName(paper), `${paper.title} ${paper.number}`);
    } catch {
      toast({ title: "The PDF was not made", description: "Please try again.", variant: "destructive" });
    }
    setBusy(false);
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link!);
      toast({ title: "Link copied" });
    } catch {
      toast({ title: "The link could not be copied", description: link, variant: "destructive" });
    }
  };
  return (
    <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose(); }}>
      <DialogContent className="max-h-[92vh] max-w-md overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{reminder ? "Remind about" : "Send"} {doc.document_number}</DialogTitle>
          <DialogDescription>{[docName(doc), docPhone(doc)].filter(Boolean).join(", ")}</DialogDescription>
        </DialogHeader>
        <div className="flex gap-2">
          <ChipButton on={way === "whatsapp"} onClick={() => setWay("whatsapp")}>WhatsApp</ChipButton>
          <ChipButton on={way === "email"} onClick={() => setWay("email")}>Email</ChipButton>
        </div>
        {way === "email" && (
          <div className="space-y-1.5"><Label htmlFor="doc-send-to">Email address</Label><Input id="doc-send-to" type="email" maxLength={200} value={to} onChange={(e) => { setTo(e.target.value); setResult(null); }} /></div>
        )}
        <div className="space-y-1.5">
          <Label htmlFor="doc-send-text">Message, change it if you like</Label>
          <Textarea id="doc-send-text" rows={12} value={text} onChange={(e) => setText(e.target.value)} />
        </div>
        {way === "whatsapp" ? (
          <>
            <Button asChild>
              <a href={number ? whatsappChatUrl(number, text) : whatsappShareUrl(text)} target="_blank" rel="noreferrer" onClick={() => void keep("whatsapp")}><MessageCircle className="mr-2 h-4 w-4" /> Open in WhatsApp</a>
            </Button>
            {!number && <p className="text-xs text-muted-foreground">No phone number is written on this document, so you choose the chat in WhatsApp.</p>}
          </>
        ) : (
          <Button disabled={busy || !text.trim() || !/^\S+@\S+\.\S+$/.test(to.trim())} onClick={() => void email()}><Mail className="mr-2 h-4 w-4" /> {busy ? "Sending…" : result?.ok ? "Send again" : "Send email"}</Button>
        )}
        {way === "email" && result && <p role={result.ok ? "status" : "alert"} className={result.ok ? "text-sm text-emerald-700" : "text-sm text-destructive"}>{result.text}</p>}
        <div className="grid grid-cols-2 gap-2">
          <Button variant="outline" size="sm" disabled={busy} className={link ? "" : "col-span-2"} onClick={() => void share()}><Download className="mr-1.5 h-4 w-4" /> PDF file</Button>
          {link && <Button variant="outline" size="sm" onClick={() => void copy()}><Copy className="mr-1.5 h-4 w-4" /> Copy the link</Button>}
        </div>
      </DialogContent>
    </Dialog>
  );
}

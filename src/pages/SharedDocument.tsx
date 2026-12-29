import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, Download, MessageCircle, Printer } from "lucide-react";
import { Link, useParams } from "react-router-dom";
import { DocumentPaper } from "@/components/admin/documents/DocumentPaper";
import { documentPdf, pdfName } from "@/components/admin/documents/documentPdf";
import { PrintPaper, printPaper } from "@/components/admin/documents/PrintPaper";
import { SEO } from "@/components/SEO";
import { Button } from "@/components/ui/button";
import { usePublicSettings } from "@/hooks/usePublicSettings";
import { useShopDetails } from "@/hooks/useShopDetails";
import { DOC_LABEL, isLate, isOffer } from "@/lib/documents";
import { documentPaper } from "@/lib/documentPaper";
import { sharePdf } from "@/lib/sharePdf";
import { acceptSharedDocument, loadSharedDocument } from "@/lib/sharedDocument";
import { whatsappChatUrl } from "@/lib/whatsapp";

/** The document of one customer: /document/<token>. No login needed. */
export default function SharedDocument() {
  const { token = "" } = useParams();
  const { whatsapp } = useShopDetails();
  const settings = usePublicSettings();
  const found = useQuery({ queryKey: ["shared-document", token], queryFn: () => loadSharedDocument(token) });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const doc = found.data && found.data !== "draft" ? found.data : null;
  const paper = doc && settings.data ? documentPaper(doc, settings.data, doc.prepared_by) : null;
  const what = doc ? DOC_LABEL[doc.document_type].toLowerCase() : "document";
  const ended = !!doc && isLate(doc, new Date());

  const run = async (work: () => Promise<unknown>, otherwise: string) => {
    setBusy(true);
    setError("");
    try {
      await work();
    } catch (e) {
      const { code, message } = e as { code?: string; message?: string };
      setError(code === "P0001" && message ? message : otherwise);
    }
    setBusy(false);
  };
  const ask = (
    <Button variant="outline" asChild>
      <a href={whatsappChatUrl(whatsapp, doc ? `Hello DreamNest, I have a question about ${what} ${doc.document_number}.` : "Hello DreamNest, I have a question about my document.")} target="_blank" rel="noreferrer"><MessageCircle className="mr-2 h-4 w-4" /> Ask us on WhatsApp</a>
    </Button>
  );
  const note = (title: string, text: string, more = ask) => (
    <div className="grid justify-items-center gap-4 rounded-lg border bg-card p-8 text-center"><h1 className="font-serif text-xl font-semibold">{title}</h1><p className="text-sm text-muted-foreground">{text}</p>{more}</div>
  );
  return (
    <main className="min-h-screen bg-background px-3 py-6 sm:py-10">
      <SEO title={`Your ${what} | DreamNest`} description="Your DreamNest document" noindex />
      <div className="mx-auto grid max-w-3xl gap-4">
        <Link to="/" className="justify-self-center font-serif text-2xl font-semibold text-primary">DreamNest</Link>
        {found.isError || settings.isError ? note("The document could not be loaded", "Please check your connection and try again.", <Button onClick={() => { void found.refetch(); void settings.refetch(); }}>Try again</Button>)
          : found.data === null ? note("This link does not work", "Please check that you copied the whole link, or ask us for a new one.")
          : found.data === "draft" ? note("We are changing this document", "The new version will be sent to you soon.")
          : !doc || !paper ? <p className="py-20 text-center text-sm text-muted-foreground">Loading your document…</p>
          : (
            <>
              {isOffer(doc) && doc.status === "sent" && !ended && (
                <section className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card p-4">
                  <p className="text-sm">Do you agree with this {what}? Tell us here and we start with it.</p>
                  <Button disabled={busy} onClick={() => void run(async () => { await acceptSharedDocument(token, doc.updated_at); await found.refetch(); }, "Your answer did not arrive. Please check the connection and try again.")}>I accept this {what}</Button>
                </section>
              )}
              {isOffer(doc) && doc.status === "accepted" && <p role="status" className="flex items-center gap-2 rounded-lg border border-emerald-300 bg-emerald-50 p-4 text-sm text-emerald-900"><CheckCircle2 className="h-5 w-5 shrink-0" /> You accepted this {what}. Thank you, we will contact you.</p>}
              {isOffer(doc) && doc.status === "sent" && ended && <p role="status" className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">This {what} has ended. Ask us on WhatsApp and we make you a new one.</p>}
              {error && <p role="alert" className="rounded-lg border border-destructive/50 bg-destructive/5 p-4 text-sm">{error}</p>}
              <DocumentPaper paper={paper} />
              <PrintPaper paper={paper} />
              <div className="flex flex-wrap justify-center gap-2">
                <Button variant="outline" disabled={busy} onClick={() => void run(async () => sharePdf(await documentPdf(paper), pdfName(paper), `${paper.title} ${paper.number}`), "The PDF was not made. Please try again.")}><Download className="mr-2 h-4 w-4" /> Download PDF</Button>
                <Button variant="outline" onClick={() => printPaper(pdfName(paper).replace(/\.pdf$/, ""))}><Printer className="mr-2 h-4 w-4" /> Print</Button>
                {ask}
              </div>
            </>
          )}
      </div>
    </main>
  );
}

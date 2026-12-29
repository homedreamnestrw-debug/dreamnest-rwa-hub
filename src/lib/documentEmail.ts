import { supabase } from "@/integrations/supabase/client";
import { DOC_LABEL, type Doc } from "@/lib/documents";
import { escapeHtml } from "@/lib/escapeHtml";

/** The message as an email. The private link becomes a button. */
export function documentEmailHtml(text: string, link: string | undefined, button: string): string {
  const parts = text.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean).map((p) => {
    if (link && p.includes(link)) {
      return `<p style="margin:24px 0"><a href="${escapeHtml(link)}" style="background:#5f412d;color:#fff;padding:12px 20px;border-radius:6px;text-decoration:none;display:inline-block">${escapeHtml(button)}</a></p>`;
    }
    return `<p>${escapeHtml(p).replace(/\n/g, "<br>")}</p>`;
  });
  return `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;padding:24px;line-height:1.5;color:#2b1d14">${parts.join("")}`
    + '<p style="color:#777;font-size:12px;margin-top:32px">DreamNest, bedding and home decor</p></div>';
}

export async function emailDocument(d: Doc, to: string, text: string, link: string | undefined, reminder: boolean) {
  const what = DOC_LABEL[d.document_type].toLowerCase();
  const { error } = await supabase.functions.invoke("notify-customer", {
    body: { to, subject: `${reminder ? "Reminder: your" : "Your"} DreamNest ${what} ${d.document_number}`, html: documentEmailHtml(text, link, `Open the ${what}`) },
  });
  if (error) throw error;
}

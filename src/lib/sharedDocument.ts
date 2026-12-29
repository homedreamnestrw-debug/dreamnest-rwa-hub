/** The private page where a customer sees one document, without signing in. */
import { supabase } from "@/integrations/supabase/client";
import type { Doc } from "@/lib/documents";
import { SEO_SITE_URL } from "@/lib/seo";

export const documentLink = (d: Doc) => (d.document_links ? `${SEO_SITE_URL}/document/${d.document_links.token}` : undefined);

/** What the database shows to whoever has the link: enough to draw the paper. */
export type SharedDoc = Doc & { prepared_by: string | null };

/** Null when the link is wrong, "draft" while the shop is still changing the document. */
export async function loadSharedDocument(token: string): Promise<SharedDoc | "draft" | null> {
  if (!/^[0-9a-f-]{36}$/i.test(token)) return null;
  // The generated database types do not know this function yet.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (supabase.rpc as any)("get_shared_document", { p_token: token });
  if (error) throw error;
  return data?.status === "draft" ? "draft" : data;
}

export async function acceptSharedDocument(token: string, seen: string) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { error } = await (supabase.rpc as any)("accept_shared_document", { p_token: token, p_seen: seen });
  if (error) throw error;
}

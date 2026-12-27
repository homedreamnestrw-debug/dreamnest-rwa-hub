import { supabase } from "@/integrations/supabase/client";

/**
 * Cost prices and supplier invoice numbers are closed to every signed-in shopper, so the tables
 * refuse them (and `select("*")`). Admin pages read products through these database functions,
 * which answer the team only and leave the costs empty for someone who only sells.
 */
export const adminProducts = <C extends string>(columns: C) => supabase.rpc("get_admin_products_with_costs").select(columns);

type VariantQuery = ReturnType<typeof variantTable>;
const variantTable = (columns: string) => supabase.from("product_variants").select(columns);

/** `refine` adds filters, order or range. Only columns named in `columns` can be used there: the function returns no others. */
export async function adminVariants(columns: string, refine: (query: VariantQuery) => VariantQuery = (q) => q) {
  // The generated types do not know this function yet.
  const viaFunction = (supabase.rpc as any)("get_admin_variants_with_costs").select(columns) as VariantQuery;
  const answer = await refine(viaFunction);
  // Until the database update has been run, the function is missing and the table still answers.
  const result = answer.error?.code === "PGRST202" ? await refine(variantTable(columns)) : answer;
  return { data: result.data as any[] | null, error: result.error };
}

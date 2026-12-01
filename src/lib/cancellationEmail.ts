import { FunctionsHttpError } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";

export async function sendCancellationEmail(target: { orderId?: string | null; invoiceId?: string | null }) {
  const { data, error } = await supabase.functions.invoke("notify-order-cancelled", {
    body: target.orderId ? { orderId: target.orderId } : { invoiceId: target.invoiceId },
  });
  if (error) {
    const details = error instanceof FunctionsHttpError ? await error.context.text() : error.message;
    throw new Error(details || "Manager email failed");
  }
  return (data as { success?: boolean; alreadySent?: boolean } | null)?.success === true;
}

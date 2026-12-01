import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { createClient } from "npm:@supabase/supabase-js@2";
import { SMTPClient } from "npm:emailjs@4.0.3";
import { z } from "npm:zod@3.23.8";

const MANAGER_EMAIL = "sales@dreamnestrw.com";
const BodySchema = z.object({
  orderId: z.string().uuid().optional(),
  invoiceId: z.string().uuid().optional(),
}).refine((v) => !!v.orderId !== !!v.invoiceId, {
  message: "Provide exactly one of orderId or invoiceId",
});

const esc = (value: unknown) => String(value ?? "").replace(/[&<>"']/g, (c) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[c]!));
const rwf = (value: unknown) => `RWF ${Math.round(Number(value) || 0).toLocaleString("en-US")}`;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) return json({ error: "Unauthorized" }, 401);

    const url = Deno.env.get("SUPABASE_URL")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const authClient = createClient(url, anonKey);
    const token = authHeader.replace("Bearer ", "");
    const { data: claims, error: claimsError } = await authClient.auth.getClaims(token);
    const callerId = claims?.claims?.sub as string | undefined;
    if (claimsError || !callerId) return json({ error: "Unauthorized" }, 401);

    const parsed = BodySchema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) return json({ error: parsed.error.flatten().formErrors.join(", ") || "Invalid request" }, 400);

    const sb = createClient(url, serviceKey);
    const [{ data: roleRows }, { data: callerProfile }] = await Promise.all([
      sb.from("user_roles").select("role").eq("user_id", callerId),
      sb.from("profiles").select("assigned_location_id").eq("user_id", callerId).maybeSingle(),
    ]);
    const roles = (roleRows ?? []).map((r) => r.role);
    const isAdmin = roles.includes("admin");
    if (!isAdmin && !roles.includes("staff")) return json({ error: "Forbidden" }, 403);

    const assignedLocation = callerProfile?.assigned_location_id as string | null | undefined;
    const canAccess = (locationId: string | null) => isAdmin || !assignedLocation || !locationId || locationId === assignedLocation;

    let reference = "";
    let orderNumber: number | null = null;
    let documentNumbers: string[] = [];
    let amount = 0;
    let paymentMethod: string | null = null;
    let locationId: string | null = null;
    let reason = "";
    let cancelledBy: string | null = null;
    let cancelledAt: string | null = null;
    let stockText = "Not applicable to this document";
    let orderId: string | null = null;
    let invoiceId: string | null = null;

    if (parsed.data.orderId) {
      orderId = parsed.data.orderId;
      const { data: order, error } = await sb.from("orders").select(
        "id, order_number, status, total, payment_method, channel, payment_approved, stock_reverted, stock_restored_at, location_id, cancellation_reason, cancelled_by, cancelled_at, cancellation_email_sent_at",
      ).eq("id", orderId).maybeSingle();
      if (error || !order) return json({ error: "Order not found" }, 404);
      if (!canAccess(order.location_id)) return json({ error: "Forbidden" }, 403);
      if (order.status !== "cancelled") return json({ error: "Order is not cancelled" }, 409);
      if (order.cancellation_email_sent_at) return json({ success: true, alreadySent: true });

      const { data: claimed } = await sb.from("orders").update({ cancellation_email_sent_at: new Date().toISOString() })
        .eq("id", orderId).is("cancellation_email_sent_at", null).select("id").maybeSingle();
      if (!claimed) return json({ success: true, alreadySent: true });

      reference = `Order #${order.order_number}`;
      orderNumber = order.order_number;
      amount = Number(order.total);
      paymentMethod = order.payment_method;
      locationId = order.location_id;
      reason = order.cancellation_reason || "No reason recorded";
      cancelledBy = order.cancelled_by;
      cancelledAt = order.cancelled_at;
      stockText = order.stock_reverted && (order.channel === "in_store" || order.payment_approved)
        ? "Items returned to branch inventory"
        : order.channel === "online" && !order.payment_approved
          ? "No stock had been deducted"
          : "Stock was not returned";

      const { data: docs } = await sb.from("invoices").select("document_number, document_type")
        .eq("order_id", orderId).order("created_at");
      documentNumbers = (docs ?? []).map((d) => `${d.document_type.toUpperCase()} ${d.document_number}`);
    } else {
      invoiceId = parsed.data.invoiceId!;
      const { data: invoice, error } = await sb.from("invoices").select(
        "id, document_number, document_type, status, total, location_id, cancellation_reason, cancelled_by, cancelled_at, cancellation_email_sent_at, order_id",
      ).eq("id", invoiceId).maybeSingle();
      if (error || !invoice) return json({ error: "Document not found" }, 404);
      if (!canAccess(invoice.location_id)) return json({ error: "Forbidden" }, 403);
      if (invoice.status !== "cancelled") return json({ error: "Document is not cancelled" }, 409);
      if (invoice.order_id) return json({ error: "Use the linked order for this document" }, 400);
      if (invoice.cancellation_email_sent_at) return json({ success: true, alreadySent: true });

      const { data: claimed } = await sb.from("invoices").update({ cancellation_email_sent_at: new Date().toISOString() })
        .eq("id", invoiceId).is("cancellation_email_sent_at", null).select("id").maybeSingle();
      if (!claimed) return json({ success: true, alreadySent: true });

      reference = `${invoice.document_type.toUpperCase()} ${invoice.document_number}`;
      documentNumbers = [reference];
      amount = Number(invoice.total);
      locationId = invoice.location_id;
      reason = invoice.cancellation_reason || "No reason recorded";
      cancelledBy = invoice.cancelled_by;
      cancelledAt = invoice.cancelled_at;
    }

    try {
      const [{ data: location }, { data: staff }, { data: settings }] = await Promise.all([
        locationId ? sb.from("stock_locations").select("name").eq("id", locationId).maybeSingle() : Promise.resolve({ data: null }),
        cancelledBy ? sb.from("profiles").select("full_name").eq("user_id", cancelledBy).maybeSingle() : Promise.resolve({ data: null }),
        sb.from("business_settings").select("smtp_host, smtp_port, smtp_user, email, business_name").limit(1).maybeSingle(),
      ]);
      const password = Deno.env.get("ZOHO_SMTP_PASSWORD");
      if (!password) throw new Error("SMTP password missing");
      const smtpUser = settings?.smtp_user || settings?.email || MANAGER_EMAIL;
      const port = settings?.smtp_port || 465;
      const client = new SMTPClient({
        user: smtpUser,
        password,
        host: settings?.smtp_host || "smtp.zoho.com",
        port,
        ssl: port === 465,
        tls: port === 587,
      });
      const brand = settings?.business_name || "DreamNest";
      const staffName = staff?.full_name || "Staff member";
      const when = cancelledAt ? new Date(cancelledAt).toLocaleString("en-RW", { timeZone: "Africa/Kigali" }) : "Just now";
      const docs = documentNumbers.length ? documentNumbers.join(", ") : "No generated document";
      const subject = `Cancellation alert — ${reference} (${rwf(amount)})`;
      const html = `<!doctype html><html><body style="margin:0;background:#F5F0E8;font-family:Arial,sans-serif">
<div style="max-width:620px;margin:0 auto;background:#fff;padding:28px">
<div style="border-bottom:3px solid #D4AF37;padding-bottom:12px"><h1 style="font-family:Georgia,serif;color:#4A3728;margin:0">${esc(brand)}</h1><p style="color:#7A6A55">Order &amp; document cancellation alert</p></div>
<h2 style="color:#8B2E2E">${esc(reference)} was cancelled</h2>
<table width="100%" cellpadding="8" style="border-collapse:collapse;font-size:14px">
<tr><td style="color:#7A6A55">Order</td><td><b>${orderNumber ? `#${orderNumber}` : "—"}</b></td></tr>
<tr><td style="color:#7A6A55">Documents</td><td>${esc(docs)}</td></tr>
<tr><td style="color:#7A6A55">Amount</td><td><b>${rwf(amount)}</b></td></tr>
<tr><td style="color:#7A6A55">Payment method</td><td>${esc(paymentMethod?.replace(/_/g, " ") || "—")}</td></tr>
<tr><td style="color:#7A6A55">Branch</td><td>${esc(location?.name || "Not assigned")}</td></tr>
<tr><td style="color:#7A6A55">Cancelled by</td><td>${esc(staffName)}</td></tr>
<tr><td style="color:#7A6A55">Date &amp; time</td><td>${esc(when)} (Kigali)</td></tr>
<tr><td style="color:#7A6A55">Inventory</td><td>${esc(stockText)}</td></tr>
</table>
<div style="margin-top:20px;padding:14px;background:#FAF6EE;border-left:4px solid #D4AF37"><b>Cancellation reason</b><p style="white-space:pre-wrap">${esc(reason)}</p></div>
<p style="color:#9A8B75;font-size:11px;margin-top:24px">The cancelled order and documents remain available for preview and audit.</p>
</div></body></html>`;
      const text = `${reference} cancelled\nAmount: ${rwf(amount)}\nBranch: ${location?.name || "Not assigned"}\nCancelled by: ${staffName}\nReason: ${reason}\nInventory: ${stockText}`;
      await client.sendAsync({
        from: `${brand} <${smtpUser}>`,
        to: MANAGER_EMAIL,
        subject,
        text,
        attachment: [{ data: html, alternative: true }],
      } as any);
    } catch (emailError) {
      if (orderId) await sb.from("orders").update({ cancellation_email_sent_at: null }).eq("id", orderId);
      if (invoiceId) await sb.from("invoices").update({ cancellation_email_sent_at: null }).eq("id", invoiceId);
      throw emailError;
    }

    return json({ success: true });
  } catch (error) {
    console.error("Cancellation manager email failed:", error);
    return json({ error: "Failed to send cancellation email" }, 500);
  }
});

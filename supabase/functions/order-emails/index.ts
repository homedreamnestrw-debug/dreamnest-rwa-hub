// Emails for a new online order: one to the shop, one to the customer if they are signed in.
// Started by the database (tg_online_order_emails) with the id of a waiting row in order_emails, { id }.
// Nothing else is taken from the request. A guest can type any address, so guests get no email:
// otherwise anyone could make the shop write to a stranger.
import { createClient } from 'npm:@supabase/supabase-js@2'
import { SMTPClient } from 'npm:emailjs@4.0.3'
import { customerEmail, shopEmail, type Buyer, type OrderForEmail } from '../_shared/orderEmail.ts'

const SHOP_MAILBOX = 'sales@dreamnestrw.com'
const json = (body: unknown, status: number) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
const connect = () => createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
type Db = ReturnType<typeof connect>

async function buyerOf(db: Db, order: { customer_id: string | null; guest_name: string | null; guest_phone: string | null; guest_email: string | null }): Promise<Buyer> {
  if (!order.customer_id) return { name: order.guest_name, phone: order.guest_phone, email: order.guest_email, hasAccount: false }
  const [{ data: account }, { data: profile }] = await Promise.all([
    db.auth.admin.getUserById(order.customer_id),
    db.from('profiles').select('full_name, phone').eq('user_id', order.customer_id).maybeSingle(),
  ])
  // Only an address the customer has proven to be theirs.
  const email = account?.user?.email_confirmed_at ? account.user.email ?? null : null
  // What was typed for this order comes first: it can be for someone else.
  return { name: order.guest_name || profile?.full_name || null, phone: order.guest_phone || profile?.phone || null, email, hasAccount: true }
}

async function send(db: Db, orderId: string) {
  const [{ data: order, error }, { data: settings }] = await Promise.all([
    db.from('orders').select(`order_number, subtotal, delivery_fee, discount_amount, total, payment_method, delivery_method, shipping_address, shipping_city, notes,
      customer_id, guest_name, guest_phone, guest_email, order_items(quantity, total, products(name), product_variants(variant_name))`).eq('id', orderId).single(),
    db.from('business_settings').select('smtp_host, smtp_port, smtp_user, email, phone, business_name').limit(1).maybeSingle(),
  ])
  if (error) throw new Error(`The order could not be read: ${error.message}`)
  const password = Deno.env.get('ZOHO_SMTP_PASSWORD')
  if (!password) throw new Error('The mailbox password is missing')

  // deno-lint-ignore no-explicit-any
  const saved = order as any
  const mail: OrderForEmail = {
    ...saved,
    // deno-lint-ignore no-explicit-any
    items: saved.order_items.map((i: any) => ({ name: i.products?.name ?? 'Product', option: i.product_variants?.variant_name ?? null, quantity: i.quantity, total: i.total })),
  }
  const buyer = await buyerOf(db, saved)
  const user = settings?.smtp_user || settings?.email || SHOP_MAILBOX
  const port = settings?.smtp_port || 465
  const shop = { name: settings?.business_name || 'DreamNest', phone: settings?.phone ?? null }
  const mailbox = new SMTPClient({ user, password, host: settings?.smtp_host || 'smtp.zoho.com', port, ssl: port === 465, tls: port === 587 })

  const mails = [{ who: 'shop', to: settings?.email || SHOP_MAILBOX, ...shopEmail(mail, buyer) }]
  if (buyer.hasAccount && buyer.email) mails.push({ who: 'customer', to: buyer.email, ...customerEmail(mail, buyer, shop) })
  const failed: string[] = []
  for (const { who, to, subject, html } of mails) {
    try {
      // deno-lint-ignore no-explicit-any
      await mailbox.sendAsync({ from: `${shop.name} <${user}>`, to, subject, text: subject, attachment: [{ data: html, alternative: true }] } as any)
    } catch (err) {
      failed.push(`${who}: ${err instanceof Error ? err.message : err}`)
    }
  }
  if (failed.length) throw new Error(failed.join('; '))
}

async function work(db: Db, row: { id: string; order_id: string }) {
  let result: { status: string; detail?: string } = { status: 'sent' }
  try {
    await send(db, row.order_id)
  } catch (err) {
    console.error('order-emails', row.order_id, err)
    result = { status: 'failed', detail: err instanceof Error ? err.message : String(err) }
  }
  const { error } = await db.from('order_emails').update(result).eq('id', row.id)
  if (error) console.error('order-emails result not saved', error)
}

Deno.serve(async (req) => {
  const { id } = await req.json().catch(() => ({}))
  if (typeof id !== 'string') return json({ error: 'Unauthorized' }, 401)
  const db = connect()
  const { data } = await db.from('order_emails').update({ status: 'sending' })
    .eq('id', id).eq('status', 'asked').gt('created_at', new Date(Date.now() - 600_000).toISOString())
    .select('id, order_id').maybeSingle()
  if (!data) return json({ error: 'Unauthorized' }, 401)

  // The database does not wait for an answer, so the work goes on after it.
  const working = work(db, data)
  const runtime = (globalThis as { EdgeRuntime?: { waitUntil(p: Promise<void>): void } }).EdgeRuntime
  if (runtime) runtime.waitUntil(working)
  else await working
  return json({ ok: true }, 202)
})

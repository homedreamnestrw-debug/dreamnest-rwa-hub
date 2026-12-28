// The two emails for a new online order. Built from the saved order only.
export interface OrderForEmail {
  order_number: number; subtotal: number; delivery_fee: number; discount_amount: number; total: number
  payment_method: string | null; delivery_method: string | null
  shipping_address: string | null; shipping_city: string | null; notes: string | null
  items: { name: string; option: string | null; quantity: number; total: number }[]
}
export interface Buyer { name: string | null; phone: string | null; email: string | null; hasAccount: boolean }
export interface Shop { name: string; phone: string | null }

const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!))
const rwf = (n: number) => `Rwf ${Math.round(n).toLocaleString('en-US')}`
const line = (label: string, value: string | null | undefined) => (value ? `<p><strong>${label}:</strong> ${esc(value)}</p>` : '')
const rule = '<hr style="border:none;border-top:1px solid #eee;margin:16px 0">'
const page = (body: string) => `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;padding:24px">${body}</div>`

const PAYMENTS: Record<string, string> = { mtn_momo: 'Mobile money', cash: 'Cash on delivery', voucher: 'eGift Card' }

function parts(o: OrderForEmail) {
  const pickup = o.delivery_method === 'pickup'
  return {
    items: `<p style="font-size:14px">${o.items.map((i) => `${esc(i.name)}${i.option ? ` (${esc(i.option)})` : ''} × ${i.quantity}: ${rwf(i.total)}`).join('<br>')}</p>`,
    sums: (o.delivery_fee > 0 || o.discount_amount > 0 ? line('Subtotal', rwf(o.subtotal)) : '')
      + (o.delivery_fee > 0 ? line('Delivery', rwf(o.delivery_fee)) : '')
      + (o.discount_amount > 0 ? line('eGift Card', `-${rwf(o.discount_amount)}`) : '')
      + `<p style="font-size:18px"><strong>Total: ${rwf(o.total)}</strong></p>`,
    payment: line('Payment', PAYMENTS[o.payment_method ?? ''] ?? o.payment_method),
    place: pickup ? line('Pickup', 'At our store') : line('Delivery to', [o.shipping_address, o.shipping_city].filter(Boolean).join(', ')),
  }
}

export function shopEmail(o: OrderForEmail, buyer: Buyer) {
  const p = parts(o)
  return {
    subject: `New online order #${o.order_number}: ${rwf(o.total)}`,
    html: page(`<h2 style="color:#5c4033">New online order #${o.order_number}</h2>`
      + line('Customer', buyer.name ?? 'No name given') + line(buyer.hasAccount ? 'Phone in their account' : 'Phone', buyer.phone) + line('Email', buyer.email)
      + p.place + p.payment + line('Notes', o.notes) + rule + p.items + rule + p.sums
      + '<p style="color:#777;font-size:12px;margin-top:24px">Check the payment in Payment Approvals before sending the order.</p>'),
  }
}

export function customerEmail(o: OrderForEmail, buyer: Buyer, shop: Shop) {
  const p = parts(o)
  return {
    subject: `We received your order #${o.order_number} | ${shop.name}`,
    html: page('<h2 style="color:#5c4033">Thank you for your order</h2>'
      + `<p>Dear ${esc(buyer.name ?? 'customer')},</p><p>We received your order <strong>#${o.order_number}</strong> and are checking it. We will email you again when your payment is confirmed.</p>`
      + rule + p.items + rule + p.sums + p.payment + p.place
      + `<p style="margin-top:24px">Questions? Reply to this email${shop.phone ? ` or call us on <strong>${esc(shop.phone)}</strong>` : ''}.</p>`
      + `<p style="color:#777;font-size:12px;margin-top:32px">${esc(shop.name)}</p>`),
  }
}

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

import { createClient } from 'npm:@supabase/supabase-js@2'
import { SMTPClient } from 'npm:emailjs@4.0.3'
import { buildVoucherPdf } from '../_shared/voucherPdf.ts'

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY')!
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!

    const reply = (body: unknown, status = 200) =>
      new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
    const supabase = createClient(supabaseUrl, serviceKey)
    const { voucher_code, voucher_id, type, only } = await req.json()

    // "purchased": called by the buyer's page, who is often a guest. It only tells the shop, once for each new card.
    // Nothing goes to an address that a visitor typed: otherwise anyone could make the shop write to a stranger.
    // Its voucher_id is the private key that the buyer's page made, not the id of the card.
    // "approved": only for admins, after they have seen the payment. It goes to the buyer and the recipient,
    // or with only: "buyer" / "recipient" again to one of them. Each result is kept in egift_events.
    let voucher: any = null
    let sender: string | null = null
    if (type === 'purchased') {
      if (typeof voucher_id !== 'string') return reply({ error: 'voucher_id required' }, 400)
      const { data } = await supabase.from('gift_vouchers').update({ purchase_emailed_at: new Date().toISOString() })
        .eq('view_key', voucher_id).eq('status', 'pending').is('purchase_emailed_at', null)
        .gt('created_at', new Date(Date.now() - 600_000).toISOString()).select('*').maybeSingle()
      if (!data) return reply({ sent: [], failed: [] })
      voucher = data
    } else if (type === 'approved') {
      const authHeader = req.headers.get('Authorization') ?? ''
      const { data: caller } = await createClient(supabaseUrl, supabaseAnonKey, { global: { headers: { Authorization: authHeader } } })
        .auth.getClaims(authHeader.replace('Bearer ', ''))
      if (!caller?.claims?.sub) return reply({ error: 'Unauthorized' }, 401)
      const { data: role } = await supabase.from('user_roles').select('role').eq('user_id', caller.claims.sub).eq('role', 'admin').maybeSingle()
      if (!role) return reply({ error: 'Forbidden' }, 403)
      sender = caller.claims.sub as string
      const { data } = await supabase.from('gift_vouchers').select('*').eq('code', voucher_code ?? '').eq('payment_approved', true).maybeSingle()
      if (!data) return reply({ error: 'eGift Card not found' }, 404)
      voucher = data
    } else return reply({ error: 'Unknown type' }, 400)

    // Fetch business settings for SMTP and branding
    const { data: settingsArr } = await supabase.rpc('get_public_business_settings')
    const biz = settingsArr?.[0]

    const { data: smtpSettings } = await supabase
      .from('business_settings')
      .select('smtp_host, smtp_port, smtp_user, email, business_name')
      .limit(1)
      .single()

    const smtpHost = smtpSettings?.smtp_host || 'smtp.zoho.com'
    const smtpPort = smtpSettings?.smtp_port || 465
    const smtpUser = smtpSettings?.smtp_user || smtpSettings?.email || 'sales@dreamnestrw.com'
    const smtpPassword = Deno.env.get('ZOHO_SMTP_PASSWORD')

    if (!smtpPassword) {
      throw new Error('ZOHO_SMTP_PASSWORD is not configured')
    }

    const fromName = smtpSettings?.business_name || 'DreamNest'
    const fromEmail = smtpUser
    const shopEmail = smtpSettings?.email || 'sales@dreamnestrw.com'

    const client = new SMTPClient({
      user: smtpUser,
      password: smtpPassword,
      host: smtpHost,
      port: smtpPort,
      ssl: smtpPort === 465,
      tls: smtpPort === 587,
    })

    // Generate PDF
    const pdfBase64 = buildVoucherPdf(voucher, biz)

    const formatPrice = (n: number) =>
      new Intl.NumberFormat('en-RW', { style: 'currency', currency: 'RWF', minimumFractionDigits: 0 }).format(n)

    const expiresDate = new Date(voucher.expires_at).toLocaleDateString('en-US', {
      year: 'numeric', month: 'long', day: 'numeric',
    })

    const emails: Array<{ who: string; to: string; subject: string; html: string }> = []

    if (type === 'purchased') {
      // 1. Email to SHOP (admin notification)
      emails.push({
        who: 'shop', to: shopEmail,
        subject: `🎁 New eGift Card Purchase — ${formatPrice(voucher.amount)}`,
        html: buildShopEmail(voucher, formatPrice, fromName),
      })

    } else if (type === 'approved') {
      // 1. Email to RECIPIENT (voucher delivery)
      if (voucher.recipient_email && only !== 'buyer') {
        emails.push({
          who: 'recipient', to: voucher.recipient_email,
          subject: `🎁 You've Received a ${fromName} eGift Card!`,
          html: buildRecipientEmail(voucher, formatPrice, expiresDate, fromName),
        })
      }

      // 2. Email to BUYER (approval notification)
      if (voucher.buyer_email && only !== 'recipient') {
        emails.push({
          who: 'buyer', to: voucher.buyer_email,
          subject: `Your eGift Card Has Been Activated — ${voucher.code}`,
          html: buildBuyerApprovalEmail(voucher, formatPrice, expiresDate, fromName),
        })
      }

    }

    // Send all emails with PDF attachment
    const pdfBytes = Uint8Array.from(atob(pdfBase64), c => c.charCodeAt(0))
    const pdfBuffer = pdfBytes.buffer

    const sent: string[] = [], failed: string[] = []
    for (const email of emails) {
      try {
        await client.sendAsync({
          from: `${fromName} <${fromEmail}>`,
          to: email.to,
          subject: email.subject,
          attachment: [
            { data: email.html, alternative: true },
            // The shop's email is about a card that is not paid yet, so it has no card in it.
            ...(type === 'approved' ? [{
              data: new Uint8Array(pdfBuffer),
              type: 'application/pdf',
              name: `DreamNest-eGift-${voucher.code}.pdf`,
              encoded: false,
            }] : []),
          ],
        } as any)
        sent.push(email.who)
      } catch (e) {
        failed.push(email.who)
        console.error('Failed to send a voucher email:', (e as Error)?.message ?? 'unknown error')
      }
    }

    if (type === 'approved' && emails.length) {
      const { error } = await supabase.from('egift_events').insert(emails.map(({ who }) => ({
        voucher_id: voucher.id, kind: 'email', sent_to: who, ok: sent.includes(who), created_by: sender,
      })))
      if (error) console.error('eGift email results not saved:', error.message)
    }
    return reply({ sent, failed })
  } catch (error) {
    console.error('send-voucher-emails error:', error)
    return new Response(
      JSON.stringify({ error: 'Failed to send voucher emails' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  }
})

// ─── Email Templates ────────────────────────────────────────

function esc(v: unknown): string {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' } as Record<string, string>)[c])
}
function safeVoucher(v: any) {
  const out: any = { ...v }
  for (const k of ['buyer_name','buyer_phone','buyer_email','recipient_name','recipient_email','recipient_phone','personal_message','payment_method','code']) {
    if (out[k] != null) out[k] = esc(out[k])
  }
  return out
}

function buildShopEmail(v: any, fp: (n: number) => string, brand: string) {
  v = safeVoucher(v)
  return `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;padding:24px">
    <h2 style="color:#5c4033">🎁 New eGift Card Purchase</h2>
    <p><strong>Amount:</strong> ${fp(v.amount)}</p>
    <p><strong>Buyer:</strong> ${v.buyer_name} (${v.buyer_phone || v.buyer_email || 'N/A'})</p>
    <p><strong>Recipient:</strong> ${v.recipient_name} (${v.recipient_email || v.recipient_phone || 'N/A'})</p>
    <p><strong>Payment Method:</strong> ${v.payment_method?.replace('_', ' ')}</p>
    ${v.personal_message ? `<p><strong>Message:</strong> "${v.personal_message}"</p>` : ''}
    <p style="color:#999;font-size:12px;margin-top:24px">This eGift Card requires payment approval before it can be used. Approve it in the admin, under eGift Cards.</p>
    <p style="color:#999;font-size:11px">${brand}</p>
  </div>`
}

function buildRecipientEmail(v: any, fp: (n: number) => string, expires: string, brand: string) {
  v = safeVoucher(v)
  return `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;padding:24px">
    <h2 style="color:#5c4033">🎁 You've Received a Gift!</h2>
    <p>Dear ${v.recipient_name},</p>
    <p><strong>${v.buyer_name}</strong> has sent you a ${brand} eGift Card worth <strong>${fp(v.amount)}</strong>!</p>
    ${v.personal_message ? `<p style="padding:12px;background:#f9f5f0;border-radius:8px;font-style:italic">"${v.personal_message}"</p>` : ''}
    <div style="text-align:center;padding:20px;margin:20px 0;background:#f9f5f0;border-radius:12px">
      <p style="margin:0;font-size:12px;color:#999">Your eGift Card Code</p>
      <p style="margin:8px 0;font-size:32px;font-weight:bold;letter-spacing:4px;color:#5c4033">${v.code}</p>
    </div>
    <div style="margin:22px 0;padding:18px 20px;background:#173B33;border-radius:14px;color:#F8F5EF;text-align:center">
      <div style="font-size:12px;letter-spacing:2px;color:#E3C185">REDEEM IN-STORE &nbsp;|&nbsp; OR ONLINE</div>
      <div style="height:1px;background:#B58A4555;margin:12px 0"></div>
      <div style="font-size:13px;line-height:1.6">
        Redeem in-store at our DreamNest shop in Kigali, or online at
        <a href="https://www.dreamnestrw.com" style="color:#E3C185;font-weight:600;text-decoration:none">dreamnestrw.com</a>.<br/>
        Enter your eGift Card code at checkout &mdash; it can be used for <strong>partial payments</strong>,
        and any remaining balance stays on the card until it expires.
      </div>
    </div>
    <p style="color:#999;font-size:12px;margin-top:32px">Valid until ${expires}. The eGift Card PDF is attached. — ${brand}</p>
  </div>`
}

function buildBuyerApprovalEmail(v: any, fp: (n: number) => string, expires: string, brand: string) {
  v = safeVoucher(v)
  return `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;padding:24px">
    <h2 style="color:#5c4033">✅ Your eGift Card Is Now Active!</h2>
    <p>Dear ${v.buyer_name},</p>
    <p>Great news! Your payment has been confirmed and the eGift Card for <strong>${v.recipient_name}</strong> is now active.</p>
    <div style="text-align:center;padding:20px;margin:20px 0;background:#f9f5f0;border-radius:12px">
      <p style="margin:0;font-size:12px;color:#999">eGift Card Code</p>
      <p style="margin:8px 0;font-size:28px;font-weight:bold;letter-spacing:4px;color:#5c4033">${v.code}</p>
      <p style="margin:0;font-size:14px;color:#666">Value: ${fp(v.amount)} — Expires: ${expires}</p>
    </div>
    ${v.recipient_email ? `<p>We've also notified ${v.recipient_name} via email.</p>` : ''}
    <div style="margin:22px 0;padding:18px 20px;background:#173B33;border-radius:14px;color:#F8F5EF;text-align:center">
      <div style="font-size:12px;letter-spacing:2px;color:#E3C185">REDEEM IN-STORE &nbsp;|&nbsp; OR ONLINE</div>
      <div style="height:1px;background:#B58A4555;margin:12px 0"></div>
      <div style="font-size:13px;line-height:1.6">
        Redeem in-store at our DreamNest shop in Kigali, or online at
        <a href="https://www.dreamnestrw.com" style="color:#E3C185;font-weight:600;text-decoration:none">dreamnestrw.com</a>.<br/>
        Enter your eGift Card code at checkout &mdash; it can be used for <strong>partial payments</strong>,
        and any remaining balance stays on the card until it expires.
      </div>
    </div>
    <p style="color:#999;font-size:12px;margin-top:32px">The eGift Card PDF is attached. — ${brand}</p>
  </div>`
}

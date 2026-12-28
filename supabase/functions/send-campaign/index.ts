// Sends a campaign one email at a time, each to a single person with their own
// catalogue link and unsubscribe link. The admin page calls this repeatedly
// until nothing is left in the queue.
//
// Secrets (Supabase > Edge Functions > Secrets):
//   PROMO_SMTP_PASSWORD  required: password (or Zoho app password) of the promotions mailbox
//   PROMO_SMTP_USER      optional, default hello@dreamnestrw.com
//   PROMO_REPLY_TO       optional, default the shop email in Settings (sales@)
//   PROMO_HOURLY_LIMIT   optional, default 40 emails per rolling hour
//   SITE_URL             optional, default https://dreamnestrw.com

import { createClient } from 'npm:@supabase/supabase-js@2'
import { SMTPClient } from 'npm:emailjs@4.0.3'
import { buildTeamEmail, jobOf, updatesFor, type JobKey, type TeamUpdate } from '../_shared/teamEmail.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })

const BATCH_SIZE = 8
const PAUSE_BETWEEN_EMAILS_MS = 1500

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

function fillPlaceholders(text: string, r: Recipient) {
  const name = r.greeting_name || r.company_name || ''
  return text
    .replace(/\{name\}/gi, name)
    .replace(/\{company\}/gi, r.company_name || name)
}

type Recipient = {
  id: string
  email: string
  greeting_name: string | null
  company_name: string | null
  token: string
  business_contact_id: string | null
}

type Campaign = {
  id: string
  name: string
  subject: string
  message: string
  audience: 'business' | 'newsletter' | 'team'
  include_catalogue: boolean
  price_mode: string
  discount_percent: number
  status: string
  team_updates?: TeamUpdate[]
}

function buildEmail(c: Campaign, r: Recipient, opts: { siteUrl: string; businessName: string; address: string; phone: string }) {
  const greetingName = r.greeting_name || r.company_name
  const greeting = greetingName ? `Dear ${greetingName},` : 'Hello,'
  const body = fillPlaceholders(c.message || '', r).trim()
  const paragraphs = body.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean)
  const catalogueUrl = `${opts.siteUrl}/c/${r.token}`
  const unsubscribeUrl = `${opts.siteUrl}/unsubscribe?t=${r.token}`
  const subject = fillPlaceholders(c.subject, r)

  const offerLine =
    c.include_catalogue && c.price_mode === 'discount' && Number(c.discount_percent) > 0
      ? `Your link shows our prices with your ${Number(c.discount_percent)}% business discount.`
      : ''

  const html = `<!DOCTYPE html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:0;background:#FAFAF8;font-family:Inter,Arial,Helvetica,sans-serif;color:#2C2C2A;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#FAFAF8;padding:24px 12px;">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border:1px solid #EDE6DA;border-radius:8px;">
        <tr><td style="padding:28px 32px 8px 32px;border-bottom:1px solid #F5F0E8;">
          <div style="font-family:'Playfair Display',Georgia,serif;font-size:26px;letter-spacing:1px;color:#2C2C2A;">${escapeHtml(opts.businessName)}</div>
        </td></tr>
        <tr><td style="padding:24px 32px 8px 32px;font-size:15px;line-height:1.6;">
          <p style="margin:0 0 16px 0;">${escapeHtml(greeting)}</p>
          ${paragraphs.map((p) => `<p style="margin:0 0 16px 0;">${escapeHtml(p).replace(/\n/g, '<br>')}</p>`).join('\n          ')}
        </td></tr>
        ${c.include_catalogue ? `
        <tr><td align="center" style="padding:8px 32px 24px 32px;">
          <a href="${catalogueUrl}" style="display:inline-block;background:#C17A5A;color:#ffffff;text-decoration:none;font-weight:600;padding:14px 28px;border-radius:6px;font-size:15px;">View your catalogue and request a quote</a>
          ${offerLine ? `<p style="margin:12px 0 0 0;font-size:13px;color:#8B7355;">${escapeHtml(offerLine)}</p>` : ''}
          <p style="margin:12px 0 0 0;font-size:12px;color:#8B7355;">Choose products and quantities, then send your request. No account needed.</p>
        </td></tr>` : ''}
        <tr><td style="padding:16px 32px 28px 32px;font-size:15px;line-height:1.6;">
          <p style="margin:0;">Kind regards,<br>The ${escapeHtml(opts.businessName)} team</p>
        </td></tr>
        <tr><td style="padding:16px 32px;background:#F5F0E8;border-radius:0 0 8px 8px;font-size:12px;line-height:1.6;color:#8B7355;">
          ${escapeHtml(opts.businessName)}${opts.address ? ` · ${escapeHtml(opts.address)}` : ''}${opts.phone ? ` · ${escapeHtml(opts.phone)}` : ''}<br>
          <a href="${opts.siteUrl}" style="color:#8B7355;">${escapeHtml(opts.siteUrl.replace(/^https?:\/\//, ''))}</a><br>
          Don't want these emails? <a href="${unsubscribeUrl}" style="color:#8B7355;">Unsubscribe</a>.
        </td></tr>
      </table>
    </td></tr>
  </table>
</body></html>`

  const text = [
    greeting,
    '',
    ...paragraphs.flatMap((p) => [p, '']),
    ...(c.include_catalogue ? [`View your catalogue and request a quote: ${catalogueUrl}`, ...(offerLine ? [offerLine] : []), ''] : []),
    'Kind regards,',
    `The ${opts.businessName} team`,
    '',
    `${opts.businessName}${opts.address ? ` · ${opts.address}` : ''}${opts.phone ? ` · ${opts.phone}` : ''}`,
    opts.siteUrl,
    `Unsubscribe: ${unsubscribeUrl}`,
  ].join('\n')

  return { subject, html, text, unsubscribeUrl }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY')!
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!

    // Admins only
    const authHeader = req.headers.get('Authorization')
    if (!authHeader?.startsWith('Bearer ')) return json({ error: 'Unauthorized' }, 401)
    const supabaseAuth = createClient(supabaseUrl, supabaseAnonKey, { global: { headers: { Authorization: authHeader } } })
    const { data: claimsData, error: claimsError } = await supabaseAuth.auth.getClaims(authHeader.replace('Bearer ', ''))
    if (claimsError || !claimsData?.claims?.sub) return json({ error: 'Unauthorized' }, 401)

    const supabase = createClient(supabaseUrl, serviceKey)
    const { data: roleRows } = await supabase.from('user_roles').select('role').eq('user_id', claimsData.claims.sub as string)
    if (!(roleRows ?? []).some((r: { role: string }) => r.role === 'admin')) return json({ error: 'Forbidden' }, 403)

    // Team emails arrive as team_campaign_id, so an older copy of this function refuses them
    // instead of sending them as a promotion without the updates.
    const { campaign_id: promoId, team_campaign_id, test_email, test_job } = await req.json()
    const campaign_id = promoId || team_campaign_id
    if (!campaign_id) return json({ error: 'campaign_id required' }, 400)

    const { data: campaign, error: cErr } = await supabase.from('campaigns').select('*').eq('id', campaign_id).single()
    if (cErr || !campaign) return json({ error: 'Campaign not found' }, 404)
    let c = campaign as Campaign
    const isTeam = c.audience === 'team'

    // Who is on the team right now, and their job. A team email shows only what concerns that job,
    // and someone who was paused or removed after the email was prepared gets nothing.
    const team = new Map<string, { name: string | null; job: JobKey }>()
    if (isTeam) {
      const { data: members, error: teamErr } = await supabaseAuth.rpc('staff_team')
      if (teamErr) return json({ error: teamErr.message }, 500)
      for (const m of (members ?? []) as { email: string; full_name: string | null; roles: string[]; state: string }[]) {
        if (m.state === 'active') team.set(m.email.toLowerCase(), { name: m.full_name?.trim() || null, job: jobOf(m.roles) })
      }
    }

    const smtpPassword = Deno.env.get('PROMO_SMTP_PASSWORD')
    if (!smtpPassword) {
      return json({ error: 'PROMO_SMTP_PASSWORD is not set. Add the hello@ mailbox password in Supabase > Edge Functions > Secrets.' }, 500)
    }
    const smtpUser = Deno.env.get('PROMO_SMTP_USER') || 'hello@dreamnestrw.com'
    const hourlyLimit = Math.max(1, Number(Deno.env.get('PROMO_HOURLY_LIMIT') || 40))
    const siteUrl = (Deno.env.get('SITE_URL') || 'https://dreamnestrw.com').replace(/\/$/, '')

    const { data: settings } = await supabase
      .from('business_settings')
      .select('smtp_host, smtp_port, email, business_name, address, phone')
      .limit(1)
      .maybeSingle()
    const smtpHost = settings?.smtp_host || 'smtp.zoho.com'
    const smtpPort = settings?.smtp_port || 465
    const businessName = settings?.business_name || 'DreamNest'
    const replyTo = Deno.env.get('PROMO_REPLY_TO') || settings?.email || 'sales@dreamnestrw.com'

    const smtpClient = () => new SMTPClient({
      user: smtpUser,
      password: smtpPassword,
      host: smtpHost,
      port: smtpPort,
      ssl: smtpPort === 465,
      tls: smtpPort === 587,
    })

    const sendOne = async (client: SMTPClient, r: Recipient) => {
      const email = buildEmail(c, r, {
        siteUrl,
        businessName,
        address: settings?.address || '',
        phone: settings?.phone || '',
      })
      await client.sendAsync({
        from: `${businessName} <${smtpUser}>`,
        to: r.email,
        'reply-to': replyTo,
        subject: email.subject,
        text: email.text,
        attachment: [{ data: email.html, alternative: true }],
        'list-unsubscribe': `<${email.unsubscribeUrl}>, <mailto:${smtpUser}?subject=unsubscribe>`,
      } as any)
    }

    const sendTeam = async (client: SMTPClient, to: string, name: string | null, job: JobKey, test = false) => {
      const email = buildTeamEmail({
        subject: c.subject, message: c.message, updates: c.team_updates ?? [], job, name, siteUrl, businessName,
      })
      await client.sendAsync({
        from: `${businessName} <${smtpUser}>`,
        to,
        'reply-to': replyTo,
        subject: test ? `[Test] ${email.subject}` : email.subject,
        text: email.text,
        attachment: [{ data: email.html, alternative: true }],
      } as any)
    }

    // A team test is not a recipient: it leaves no line in the list.
    if (isTeam && test_email) {
      const to = String(test_email).trim().toLowerCase()
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) return json({ error: 'Invalid test email' }, 400)
      const job = (['sales', 'stock', 'both', 'admin'] as JobKey[]).find((j) => j === test_job) ?? 'admin'
      try {
        await sendTeam(smtpClient(), to, team.get(to)?.name ?? null, job, true)
      } catch (err) {
        return json({ error: `Test email failed: ${err instanceof Error ? err.message : String(err)}` }, 502)
      }
      return json({ test_sent: true })
    }

    // Test email to the admin: a real recipient row (marked as a test) so the
    // catalogue link and quote request can be tried end to end.
    if (test_email) {
      const to = String(test_email).trim().toLowerCase()
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) return json({ error: 'Invalid test email' }, 400)
      const { data: existing } = await supabase
        .from('campaign_recipients')
        .select('id, email, greeting_name, company_name, token, business_contact_id')
        .eq('campaign_id', c.id)
        .ilike('email', to.replace(/[\\%_]/g, (m) => `\\${m}`))
        .maybeSingle()
      let r = existing as Recipient | null
      if (!r) {
        const { data: created, error: insErr } = await supabase
          .from('campaign_recipients')
          .insert({ campaign_id: c.id, email: to, greeting_name: 'Test', company_name: 'Test company', status: 'skipped', error: 'Test email' })
          .select('id, email, greeting_name, company_name, token, business_contact_id')
          .single()
        if (insErr) return json({ error: insErr.message }, 500)
        r = created as Recipient
      }
      try {
        await sendOne(smtpClient(), r)
      } catch (err) {
        return json({ error: `Test email failed: ${err instanceof Error ? err.message : String(err)}` }, 502)
      }
      return json({ test_sent: true, catalogue_url: `${siteUrl}/c/${r.token}` })
    }

    // Stay under the mailbox's hourly limit (counted across all campaigns).
    const hourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString()
    const { data: recentSent } = await supabase
      .from('campaign_recipients')
      .select('sent_at')
      .eq('status', 'sent')
      .gt('sent_at', hourAgo)
      .order('sent_at', { ascending: true })
    const sentLastHour = recentSent?.length ?? 0
    const allowance = hourlyLimit - sentLastHour

    const countQueued = async () => {
      const { count } = await supabase
        .from('campaign_recipients')
        .select('id', { count: 'exact', head: true })
        .eq('campaign_id', c.id)
        .in('status', ['queued', 'sending'])
      return count ?? 0
    }

    if (allowance <= 0) {
      const oldest = recentSent?.[0]?.sent_at
      const resumeAt = oldest ? new Date(new Date(oldest).getTime() + 60 * 60 * 1000 + 5000).toISOString() : null
      return json({ sent: 0, failed: 0, skipped: 0, remaining: await countQueued(), paused: true, resume_at: resumeAt, hourly_limit: hourlyLimit })
    }

    // From here on the campaign can't be edited. Read it again: it may have been saved since the first read.
    await supabase.from('campaigns').update({ status: 'sending' }).eq('id', c.id).eq('status', 'draft')
    const { data: current, error: currentErr } = await supabase.from('campaigns').select('*').eq('id', c.id).single()
    if (currentErr || !current) return json({ error: 'Campaign not found' }, 404)
    c = current as Campaign

    // Claim the batch atomically (status -> 'sending') so a second open admin
    // page can't pick the same people and email them twice.
    const { data: queue, error: claimErr } = await supabase.rpc('claim_campaign_recipients', {
      p_campaign_id: c.id,
      p_limit: Math.min(BATCH_SIZE, allowance),
    })
    if (claimErr) return json({ error: claimErr.message }, 500)

    const client = smtpClient()

    let sent = 0, failed = 0, skipped = 0
    let lastError: string | null = null
    const handled: string[] = []

    for (const [i, r] of ((queue ?? []) as Recipient[]).entries()) {
      handled.push(r.id)
      const member = team.get(r.email.toLowerCase())
      let skipReason: string | null = null
      if (isTeam) {
        if (!member) skipReason = 'Not on the team any more'
        else if (!updatesFor(c.team_updates ?? [], member.job).length) skipReason = 'No update concerns their job'
      } else {
        // Respect unsubscribes made after the campaign was prepared.
        const { data: blocked } = await supabase
          .from('business_contacts')
          .select('id')
          .ilike('email', r.email.replace(/[\\%_]/g, (m) => `\\${m}`))
          .not('unsubscribed_at', 'is', null)
          .limit(1)
        skipReason = blocked?.length ? 'Unsubscribed' : null
        if (!skipReason && c.audience === 'newsletter') {
          const { data: sub } = await supabase
            .from('newsletter_subscribers')
            .select('id')
            .ilike('email', r.email.replace(/[\\%_]/g, (m) => `\\${m}`))
            .limit(1)
          if (!sub?.length) skipReason = 'No longer subscribed'
        }
      }
      if (skipReason) {
        await supabase.from('campaign_recipients').update({ status: 'skipped', error: skipReason }).eq('id', r.id)
        skipped++
        continue
      }

      try {
        if (member) await sendTeam(client, r.email, member.name, member.job)
        else await sendOne(client, r)
        await supabase
          .from('campaign_recipients')
          .update({ status: 'sent', sent_at: new Date().toISOString(), error: null })
          .eq('id', r.id)
        sent++
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err)
        lastError = msg
        await supabase.from('campaign_recipients').update({ status: 'failed', error: msg.slice(0, 500) }).eq('id', r.id)
        failed++
        // A login or limit problem will fail every email: stop this batch early.
        if (/auth|login|535|550 5\.4\.6|limit|exceed/i.test(msg)) break
      }

      if (i < (queue ?? []).length - 1) await sleep(PAUSE_BETWEEN_EMAILS_MS)
    }

    // Anything claimed but not processed (batch stopped early) goes back in the queue.
    const processed = new Set(handled)
    const unprocessed = ((queue ?? []) as Recipient[]).filter((r) => !processed.has(r.id)).map((r) => r.id)
    if (unprocessed.length) {
      await supabase.from('campaign_recipients').update({ status: 'queued', claimed_at: null }).in('id', unprocessed)
    }

    const remaining = await countQueued()
    if (remaining === 0) {
      await supabase.from('campaigns').update({ status: 'sent', sent_at: new Date().toISOString() }).eq('id', c.id)
    }

    return json({ sent, failed, skipped, remaining, paused: false, last_error: lastError, hourly_limit: hourlyLimit })
  } catch (error) {
    console.error('send-campaign error:', error)
    return json({ error: error instanceof Error ? error.message : 'Unknown error' }, 500)
  }
})

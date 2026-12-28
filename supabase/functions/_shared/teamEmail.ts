// The email that tells the team what changed in the admin. Used by the send-campaign function
// and by the preview on the Campaigns page, so what is previewed is what is sent.
// Keep this file free of imports: it runs in Deno and in the browser.

export type JobKey = 'sales' | 'stock' | 'both' | 'admin'
/** Who an update concerns besides the admins, who get every update. */
export type UpdateJob = 'sales' | 'stock'

export type TeamUpdate = {
  id: string
  area: string
  title: string
  what: string
  helps: string
  jobs: UpdateJob[]
}

export type TeamEmailInput = {
  subject: string
  message: string
  updates: TeamUpdate[]
  job: JobKey
  name: string | null
  siteUrl: string
  businessName: string
}

/** Order of the areas in the email. `jobs` lists who, besides admins, can open the page. */
export const AREAS: Record<string, { label: string; path: string; jobs: UpdateJob[] }> = {
  home: { label: 'Home', path: '/admin/home', jobs: ['sales', 'stock'] },
  pos: { label: 'POS', path: '/admin/pos', jobs: ['sales'] },
  stock: { label: 'Stock Hub', path: '/admin/stock', jobs: ['sales', 'stock'] },
  calendar: { label: 'Calendar', path: '/admin/calendar', jobs: ['sales', 'stock'] },
  studio: { label: 'Creative Studio', path: '/admin/creative-studio', jobs: ['sales'] },
  reviews: { label: 'Reviews', path: '/admin/reviews', jobs: ['sales'] },
  dashboard: { label: 'Dashboard', path: '/admin/dashboard', jobs: [] },
  analytics: { label: 'Analytics', path: '/admin/analytics', jobs: [] },
  expenses: { label: 'Expenses', path: '/admin/expenses', jobs: [] },
  staff: { label: 'Staff and access', path: '/admin/staff', jobs: [] },
  settings: { label: 'Settings', path: '/admin/settings', jobs: [] },
  other: { label: 'Other', path: '/admin', jobs: ['sales', 'stock'] },
}

export function jobOf(roles: string[]): JobKey {
  if (roles.includes('admin')) return 'admin'
  if (roles.includes('stock_manager')) return roles.includes('staff') ? 'both' : 'stock'
  return 'sales'
}

const concerns = (jobs: UpdateJob[], job: JobKey) =>
  job === 'admin' || (job === 'both' ? jobs.length > 0 : jobs.includes(job))

export const updatesFor = (updates: TeamUpdate[], job: JobKey) => updates.filter((u) => concerns(u.jobs, job))

const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

export function buildTeamEmail(e: TeamEmailInput) {
  const updates = updatesFor(e.updates, e.job)
  const fill = (s: string) => s.replace(/\{name\}/gi, () => e.name || 'team')
  const subject = fill(e.subject).replace(/\s+/g, ' ').trim()
  const greeting = e.name ? `Hello ${e.name},` : 'Hello,'
  const paragraphs = fill(e.message).split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean)
  const areas = Object.entries(AREAS)
    .map(([key, area]) => ({ ...area, items: updates.filter((u) => (AREAS[u.area] ? u.area : 'other') === key) }))
    .filter((a) => a.items.length > 0)
  const url = (path: string) => `${e.siteUrl}${path}`

  const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:0;background:#FAFAF8;font-family:Inter,Arial,Helvetica,sans-serif;color:#2C2C2A;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#FAFAF8;padding:24px 12px;">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border:1px solid #EDE6DA;border-radius:8px;">
        <tr><td style="padding:28px 24px 16px 24px;border-bottom:1px solid #F5F0E8;">
          <div style="font-family:'Playfair Display',Georgia,serif;font-size:26px;letter-spacing:1px;">${escapeHtml(e.businessName)}</div>
          <div style="font-size:13px;color:#8B7355;padding-top:4px;">For the team</div>
        </td></tr>
        <tr><td style="padding:24px 24px 0 24px;font-size:15px;line-height:1.6;">
          <p style="margin:0 0 16px 0;">${escapeHtml(greeting)}</p>
          ${paragraphs.map((p) => `<p style="margin:0 0 16px 0;">${escapeHtml(p).replace(/\n/g, '<br>')}</p>`).join('\n          ')}
        </td></tr>${areas.map((a) => `
        <tr><td style="padding:16px 24px 8px 24px;">
          <h2 style="margin:0 0 4px 0;padding-top:16px;border-top:1px solid #EDE6DA;font-family:'Playfair Display',Georgia,serif;font-size:21px;font-weight:600;color:#2C2C2A;">${escapeHtml(a.label)}</h2>${a.items.map((u) => `
          <h3 style="margin:16px 0 4px 0;font-size:15px;line-height:1.4;font-weight:600;">${escapeHtml(u.title)}</h3>
          <p style="margin:0;font-size:14px;line-height:1.6;">${escapeHtml(u.what)}</p>${u.helps ? `
          <p style="margin:6px 0 0 0;font-size:14px;line-height:1.6;color:#6F5A42;"><strong>How it helps:</strong> ${escapeHtml(u.helps)}</p>` : ''}`).join('')}${concerns(a.jobs, e.job) ? `
          <p style="margin:14px 0 0 0;font-size:14px;"><a href="${escapeHtml(url(a.path))}" style="color:#A65F40;font-weight:600;">Open ${escapeHtml(a.label === 'Other' ? 'the admin' : a.label)}</a></p>` : ''}
        </td></tr>`).join('')}
        <tr><td style="padding:24px;font-size:15px;line-height:1.6;">
          <p style="margin:0;">Thank you,<br>${escapeHtml(e.businessName)}</p>
        </td></tr>
        <tr><td style="padding:16px 24px;background:#F5F0E8;border-radius:0 0 8px 8px;font-size:12px;line-height:1.6;color:#6F5A42;">
          You get this email because you work in the ${escapeHtml(e.businessName)} admin.
        </td></tr>
      </table>
    </td></tr>
  </table>
</body></html>`

  const text = [
    greeting, '',
    ...paragraphs.flatMap((p) => [p, '']),
    ...areas.flatMap((a) => [
      a.label.toUpperCase(), '',
      ...a.items.flatMap((u) => [u.title, u.what, ...(u.helps ? [`How it helps: ${u.helps}`] : []), '']),
      ...(concerns(a.jobs, e.job) ? [`Open: ${url(a.path)}`, ''] : []),
    ]),
    'Thank you,', e.businessName,
  ].join('\n')

  return { subject, html, text, count: updates.length }
}

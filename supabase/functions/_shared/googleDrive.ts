// Shared helpers for saving expense receipts to the shop's Google Drive.
//
// Secrets (Supabase > Edge Functions > Secrets):
//   GOOGLE_DRIVE_CLIENT_ID      required: OAuth client id (the "DreamNest Web" client is fine)
//   GOOGLE_DRIVE_CLIENT_SECRET  required: that client's secret
//
// In Google Cloud the client needs this Authorized redirect URI:
//   https://<project-ref>.supabase.co/functions/v1/google-drive-callback
// and the Google Drive API must be enabled for the project.
//
// We only ask for the drive.file scope: the app can see and change only the
// files and folders it created itself, never the rest of the Drive.

import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2'

export const DRIVE_SCOPES = 'openid email https://www.googleapis.com/auth/drive.file'
export const ROOT_FOLDER_NAME = 'DreamNest Receipts'
export const BACKUP_FOLDER_NAME = 'DreamNest Backups'

export const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })

export function env() {
  const clientId = Deno.env.get('GOOGLE_DRIVE_CLIENT_ID') || ''
  const clientSecret = Deno.env.get('GOOGLE_DRIVE_CLIENT_SECRET') || ''
  const supabaseUrl = Deno.env.get('SUPABASE_URL')!
  return {
    clientId,
    clientSecret,
    supabaseUrl,
    anonKey: Deno.env.get('SUPABASE_ANON_KEY')!,
    serviceKey: Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    redirectUri: `${supabaseUrl.replace(/\/$/, '')}/functions/v1/google-drive-callback`,
    configured: Boolean(clientId && clientSecret),
  }
}

export const serviceClient = () => {
  const e = env()
  return createClient(e.supabaseUrl, e.serviceKey)
}

const hasRole = async (db: SupabaseClient, userId: string, role: string) => {
  const { data } = await db.from('user_roles').select('role').eq('user_id', userId)
  return (data ?? []).some((r: { role: string }) => r.role === role)
}
export const isAdmin = (db: SupabaseClient, userId: string) => hasRole(db, userId, 'admin')
export const isStaff = (db: SupabaseClient, userId: string) => hasRole(db, userId, 'staff')

// ---------- signed OAuth state (so only an admin's own request can connect) ----------

const enc = new TextEncoder()
const b64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const fromB64url = (s: string) =>
  Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0))

async function hmac(data: string) {
  const key = await crypto.subtle.importKey('raw', enc.encode(env().clientSecret + ':drive-state'), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return b64url(new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(data))))
}

export type OAuthState = { uid: string; ret: string; exp: number }

export async function signState(s: OAuthState) {
  const payload = b64url(enc.encode(JSON.stringify(s)))
  return `${payload}.${await hmac(payload)}`
}

export async function verifyState(token: string): Promise<OAuthState | null> {
  const [payload, sig] = token.split('.')
  if (!payload || !sig) return null
  if ((await hmac(payload)) !== sig) return null
  try {
    const s = JSON.parse(new TextDecoder().decode(fromB64url(payload))) as OAuthState
    if (!s.uid || typeof s.exp !== 'number' || s.exp < Date.now()) return null
    return s
  } catch {
    return null
  }
}

// Only send people back to our own site after connecting.
export function safeReturnUrl(raw: string | null | undefined) {
  const fallback = 'https://dreamnestrw.com/admin/settings'
  if (!raw) return fallback
  try {
    const u = new URL(raw)
    const h = u.hostname
    const ok =
      h === 'dreamnestrw.com' || h.endsWith('.dreamnestrw.com') ||
      h.endsWith('.lovable.app') || h.endsWith('.lovableproject.com') || h.endsWith('.vercel.app') ||
      h === 'localhost' || h === '127.0.0.1'
    return ok ? u.toString() : fallback
  } catch {
    return fallback
  }
}

// ---------- Google API calls ----------

export async function accessTokenFromRefresh(refreshToken: string) {
  const e = env()
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: e.clientId,
      client_secret: e.clientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    }),
  })
  const body = await res.json().catch(() => ({}))
  if (!res.ok || !body.access_token) {
    const err = new Error(body.error_description || body.error || `Google token error ${res.status}`)
    ;(err as Error & { revoked?: boolean }).revoked = body.error === 'invalid_grant'
    throw err
  }
  return body.access_token as string
}

export const DRIVE_STOPPED = 'Google ended the access to Drive. Connect it again in Settings, Connections.'

/** Google refused the saved access for good: forget it and tell the admins, once. */
export async function driveStopped(db: SupabaseClient) {
  const { data } = await db.from('google_drive_connection').delete().eq('id', true).select('id')
  if (!data?.length) return
  const { error } = await db.from('notifications').insert({
    audience: 'admin', type: 'drive', title: 'Google Drive has stopped',
    body: 'Receipts and backups cannot be saved until you connect it again.', link: '/admin/settings?tab=connections',
  })
  if (error) console.error('drive stopped, admins not told', error)
}

const driveFetch = async (token: string, url: string, init: RequestInit = {}) => {
  const res = await fetch(url, { ...init, headers: { ...(init.headers || {}), Authorization: `Bearer ${token}` } })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(body?.error?.message || `Google Drive error ${res.status}`)
  return body
}

const q = (s: string) => s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")

export async function ensureFolder(token: string, name: string, parentId: string) {
  const query = `name = '${q(name)}' and mimeType = 'application/vnd.google-apps.folder' and '${q(parentId)}' in parents and trashed = false`
  const found = await driveFetch(token, `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(query)}&fields=files(id,webViewLink)&pageSize=1&spaces=drive`)
  if (found.files?.length) return found.files[0] as { id: string; webViewLink: string }
  return (await driveFetch(token, 'https://www.googleapis.com/drive/v3/files?fields=id,webViewLink', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, mimeType: 'application/vnd.google-apps.folder', parents: [parentId] }),
  })) as { id: string; webViewLink: string }
}

export async function uploadFile(token: string, opts: { name: string; mimeType: string; parentId: string; data: Uint8Array; description?: string }) {
  const boundary = `dreamnest${crypto.randomUUID().replace(/-/g, '')}`
  const meta = JSON.stringify({ name: opts.name, parents: [opts.parentId], description: opts.description })
  const head = enc.encode(
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n` +
      `--${boundary}\r\nContent-Type: ${opts.mimeType}\r\n\r\n`,
  )
  const tail = enc.encode(`\r\n--${boundary}--`)
  const body = new Uint8Array(head.length + opts.data.length + tail.length)
  body.set(head, 0)
  body.set(opts.data, head.length)
  body.set(tail, head.length + opts.data.length)
  return (await driveFetch(token, 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink', {
    method: 'POST',
    headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
    body,
  })) as { id: string; name: string; webViewLink: string }
}

/** For files of any size: Google gives an address first, then takes the file. */
export async function uploadLargeFile(token: string, opts: { name: string; mimeType: string; parentId: string; data: Uint8Array }) {
  const start = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,webViewLink,size', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': opts.mimeType, 'X-Upload-Content-Length': String(opts.data.length) },
    body: JSON.stringify({ name: opts.name, parents: [opts.parentId] }),
  })
  const address = start.headers.get('location')
  if (!start.ok || !address) throw new Error((await start.json().catch(() => ({})))?.error?.message || `Google Drive error ${start.status}`)
  await start.body?.cancel()
  return (await driveFetch(token, address, { method: 'PUT', headers: { 'Content-Type': opts.mimeType }, body: opts.data as BodyInit })) as { id: string; webViewLink: string; size: string }
}

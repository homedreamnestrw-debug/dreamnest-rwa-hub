// Expense receipts in Google Drive. Staff may ask for the status and upload; everything else is for admins.
//   JSON { action: "status", check }               -> is Drive connected, to which account; check: ask Google too (admins)
//   JSON { action: "connect", return_to }          -> Google sign-in URL to open
//   JSON { action: "disconnect" }                  -> forget (and revoke) the connection
//   multipart form, action=upload, file, expense_date, category, amount, description
//                                                  -> saves into "DreamNest Receipts/<YYYY-MM>"
// See ../_shared/googleDrive.ts for the secrets and Google Cloud setup.

import { createClient } from 'npm:@supabase/supabase-js@2'
import {
  DRIVE_SCOPES, ROOT_FOLDER_NAME, corsHeaders, json, env, serviceClient, isAdmin, signState,
  isStaff, safeReturnUrl, accessTokenFromRefresh, driveStopped, ensureFolder, uploadFile, DRIVE_STOPPED,
} from '../_shared/googleDrive.ts'

const MAX_BYTES = 15 * 1024 * 1024
const ALLOWED_TYPES = /^(image\/(jpeg|png|webp|heic|heif|gif)|application\/pdf)$/

const extFor = (type: string, name: string) => {
  const fromName = name.match(/\.([a-z0-9]{2,5})$/i)?.[1]
  if (fromName) return fromName.toLowerCase()
  return ({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/heic': 'heic', 'image/heif': 'heif', 'image/gif': 'gif', 'application/pdf': 'pdf' } as Record<string, string>)[type] || 'bin'
}

const clean = (s: string) => s.replace(/[\\/:*?"<>|\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim()

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })

  try {
    const e = env()
    const authHeader = req.headers.get('Authorization')
    if (!authHeader?.startsWith('Bearer ')) return json({ error: 'Unauthorized' }, 401)
    const authClient = createClient(e.supabaseUrl, e.anonKey, { global: { headers: { Authorization: authHeader } } })
    const { data: claims, error: claimsErr } = await authClient.auth.getClaims(authHeader.replace('Bearer ', ''))
    const userId = claims?.claims?.sub as string | undefined
    if (claimsErr || !userId) return json({ error: 'Unauthorized' }, 401)

    const db = serviceClient()
    const admin = await isAdmin(db, userId)

    const isForm = (req.headers.get('content-type') || '').includes('multipart/form-data')
    const form = isForm ? await req.formData() : null
    const body = isForm ? {} : await req.json().catch(() => ({}))
    const action = (form ? form.get('action') : (body as { action?: string }).action) as string | null
    if (!admin && !((action === 'status' || action === 'upload') && await isStaff(db, userId))) {
      return json({ error: 'Only admins can manage receipts in Google Drive.' }, 403)
    }

    const { data: conn } = await db.from('google_drive_connection').select('*').eq('id', true).maybeSingle()

    if (action === 'status') {
      let connected = Boolean(conn)
      if (admin && conn && e.configured && (body as { check?: boolean }).check) {
        try {
          await accessTokenFromRefresh(conn.refresh_token)
        } catch (err) {
          // Any other problem may pass, so only a clear refusal counts.
          if ((err as { revoked?: boolean }).revoked) {
            await driveStopped(db)
            connected = false
          } else console.error('drive check', err)
        }
      }
      return json({
        configured: e.configured,
        connected,
        stopped: Boolean(conn) && !connected,
        email: admin ? conn?.account_email ?? null : null,
        connected_at: conn?.connected_at ?? null,
        redirect_uri: e.redirectUri,
      })
    }

    if (!e.configured) {
      return json({ error: 'Google Drive is not set up yet: add GOOGLE_DRIVE_CLIENT_ID and GOOGLE_DRIVE_CLIENT_SECRET in Supabase > Edge Functions > Secrets.' }, 500)
    }

    if (action === 'connect') {
      const state = await signState({ uid: userId, ret: safeReturnUrl((body as { return_to?: string }).return_to), exp: Date.now() + 15 * 60 * 1000 })
      const url = new URL('https://accounts.google.com/o/oauth2/v2/auth')
      url.search = new URLSearchParams({
        client_id: e.clientId,
        redirect_uri: e.redirectUri,
        response_type: 'code',
        scope: DRIVE_SCOPES,
        access_type: 'offline',
        prompt: 'consent',
        include_granted_scopes: 'true',
        state,
      }).toString()
      return json({ url: url.toString() })
    }

    if (action === 'disconnect') {
      if (conn?.refresh_token) {
        await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(conn.refresh_token)}`, { method: 'POST' }).catch(() => {})
      }
      await db.from('google_drive_connection').delete().eq('id', true)
      return json({ ok: true })
    }

    if (action === 'upload') {
      if (!form) return json({ error: 'Send the receipt as a file upload.' }, 400)
      if (!conn) return json({ error: 'Google Drive is not connected. Connect it in Settings, Connections first.', code: 'not_connected' }, 409)
      const file = form.get('file')
      if (!(file instanceof File)) return json({ error: 'No receipt file received.' }, 400)
      if (file.size > MAX_BYTES) return json({ error: 'That file is too large (15 MB max).' }, 413)
      const byExt: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', heic: 'image/heic', heif: 'image/heif', gif: 'image/gif', pdf: 'application/pdf' }
      const type = file.type && file.type !== 'application/octet-stream'
        ? file.type
        : byExt[(file.name.match(/\.([a-z0-9]+)$/i)?.[1] || '').toLowerCase()] || 'application/octet-stream'
      if (!ALLOWED_TYPES.test(type)) return json({ error: 'Receipts must be a photo (JPG, PNG, HEIC, WEBP) or a PDF.' }, 415)

      const date = String(form.get('expense_date') || '').slice(0, 10)
      const validDate = /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : new Date().toISOString().slice(0, 10)
      const category = clean(String(form.get('category') || 'Expense')).slice(0, 40)
      const amount = Number(form.get('amount') || 0)
      const description = clean(String(form.get('description') || '')).slice(0, 60)
      const amountText = amount ? ` ${Math.round(amount).toLocaleString('en-US')} RWF` : ''
      const name = `${validDate} ${category}${amountText}${description ? ` - ${description}` : ''}.${extFor(type, file.name)}`

      let token: string
      try {
        token = await accessTokenFromRefresh(conn.refresh_token)
      } catch (err) {
        if ((err as { revoked?: boolean }).revoked) {
          await driveStopped(db)
          return json({ error: DRIVE_STOPPED, code: 'not_connected' }, 409)
        }
        throw err
      }

      const root = await ensureFolder(token, ROOT_FOLDER_NAME, 'root')
      const month = await ensureFolder(token, validDate.slice(0, 7), root.id)
      const uploaded = await uploadFile(token, {
        name,
        mimeType: type,
        parentId: month.id,
        data: new Uint8Array(await file.arrayBuffer()),
        description: `DreamNest expense receipt, uploaded ${new Date().toISOString().slice(0, 10)}`,
      })
      return json({ file_id: uploaded.id, name: uploaded.name, url: uploaded.webViewLink, folder_url: month.webViewLink })
    }

    return json({ error: 'Unknown action' }, 400)
  } catch (err) {
    console.error('google-drive error', err)
    return json({ error: err instanceof Error ? err.message : 'Unexpected error' }, 500)
  }
})

// Google sends the admin back here after they allow Drive access.
// Public (verify_jwt = false): the signed `state` proves which admin started it.

import {
  env, serviceClient, isAdmin, verifyState, safeReturnUrl,
} from '../_shared/googleDrive.ts'

const back = (ret: string, status: string, message?: string) => {
  const u = new URL(safeReturnUrl(ret))
  u.searchParams.set('tab', 'finance')
  u.searchParams.set('drive', status)
  if (message) u.searchParams.set('drive_message', message.slice(0, 200))
  return new Response(null, { status: 302, headers: { Location: u.toString() } })
}

const emailFromIdToken = (idToken?: string) => {
  try {
    if (!idToken) return null
    const p = idToken.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')
    return (JSON.parse(atob(p + '==='.slice((p.length + 3) % 4))).email as string) || null
  } catch {
    return null
  }
}

Deno.serve(async (req) => {
  const url = new URL(req.url)
  const state = await verifyState(url.searchParams.get('state') || '')
  if (!state) return back('', 'error', 'The sign-in link expired. Please try connecting again.')

  const googleError = url.searchParams.get('error')
  if (googleError) return back(state.ret, 'error', googleError === 'access_denied' ? 'Google access was not allowed.' : googleError)

  const code = url.searchParams.get('code')
  if (!code) return back(state.ret, 'error', 'Google did not return a sign-in code.')

  try {
    const e = env()
    const db = serviceClient()
    if (!(await isAdmin(db, state.uid))) return back(state.ret, 'error', 'Only admins can connect Google Drive.')

    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: e.clientId,
        client_secret: e.clientSecret,
        redirect_uri: e.redirectUri,
        grant_type: 'authorization_code',
      }),
    })
    const tok = await res.json().catch(() => ({}))
    if (!res.ok) return back(state.ret, 'error', tok.error_description || tok.error || 'Google sign-in failed.')
    if (!String(tok.scope || '').includes('drive.file')) {
      return back(state.ret, 'error', 'Please tick the Google Drive box on the Google screen, then try again.')
    }
    if (!tok.refresh_token) {
      return back(state.ret, 'error', 'Google did not give long-term access. Remove DreamNest from your Google account permissions and connect again.')
    }

    const { error } = await db.from('google_drive_connection').upsert({
      id: true,
      refresh_token: tok.refresh_token,
      account_email: emailFromIdToken(tok.id_token),
      connected_by: state.uid,
      connected_at: new Date().toISOString(),
    })
    if (error) return back(state.ret, 'error', error.message)
    return back(state.ret, 'connected')
  } catch (err) {
    console.error('google-drive-callback error', err)
    return back(state.ret, 'error', err instanceof Error ? err.message : 'Unexpected error')
  }
})

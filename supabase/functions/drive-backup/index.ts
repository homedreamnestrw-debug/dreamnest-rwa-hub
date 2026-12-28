// Saves a copy of the shop's lists in Google Drive, or checks that Drive still works.
// Started by the database (start_drive_run): it writes a waiting row in drive_runs and sends its id, { run }.
// Only a waiting row starts anything, and only once, so this needs no other key.
import { BACKUP_GROUPS, readAll } from '../_shared/backupLists.ts'
import {
  BACKUP_FOLDER_NAME, DRIVE_STOPPED, accessTokenFromRefresh, driveStopped, ensureFolder, json, serviceClient, uploadLargeFile,
} from '../_shared/googleDrive.ts'

type Db = ReturnType<typeof serviceClient>
type Run = { id: string; kind: 'backup' | 'check'; automatic: boolean }

async function googleToken(db: Db) {
  const { data, error } = await db.from('google_drive_connection').select('refresh_token').maybeSingle()
  if (error) throw new Error('The Google Drive connection could not be read.')
  if (!data) throw new Error('Google Drive is not connected.')
  try {
    return await accessTokenFromRefresh(data.refresh_token)
  } catch (err) {
    if (!(err as { revoked?: boolean }).revoked) throw err
    await driveStopped(db)
    throw new Error(DRIVE_STOPPED)
  }
}

async function backup(db: Db) {
  const token = await googleToken(db)
  const lists: Record<string, unknown> = {}
  const missing: string[] = []
  let rows = 0
  for (const { table, title, key = 'id' } of BACKUP_GROUPS.flatMap((g) => g.lists)) {
    try {
      const list = await readAll((from, to) => db.from(table).select('*', { count: 'exact' }).order(key).range(from, to))
      lists[table] = list
      rows += list.length
    } catch (err) {
      console.error('backup', table, err)
      missing.push(title)
    }
  }
  if (!rows) throw new Error('Nothing could be read from the database.')
  const data = new TextEncoder().encode(JSON.stringify(lists))
  const kigali = new Date(Date.now() + 2 * 3600_000).toISOString()
  const folder = await ensureFolder(token, BACKUP_FOLDER_NAME, 'root')
  const file = await uploadLargeFile(token, {
    name: `dreamnest-backup-${kigali.slice(0, 10)}-${kigali.slice(11, 16).replace(':', 'h')}.json`, mimeType: 'application/json', parentId: folder.id, data,
  })
  if (Number(file.size) !== data.length) throw new Error('Google Drive did not keep the whole file.')
  const saved = { file_url: file.webViewLink, size_bytes: data.length, row_count: rows }
  // A copy with a gap is kept, but never called good.
  return missing.length ? { ...saved, status: 'failed', detail: `Saved without: ${missing.join(', ')}.` } : { ...saved, status: 'ok' }
}

async function work(db: Db, run: Run) {
  let result: { status: string; detail?: string }
  try {
    result = run.kind === 'backup' ? await backup(db) : (await googleToken(db), { status: 'ok' })
  } catch (err) {
    console.error('drive-backup', run.kind, err)
    result = { status: 'failed', detail: err instanceof Error ? err.message : 'Unexpected error' }
  }
  const { error } = await db.from('drive_runs').update({ ...result, finished_at: new Date().toISOString() }).eq('id', run.id)
  if (error) console.error('drive-backup result not saved', error)
  // Drive that stopped has its own alert; this one is about the missing copy.
  if (run.kind === 'backup' && run.automatic && result.status === 'failed') {
    await db.from('notifications').insert({
      audience: 'admin', type: 'backup', title: 'The weekly backup needs you', body: result.detail, link: '/admin/settings?tab=backup',
    })
  }
}

Deno.serve(async (req) => {
  const { run } = await req.json().catch(() => ({}))
  if (typeof run !== 'string') return json({ error: 'Unauthorized' }, 401)
  const db = serviceClient()
  const { data } = await db.from('drive_runs').update({ status: 'running' })
    .eq('id', run).eq('status', 'asked').gt('created_at', new Date(Date.now() - 600_000).toISOString())
    .select('id, kind, automatic').maybeSingle()
  if (!data) return json({ error: 'Unauthorized' }, 401)

  // The database does not wait for an answer, so the work goes on after it.
  const working = work(db, data as Run)
  const runtime = (globalThis as { EdgeRuntime?: { waitUntil(p: Promise<void>): void } }).EdgeRuntime
  if (runtime) runtime.waitUntil(working)
  else await working
  return json({ ok: true }, 202)
})

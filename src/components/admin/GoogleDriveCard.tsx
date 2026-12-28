import { useEffect, useState } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { CheckCircle2, CloudOff, FolderOpen, Loader2 } from "lucide-react";
import { toast } from "@/hooks/use-toast";
import { connectDrive, disconnectDrive, getDriveStatus, type DriveStatus } from "@/lib/googleDrive";

export function GoogleDriveCard() {
  const [status, setStatus] = useState<DriveStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    try { setStatus(await getDriveStatus(true)); setError(null); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };
  useEffect(() => { load(); }, []);

  const connect = async () => {
    setBusy(true);
    try { await connectDrive(); }
    catch (e) { toast({ title: "Could not start Google sign-in", description: e instanceof Error ? e.message : String(e), variant: "destructive" }); setBusy(false); }
  };

  const disconnect = async () => {
    if (!confirm("Stop saving receipts and backups to this Google Drive? Files already saved stay in Drive.")) return;
    setBusy(true);
    try { await disconnectDrive(); toast({ title: "Google Drive disconnected" }); await load(); }
    catch (e) { toast({ title: "Error", description: e instanceof Error ? e.message : String(e), variant: "destructive" }); }
    setBusy(false);
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Google Drive</CardTitle>
        <CardDescription>
          Receipts of expenses are saved in the "DreamNest Receipts" folder, and the weekly backup in "DreamNest Backups".
          The app can only see the files it saves there, nothing else in the Drive.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {error ? (
          <p className="text-sm text-destructive">Could not check Google Drive: {error}</p>
        ) : !status ? (
          <p className="text-sm text-muted-foreground flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" /> Checking…</p>
        ) : !status.configured ? (
          <div className="text-sm text-muted-foreground space-y-1">
            <p className="text-foreground font-medium">Not set up yet.</p>
            <p>Add the secrets GOOGLE_DRIVE_CLIENT_ID and GOOGLE_DRIVE_CLIENT_SECRET in Supabase &gt; Edge Functions &gt; Secrets, and add this redirect URI to the Google OAuth client:</p>
            <code className="block break-all rounded bg-muted px-2 py-1 text-xs">{status.redirect_uri}</code>
          </div>
        ) : status.connected ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-green-600" />
              Connected{status.email ? <> to <span className="font-medium">{status.email}</span></> : null}
            </p>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" asChild>
                <a href="https://drive.google.com/drive/search?q=DreamNest" target="_blank" rel="noreferrer"><FolderOpen className="h-4 w-4 mr-1" /> Open in Drive</a>
              </Button>
              <Button variant="ghost" size="sm" onClick={disconnect} disabled={busy}><CloudOff className="h-4 w-4 mr-1" /> Disconnect</Button>
            </div>
          </div>
        ) : (
          <div className="space-y-2">
            {status.stopped && (
              <p role="alert" className="text-sm font-medium text-destructive">
                Google ended the access, so receipts and backups are not being saved. Connect it again. If this keeps happening after a week, press "Publish app" for DreamNest in Google Cloud.
              </p>
            )}
            <p className="text-sm text-muted-foreground">Sign in with the shop's Google account (homedreamnestrw@gmail.com) and allow access to Google Drive.</p>
            <Button onClick={connect} disabled={busy}>
              {busy ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : null} Connect Google Drive
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { ArrowLeft, Copy, Loader2, Mail, Pencil, RotateCcw, Send, Trash2 } from "lucide-react";
import { toast } from "@/hooks/use-toast";
import type { Tables } from "@/integrations/supabase/types";
import { useQuery } from "@tanstack/react-query";
import { JOBS, jobOf, loadTeam, type JobKey } from "@/lib/staffTeam";
import type { TeamUpdate } from "@/lib/teamUpdates";
import type { Campaign } from "./CampaignEditor";
import { TeamEmailPreview } from "./TeamEmailPreview";

type Recipient = Tables<"campaign_recipients"> & { invoices?: { document_number: string } | null };

type SendResult = {
  sent: number;
  failed: number;
  skipped: number;
  remaining: number;
  paused: boolean;
  resume_at?: string | null;
  last_error?: string | null;
  hourly_limit?: number;
  error?: string;
};

const SITE_URL = "https://dreamnestrw.com";

const statusBadge = (s: string, error?: string | null) => {
  if (s === "sent") return <Badge className="bg-green-600 hover:bg-green-600">Sent</Badge>;
  if (s === "failed") return <Badge variant="destructive" title={error || undefined}>Failed</Badge>;
  if (s === "skipped") return <Badge variant="secondary" title={error || undefined}>{error === "Test email" ? "Test" : "Skipped"}</Badge>;
  return <Badge variant="outline">Waiting</Badge>;
};

const fmtTime = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "—";

async function invokeSend(body: Record<string, unknown>): Promise<SendResult & { test_sent?: boolean; catalogue_url?: string }> {
  const { data, error } = await supabase.functions.invoke("send-campaign", { body });
  if (error) {
    // Pull the function's own error message out of the response when there is one.
    let msg = error.message;
    try {
      const ctx = (error as { context?: Response }).context;
      if (ctx && typeof ctx.json === "function") msg = (await ctx.json()).error || msg;
    } catch { /* keep default */ }
    if (body.team_campaign_id && msg === "campaign_id required") {
      msg = "The email sender is still the old version. Ask Lovable to deploy the send-campaign edge function, then try again.";
    }
    throw new Error(msg);
  }
  if (data?.error) throw new Error(data.error);
  return data;
}

interface Props {
  campaign: Campaign;
  onBack: () => void;
  onEdit: () => void;
  onChanged: () => void;
}

export function CampaignDetail({ campaign, onBack, onEdit, onChanged }: Props) {
  const { user } = useAuth();
  const isTeam = campaign.audience === "team";
  const target = isTeam ? { team_campaign_id: campaign.id } : { campaign_id: campaign.id };
  const updates = (campaign.team_updates ?? []) as unknown as TeamUpdate[];
  const [previewJob, setPreviewJob] = useState<JobKey>("admin");
  const { data: team } = useQuery({ queryKey: ["staff-team"], queryFn: loadTeam, enabled: isTeam });
  const jobLabel = (email: string) => {
    const member = team?.find((m) => m.state === "active" && m.email.toLowerCase() === email.toLowerCase());
    return member ? JOBS[jobOf(member.roles)].label : team ? "Not on the team now" : null;
  };
  const [recipients, setRecipients] = useState<Recipient[]>([]);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [pausedUntil, setPausedUntil] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [testEmail, setTestEmail] = useState(user?.email ?? "");
  const [testing, setTesting] = useState(false);
  const stopRef = useRef(false);
  const resumeTimer = useRef<number | null>(null);

  const fetchRecipients = useCallback(async () => {
    const { data, error } = await supabase
      .from("campaign_recipients")
      .select("*, invoices:quote_invoice_id(document_number)")
      .eq("campaign_id", campaign.id)
      .order("created_at");
    if (error) toast({ title: "Could not load recipients", description: error.message, variant: "destructive" });
    setRecipients((data as Recipient[]) || []);
    setLoading(false);
  }, [campaign.id]);

  useEffect(() => { fetchRecipients(); }, [fetchRecipients]);
  useEffect(() => () => {
    stopRef.current = true;
    if (resumeTimer.current) window.clearTimeout(resumeTimer.current);
  }, []);

  const real = recipients.filter((r) => r.error !== "Test email");
  const counts = {
    total: real.length,
    queued: real.filter((r) => r.status === "queued" || r.status === "sending").length,
    sent: real.filter((r) => r.status === "sent").length,
    failed: real.filter((r) => r.status === "failed").length,
    skipped: real.filter((r) => r.status === "skipped").length,
    opened: real.filter((r) => r.first_opened_at).length,
    quotes: real.filter((r) => r.quote_requested_at).length,
  };
  const done = counts.total - counts.queued;

  const runSending = async () => {
    setConfirmOpen(false);
    setSending(true);
    setPausedUntil(null);
    stopRef.current = false;
    resumeTimer.current = null;
    try {
      while (!stopRef.current) {
        const res = await invokeSend(target);
        await fetchRecipients();
        if (res.last_error && res.failed > 0 && res.sent === 0) {
          toast({ title: "Emails are failing", description: res.last_error, variant: "destructive" });
          break;
        }
        if (res.remaining === 0) {
          toast({ title: isTeam ? "Team email sent" : "Campaign sent", description: "All emails have gone out." });
          break;
        }
        if (res.paused) {
          // Wait for the hourly allowance, then carry on if the page is still open.
          const at = res.resume_at ?? new Date(Date.now() + 10 * 60 * 1000).toISOString();
          setPausedUntil(at);
          const wait = Math.max(5000, new Date(at).getTime() - Date.now());
          resumeTimer.current = window.setTimeout(() => { if (!stopRef.current) runSending(); }, wait);
          return;
        }
      }
    } catch (err) {
      toast({ title: "Sending stopped", description: err instanceof Error ? err.message : String(err), variant: "destructive" });
    } finally {
      if (!resumeTimer.current || stopRef.current) setSending(false);
      onChanged();
    }
  };

  const stopSending = () => {
    stopRef.current = true;
    if (resumeTimer.current) { window.clearTimeout(resumeTimer.current); resumeTimer.current = null; }
    setPausedUntil(null);
    setSending(false);
  };

  const sendTest = async () => {
    if (!testEmail.trim()) return;
    setTesting(true);
    try {
      await invokeSend({ ...target, test_email: testEmail.trim(), ...(isTeam && { test_job: previewJob }) });
      toast({ title: "Test email sent", description: `Check ${testEmail.trim()}.${isTeam ? "" : " Its catalogue link works like the real ones."}` });
      fetchRecipients();
    } catch (err) {
      toast({ title: "Test failed", description: err instanceof Error ? err.message : String(err), variant: "destructive" });
    } finally {
      setTesting(false);
    }
  };

  const retryFailed = async () => {
    const { error } = await supabase
      .from("campaign_recipients")
      .update({ status: "queued", error: null })
      .eq("campaign_id", campaign.id)
      .eq("status", "failed");
    if (error) { toast({ title: "Error", description: error.message, variant: "destructive" }); return; }
    if (campaign.status === "sent") await supabase.from("campaigns").update({ status: "sending" }).eq("id", campaign.id);
    await fetchRecipients();
    onChanged();
    toast({ title: "Failed emails are back in the queue", description: "Click Continue sending." });
  };

  const deleteCampaign = async () => {
    if (!confirm(isTeam ? `Delete "${campaign.name}"? Emails already sent stay in people's inboxes.` : `Delete "${campaign.name}"? Quotes already received stay in Invoices, but their catalogue links stop working.`)) return;
    const { error } = await supabase.from("campaigns").delete().eq("id", campaign.id);
    if (error) { toast({ title: "Error", description: error.message, variant: "destructive" }); return; }
    toast({ title: isTeam ? "Team email deleted" : "Campaign deleted" });
    onChanged();
    onBack();
  };

  const copyLink = (token: string) => {
    navigator.clipboard.writeText(`${SITE_URL}/c/${token}`);
    toast({ title: "Catalogue link copied", description: "You can also share it on WhatsApp." });
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start gap-3">
        <Button variant="ghost" size="sm" onClick={onBack}><ArrowLeft className="h-4 w-4 mr-1" /> All campaigns</Button>
        <div className="flex-1 min-w-[200px]">
          <h2 className="font-serif text-xl font-semibold">{campaign.name}</h2>
          {campaign.subject !== campaign.name && <p className="text-sm text-muted-foreground">Subject: {campaign.subject}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          {campaign.status === "draft" && !sending && (
            <Button variant="outline" size="sm" onClick={onEdit}><Pencil className="h-4 w-4 mr-1" /> Edit</Button>
          )}
          {!sending && <Button variant="ghost" size="sm" onClick={deleteCampaign}><Trash2 className="h-4 w-4 mr-1 text-destructive" /> Delete</Button>}
        </div>
      </div>

      <div className={`grid grid-cols-2 gap-3 ${isTeam ? "sm:grid-cols-3" : "sm:grid-cols-5"}`}>
        {[
          ["Recipients", counts.total],
          ["Sent", counts.sent],
          ...(isTeam ? [] : [["Opened link", counts.opened], ["Quote requests", counts.quotes]]),
          ["Failed / skipped", counts.failed + counts.skipped],
        ].map(([label, n]) => (
          <div key={label} className="rounded-md border p-3">
            <div className="text-xs text-muted-foreground">{label}</div>
            <div className="text-2xl font-semibold">{n}</div>
          </div>
        ))}
      </div>

      <div className="rounded-md border p-4 space-y-3">
        {counts.queued > 0 || sending ? (
          <>
            <div className="flex flex-wrap items-center gap-3">
              {sending ? (
                <Button variant="outline" onClick={stopSending}>Stop</Button>
              ) : (
                <Button onClick={() => setConfirmOpen(true)}>
                  <Send className="h-4 w-4 mr-2" />
                  {counts.sent > 0 ? `Continue sending (${counts.queued} left)` : `Send to ${counts.queued} recipient${counts.queued === 1 ? "" : "s"}`}
                </Button>
              )}
              <span className="text-sm text-muted-foreground">
                {pausedUntil
                  ? `Paused to stay under the mailbox's hourly limit. Continues at ${fmtTime(pausedUntil)} if you keep this page open.`
                  : sending ? "Sending one by one... keep this page open." : "Emails go out one at a time from hello@dreamnestrw.com."}
              </span>
              {sending && !pausedUntil && <Loader2 className="h-4 w-4 animate-spin" />}
            </div>
            {counts.total > 0 && <Progress value={(done / counts.total) * 100} />}
          </>
        ) : (
          <p className="text-sm">
            {counts.total === 0 ? "No recipients." : `Finished${campaign.sent_at ? ` on ${fmtTime(campaign.sent_at)}` : ""}.`}
          </p>
        )}
        {counts.failed > 0 && !sending && (
          <Button variant="outline" size="sm" onClick={retryFailed}><RotateCcw className="h-4 w-4 mr-1" /> Retry {counts.failed} failed</Button>
        )}
        <div className="flex flex-wrap items-center gap-2 border-t pt-3">
          <span className="text-sm">{isTeam ? `Send a test of the ${JOBS[previewJob].label} email to` : "Send a test to"}</span>
          <Input className="h-9 w-64" type="email" aria-label="Test email address" value={testEmail} onChange={(e) => setTestEmail(e.target.value)} />
          <Button variant="outline" size="sm" onClick={sendTest} disabled={testing || !testEmail.trim()}>
            {testing ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <Mail className="h-4 w-4 mr-1" />} Send test
          </Button>
        </div>
      </div>

      {isTeam && <TeamEmailPreview subject={campaign.subject} message={campaign.message} updates={updates} job={previewJob} onJob={setPreviewJob} />}

      <div className="rounded-md border overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Recipient</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Sent</TableHead>
              {!isTeam && <>
                <TableHead>Opened link</TableHead>
                <TableHead>Quote</TableHead>
                <TableHead className="w-12"></TableHead>
              </>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? (
              <TableRow><TableCell colSpan={6} className="text-center py-8 text-muted-foreground">Loading...</TableCell></TableRow>
            ) : recipients.map((r) => (
              <TableRow key={r.id}>
                <TableCell>
                  <div className="font-medium">{r.company_name || r.greeting_name || r.email}</div>
                  <div className="text-xs text-muted-foreground break-all">{r.greeting_name && r.company_name ? `${r.greeting_name} · ` : ""}{r.email}{isTeam && jobLabel(r.email) && ` · ${jobLabel(r.email)}`}</div>
                </TableCell>
                <TableCell>
                  {statusBadge(r.status, r.error)}
                  {r.status === "failed" && r.error && <div className="text-xs text-destructive mt-1 max-w-[220px] truncate" title={r.error}>{r.error}</div>}
                  {r.status === "skipped" && r.error && r.error !== "Test email" && <div className="text-xs text-muted-foreground mt-1">{r.error}</div>}
                </TableCell>
                <TableCell className="text-sm whitespace-nowrap">{fmtTime(r.sent_at)}</TableCell>
                {!isTeam && <>
                  <TableCell className="text-sm whitespace-nowrap">
                    {r.first_opened_at ? <>{fmtTime(r.last_opened_at)}{r.open_count > 1 && <span className="text-muted-foreground"> ({r.open_count}×)</span>}</> : "—"}
                  </TableCell>
                  <TableCell className="text-sm">
                    {r.quote_requested_at ? (
                      <Link to="/admin/invoices" className="text-primary hover:underline whitespace-nowrap">{r.invoices?.document_number ?? "View"}</Link>
                    ) : "—"}
                  </TableCell>
                  <TableCell>
                    {campaign.include_catalogue && (
                      <Button variant="ghost" size="icon" aria-label="Copy catalogue link" title="Copy catalogue link" onClick={() => copyLink(r.token)}>
                        <Copy className="h-4 w-4" />
                      </Button>
                    )}
                  </TableCell>
                </>}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Send {counts.queued} email{counts.queued === 1 ? "" : "s"}?</AlertDialogTitle>
            <AlertDialogDescription>
              Each person gets their own email from hello@dreamnestrw.com. To protect your mailbox, about 40 go out per hour; larger lists continue automatically while this page stays open. Emails that have been sent can't be recalled.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={runSending}>Send now</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

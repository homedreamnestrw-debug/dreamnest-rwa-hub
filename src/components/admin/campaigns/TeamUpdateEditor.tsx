import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Loader2, Pencil, Plus } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import type { Json, TablesInsert } from "@/integrations/supabase/types";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/hooks/use-toast";
import { JOBS, jobOf, loadTeam, memberName, type JobKey } from "@/lib/staffTeam";
import { AREAS, DEFAULT_MESSAGE, DEFAULT_SUBJECT, loadReadiness, plain, UPDATE_LIBRARY, updatesFor, type TeamUpdate, type UpdateJob } from "@/lib/teamUpdates";
import type { Campaign } from "./CampaignEditor";
import { TeamEmailPreview } from "./TeamEmailPreview";

interface Props {
  campaign: Campaign | null;
  /** Team emails that already went out, to leave their updates unticked. */
  previous: Campaign[];
  onClose: () => void;
  onSaved: (id: string) => void | Promise<void>;
}

const saved = (c: Campaign | null) => (c?.team_updates ?? []) as unknown as TeamUpdate[];
const SHORT: Record<UpdateJob, string> = { sales: "Sales", stock: "Stock managers" };
const forWhom = (jobs: UpdateJob[]) => ["Admins", ...jobs.map((j) => SHORT[j])].join(", ");

function UpdateFields({ update, onChange }: { update: TeamUpdate; onChange: (u: TeamUpdate) => void }) {
  const id = (name: string) => `${update.id}-${name}`;
  const toggleJob = (job: UpdateJob, on: boolean) =>
    onChange({ ...update, jobs: (["sales", "stock"] as UpdateJob[]).filter((j) => (j === job ? on : update.jobs.includes(j))) });
  return (
    <div className="space-y-3 rounded-md bg-muted/40 p-3">
      <div><Label htmlFor={id("title")}>Title</Label><Input id={id("title")} value={update.title} onChange={(e) => onChange({ ...update, title: e.target.value })} /></div>
      <div><Label htmlFor={id("what")}>What changed</Label><Textarea id={id("what")} rows={3} value={update.what} onChange={(e) => onChange({ ...update, what: e.target.value })} /></div>
      <div><Label htmlFor={id("helps")}>How it helps</Label><Textarea id={id("helps")} rows={2} value={update.helps} onChange={(e) => onChange({ ...update, helps: e.target.value })} /></div>
      <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
        <div className="w-48">
          <Label htmlFor={id("area")}>Page</Label>
          <Select value={update.area} onValueChange={(area) => onChange({ ...update, area })}>
            <SelectTrigger id={id("area")}><SelectValue /></SelectTrigger>
            <SelectContent>{Object.entries(AREAS).map(([key, a]) => <SelectItem key={key} value={key}>{a.label}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <fieldset className="flex flex-wrap items-center gap-4 pb-2 text-sm">
          <legend className="sr-only">Who else gets it</legend>
          <span className="text-muted-foreground">Admins always get it. Also:</span>
          {(["sales", "stock"] as UpdateJob[]).map((job) => (
            <label key={job} className="flex items-center gap-2">
              <Checkbox checked={update.jobs.includes(job)} onCheckedChange={(on) => toggleJob(job, on === true)} /> {SHORT[job]}
            </label>
          ))}
        </fieldset>
      </div>
    </div>
  );
}

/** Chooses which admin updates to tell the team about. Each person gets only what concerns their job. */
export function TeamUpdateEditor({ campaign, previous, onClose, onSaved }: Props) {
  const [subject, setSubject] = useState(campaign?.subject ?? DEFAULT_SUBJECT);
  const [message, setMessage] = useState(campaign?.message ?? DEFAULT_MESSAGE);
  // Saved text wins over the ready-made text, so an edited draft opens as it was left.
  const [updates, setUpdates] = useState<TeamUpdate[]>(() => {
    const mine = saved(campaign);
    return [...UPDATE_LIBRARY.map((u) => mine.find((m) => m.id === u.id) ?? plain(u)), ...mine.filter((m) => !UPDATE_LIBRARY.some((u) => u.id === m.id))];
  });
  const [choice, setChoice] = useState<Record<string, boolean>>({});
  const [left, setLeft] = useState<Set<string> | null>(null); // emails not to write to; null until changed
  const [editing, setEditing] = useState<string | null>(null);
  const [job, setJob] = useState<JobKey>("admin");
  const [saving, setSaving] = useState(false);

  const { data: ready, isError: readyFailed } = useQuery({ queryKey: ["team-updates-ready"], queryFn: loadReadiness });
  const { data: team, error: teamError } = useQuery({ queryKey: ["staff-team"], queryFn: loadTeam });
  const { data: queued, error: queuedError } = useQuery({
    queryKey: ["team-email-queued", campaign?.id], enabled: !!campaign, gcTime: 0,
    queryFn: async () => {
      const { data, error } = await supabase.from("campaign_recipients").select("email").eq("campaign_id", campaign!.id).eq("status", "queued");
      if (error) throw error;
      return data.map((r) => r.email.toLowerCase());
    },
  });

  const sentOn = useMemo(() => {
    const dates: Record<string, string> = {};
    for (const c of previous) for (const u of saved(c)) dates[u.id] ??= c.sent_at ?? c.updated_at;
    return dates;
  }, [previous]);
  const notLive = useMemo(() => new Set(ready?.notLive), [ready]);
  const isOn = (u: TeamUpdate) =>
    choice[u.id] ?? (campaign ? saved(campaign).some((s) => s.id === u.id) : !sentOn[u.id] && !notLive.has(u.id));
  const chosen = updates.filter(isOn);

  const people = (team ?? []).filter((m) => m.state === "active").map((m) => ({ ...m, email: m.email.toLowerCase() }));
  const waiting = (team ?? []).length - people.length;
  const skipped = left ?? new Set(campaign && queued ? people.filter((m) => !queued.includes(m.email)).map((m) => m.email) : []);
  const countFor = (m: (typeof people)[number]) => updatesFor(chosen, jobOf(m.roles)).length;
  const receivers = people.filter((m) => !skipped.has(m.email) && countFor(m) > 0);

  const change = (u: TeamUpdate) => setUpdates((all) => all.map((x) => (x.id === u.id ? u : x)));
  const addOwn = () => {
    const u: TeamUpdate = { id: `own-${crypto.randomUUID()}`, area: "other", title: "", what: "", helps: "", jobs: ["sales", "stock"] };
    setUpdates((all) => [...all, u]);
    setChoice((c) => ({ ...c, [u.id]: true }));
    setEditing(u.id);
  };
  const togglePerson = (email: string, on: boolean) => {
    const next = new Set(skipped);
    if (on) next.delete(email); else next.add(email);
    setLeft(next);
  };

  const loading = !team || !ready || (!!campaign && !queued);
  const failed = teamError ?? queuedError;

  const save = async () => {
    const unfinished = chosen.find((u) => !u.title.trim() || !u.what.trim());
    if (unfinished) {
      setEditing(unfinished.id);
      toast({ title: "Give each update a title and say what changed", variant: "destructive" });
      return;
    }
    if (!subject.trim()) { toast({ title: "Add an email subject", variant: "destructive" }); return; }
    setSaving(true);
    try {
      const payload: TablesInsert<"campaigns"> = {
        name: subject.trim(), subject: subject.trim(), message: message.trim(), audience: "team",
        include_catalogue: false, team_updates: chosen.map(plain) as unknown as Json,
      };
      let id = campaign?.id;
      if (id) {
        // Only a draft: another admin may have started sending it.
        const { data, error } = await supabase.from("campaigns").update(payload).eq("id", id).eq("status", "draft").select("id");
        if (error) throw error;
        if (!data.length) throw new Error("This email has already started sending and can't be changed.");
        const { error: clearError } = await supabase.from("campaign_recipients").delete().eq("campaign_id", id).eq("status", "queued");
        if (clearError) throw clearError;
      } else {
        const { data, error } = await supabase.from("campaigns").insert(payload).select("id").single();
        if (error) throw error;
        id = data.id;
      }
      const { error } = await supabase.from("campaign_recipients")
        .insert(receivers.map((m) => ({ campaign_id: id!, email: m.email, greeting_name: m.full_name?.trim() || null })));
      if (error) {
        if (!campaign) await supabase.from("campaigns").delete().eq("id", id);
        throw error;
      }
      toast({ title: "Team email saved", description: "Nothing has been sent yet." });
      await onSaved(id);
    } catch (err) {
      toast({ title: "Could not save the email", description: (err as { message?: string })?.message ?? String(err), variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <Button variant="ghost" size="sm" className="-ml-3" onClick={onClose}><ArrowLeft className="mr-1 h-4 w-4" /> Campaigns</Button>
        <h1 className="font-serif text-2xl font-semibold">Email the team</h1>
        <p className="text-sm text-muted-foreground">Admins get every update you choose. The others get only what concerns their job.</p>
      </div>

      {ready && !ready.canSave && (
        <p role="alert" className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          You can look around, but saving needs the database update for team emails. Run it in the Supabase SQL Editor, then reload this page.
        </p>
      )}
      {readyFailed && <p role="alert" className="text-sm text-destructive">Could not check the database. Reload the page to try again.</p>}
      {failed && <p role="alert" className="text-sm text-destructive">{failed.message}</p>}

      <div className="grid items-start gap-6 xl:grid-cols-2">
        <div className="min-w-0 space-y-6">
          <section className="space-y-3">
            <div><Label htmlFor="team-subject">Subject</Label><Input id="team-subject" value={subject} onChange={(e) => setSubject(e.target.value)} /></div>
            <div>
              <Label htmlFor="team-message">Message above the updates</Label>
              <Textarea id="team-message" rows={6} value={message} onChange={(e) => setMessage(e.target.value)} />
              <p className="mt-1 text-xs text-muted-foreground">The email starts with "Hello" and the person's name.</p>
            </div>
          </section>

          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-semibold">Updates ({chosen.length} chosen)</h2>
              <Button type="button" variant="outline" size="sm" onClick={addOwn}><Plus className="mr-1 h-4 w-4" /> Add your own</Button>
            </div>
            <div className="rounded-md border">
              {Object.entries(AREAS).map(([key, area]) => {
                const rows = updates.filter((u) => u.area === key);
                return rows.length > 0 && (
                  <div key={key} className="border-b p-3 last:border-b-0">
                    <h3 className="mb-1 text-sm font-semibold">{area.label}</h3>
                    <ul>
                      {rows.map((u) => (
                        <li key={u.id} className="py-1.5">
                          <div className="flex items-start gap-3">
                            <Checkbox id={`pick-${u.id}`} className="mt-0.5" checked={isOn(u)} onCheckedChange={(on) => setChoice((c) => ({ ...c, [u.id]: on === true }))} />
                            <label htmlFor={`pick-${u.id}`} className="min-w-0 flex-1 cursor-pointer text-sm">
                              {u.title || "New update"}
                              <span className="block text-xs text-muted-foreground">{forWhom(u.jobs)}</span>
                              {notLive.has(u.id) && <span className="block text-xs text-amber-800">Not visible to the team yet: its database update has not been run.</span>}
                              {sentOn[u.id] && <span className="block text-xs text-muted-foreground">Already emailed on {new Date(sentOn[u.id]).toLocaleDateString("en-GB")}</span>}
                            </label>
                            <Button type="button" variant="ghost" size="sm" aria-expanded={editing === u.id} aria-label={`Edit ${u.title || "new update"}`} onClick={() => setEditing(editing === u.id ? null : u.id)}>
                              {editing === u.id ? "Done" : <Pencil className="h-4 w-4" />}
                            </Button>
                          </div>
                          {editing === u.id && <UpdateFields update={u} onChange={change} />}
                        </li>
                      ))}
                    </ul>
                  </div>
                );
              })}
            </div>
          </section>

          <section className="space-y-3">
            <h2 className="text-base font-semibold">Who gets it ({receivers.length})</h2>
            <ul className="divide-y rounded-md border">
              {people.map((m) => {
                const n = countFor(m);
                return (
                  <li key={m.email}>
                    <label className="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm">
                      <Checkbox checked={!skipped.has(m.email) && n > 0} disabled={n === 0} onCheckedChange={(on) => togglePerson(m.email, on === true)} />
                      <span className="min-w-0 flex-1">
                        {memberName(m)}
                        <span className="block truncate text-xs text-muted-foreground">{JOBS[jobOf(m.roles)].label} · {m.email}</span>
                      </span>
                      <span className="whitespace-nowrap text-xs text-muted-foreground">{n === 0 ? "Nothing for this job" : `${n} update${n === 1 ? "" : "s"}`}</span>
                    </label>
                  </li>
                );
              })}
              {!team && !teamError && <li className="p-3 text-sm text-muted-foreground">Loading the team...</li>}
            </ul>
            {waiting > 0 && <p className="text-xs text-muted-foreground">{waiting} invited or paused {waiting === 1 ? "person gets" : "people get"} no email.</p>}
          </section>

          <div className="space-y-2">
            <Button className="w-full sm:w-auto" onClick={save} disabled={saving || loading || !ready?.canSave || receivers.length === 0}>
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Save for {receivers.length} {receivers.length === 1 ? "person" : "people"}
            </Button>
            <p className="text-xs text-muted-foreground">Saving doesn't send anything. On the next page you can send yourself a test, then send it to the team.</p>
          </div>
        </div>

        <div className="min-w-0 xl:sticky xl:top-20">
          <TeamEmailPreview subject={subject} message={message} updates={chosen} job={job} onJob={setJob} />
        </div>
      </div>
    </div>
  );
}

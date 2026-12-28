import { useMemo, useState, type FormEvent, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { format, formatDistanceToNow } from "date-fns";
import { Check, Copy, History, MessageCircle, UserPlus, X } from "lucide-react";
import { toast } from "sonner";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { AskDaysOff, DaysOffList, DaysOffRequests, useDaysOff } from "@/components/admin/DaysOff";
import { kigaliToday } from "@/components/admin/calendar/agenda";
import { StaffResults } from "@/components/admin/StaffResults";
import { plural } from "@/components/admin/WorkList";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/contexts/AuthContext";
import { useIsMobile } from "@/hooks/use-mobile";
import { useLocations } from "@/hooks/useLocations";
import {
  addMember, cancelInvite, initials, inviteMessage, jobOf, JOBS, JOB_KEYS, loadStaffHistory, loadTeam, memberName, removeMember, setPaused, sortTeam, updateMember,
  type JobKey, type TeamMember,
} from "@/lib/staffTeam";
import { daysInYear } from "@/lib/daysOff";
import { loadLimits, saveLimit } from "@/lib/discountLimit";
import { cn } from "@/lib/utils";

const JOB_STYLE: Record<JobKey, string> = {
  admin: "bg-primary text-primary-foreground",
  sales: "bg-sky-100 text-sky-900",
  stock: "bg-green-100 text-green-900",
  both: "bg-teal-100 text-teal-900",
};
// Not the user id: an invited person has none until they join.
const keyOf = (m: TeamMember) => m.email;

function Tag({ member }: { member: TeamMember }) {
  const job = jobOf(member.roles);
  const [text, style] =
    member.state === "paused" ? ["Paused", "bg-muted text-foreground"]
    : member.state === "invited" ? ["Invited", "bg-amber-100 text-amber-900"]
    : member.state === "signed_up" ? ["Waiting for you", "bg-red-100 text-red-900"]
    : [JOBS[job].label, JOB_STYLE[job]];
  return <span className={cn("inline-block whitespace-nowrap rounded-md px-2 py-1 text-xs font-semibold", style)}>{text}</span>;
}

function seen(m: TeamMember, isMe: boolean): string {
  const ago = (date: string) => formatDistanceToNow(new Date(date), { addSuffix: true });
  if (isMe) return "Active now";
  if (m.state === "invited") return `Invited ${ago(m.since)}`;
  if (m.state === "signed_up") return "Has signed up";
  return m.last_seen ? `Last seen ${ago(m.last_seen)}` : "Not signed in yet";
}

function Choice({ on, onClick, children, className }: { on: boolean; onClick: () => void; children: ReactNode; className?: string }) {
  return (
    <button type="button" role="radio" aria-checked={on} onClick={onClick}
      className={cn("rounded-lg border bg-card text-left text-sm transition-colors hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        on && "border-primary bg-primary/5 ring-1 ring-primary", className)}>
      {children}
    </button>
  );
}

const LIMITS = [0, 5, 10, 20];
const limitLabel = (max: number | null) => (max === null ? "No limit" : max === 0 ? "None" : `${max}%`);

/** limit: undefined while the database does not have discount limits yet. */
function PersonForm({ member, isMe, limit, onDone }: { member?: TeamMember; isMe?: boolean; limit?: number | null; onDone: (invited?: string) => void }) {
  const { data: locations = [] } = useLocations();
  const queryClient = useQueryClient();
  const [email, setEmail] = useState("");
  const [name, setName] = useState(member?.full_name ?? "");
  const [phone, setPhone] = useState(member?.phone ?? "");
  const [job, setJob] = useState<JobKey>(member ? jobOf(member.roles) : "sales");
  const [branch, setBranch] = useState<string | null>(member?.location_id ?? null);
  const [maxDiscount, setMaxDiscount] = useState<number | null>(limit ?? null);
  const askLimit = limit !== undefined && JOBS[job].roles.includes("staff");
  const limits = [...new Set([...LIMITS, ...(limit != null ? [limit] : [])])].sort((a, b) => a - b);
  // A closed branch is not in the list, but stays visible for someone who still has it.
  const branches = [{ id: null as string | null, name: "All branches" }, ...locations,
    ...(member?.location_id && !locations.some((l) => l.id === member.location_id) ? [{ id: member.location_id, name: "Closed branch" }] : [])];

  const save = useMutation({
    mutationFn: async () => {
      const location = job === "admin" ? null : branch;
      if (member) {
        await updateMember(member.user_id!, JOBS[job].roles, location, name, phone);
        if (askLimit && maxDiscount !== limit) await saveLimit(member.email, maxDiscount);
        return "saved" as const;
      }
      const result = await addMember(email, JOBS[job].roles, location);
      if (askLimit) {
        await saveLimit(email, maxDiscount).catch(() => toast.error("Added, but the largest discount was not saved. Open the person and choose it again."));
      }
      return result;
    },
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: ["staff"] });
      if (result === "saved") toast.success("Saved");
      if (result === "added") toast.success("Added to the team");
      onDone(result === "invited" ? email.trim().toLowerCase() : undefined);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <form className="space-y-5" onSubmit={(e: FormEvent) => { e.preventDefault(); save.mutate(); }}>
      {member ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5"><Label htmlFor="staff-name">Name</Label><Input id="staff-name" value={name} onChange={(e) => setName(e.target.value)} /></div>
          <div className="space-y-1.5"><Label htmlFor="staff-phone">Phone</Label><Input id="staff-phone" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} /></div>
        </div>
      ) : (
        <div className="space-y-1.5">
          <Label htmlFor="staff-email">Email</Label>
          <Input id="staff-email" type="email" required autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} />
          <p className="text-xs text-muted-foreground">No account yet? They join the team when they sign up with this email.</p>
        </div>
      )}
      {isMe ? (
        <p className="text-sm text-muted-foreground">You are an admin. Only another admin can change that.</p>
      ) : (
        <div role="radiogroup" aria-label="What will they do?" className="space-y-2">
          <p className="text-sm font-medium">What will they do?</p>
          {JOB_KEYS.map((key) => (
            <Choice key={key} on={job === key} onClick={() => setJob(key)} className="block w-full p-3">
              <span className="block font-semibold">{JOBS[key].label}</span>
              <span className="text-xs text-muted-foreground">{JOBS[key].summary}</span>
            </Choice>
          ))}
        </div>
      )}
      {job !== "admin" && branches.length > 2 && (
        <div role="radiogroup" aria-label="Branch" className="space-y-2">
          <p className="text-sm font-medium">Branch</p>
          <div className="flex flex-wrap gap-2">
            {branches.map((l) => <Choice key={l.id ?? "all"} on={branch === l.id} onClick={() => setBranch(l.id)} className="px-3 py-2">{l.name}</Choice>)}
          </div>
        </div>
      )}
      {askLimit && (
        <div role="radiogroup" aria-label="Largest discount they can give" className="space-y-2">
          <p className="text-sm font-medium">Largest discount they can give</p>
          <div className="flex flex-wrap gap-2">
            {[...limits, null].map((max) => <Choice key={limitLabel(max)} on={maxDiscount === max} onClick={() => setMaxDiscount(max)} className="px-3 py-2">{limitLabel(max)}</Choice>)}
          </div>
          <p className="text-xs text-muted-foreground">{maxDiscount === null ? "They can sell at any price without asking." : "Above this, an admin has to approve the sale."}</p>
        </div>
      )}
      <Button type="submit" className="w-full" disabled={save.isPending || (!member && !email.trim())}>
        {save.isPending ? "Saving..." : member ? "Save" : "Add to the team"}
      </Button>
    </form>
  );
}

function InviteActions({ email }: { email: string }) {
  const copy = async () => {
    try { await navigator.clipboard.writeText(inviteMessage(email)); toast.success("Invitation copied"); }
    catch { toast.error("Could not copy. Use WhatsApp instead."); }
  };
  return (
    <div className="space-y-3">
      <p className="whitespace-pre-line break-words rounded-lg bg-muted p-3 text-sm">{inviteMessage(email)}</p>
      <div className="flex flex-wrap gap-2">
        <Button asChild className="flex-1">
          <a href={`https://wa.me/?text=${encodeURIComponent(inviteMessage(email))}`} target="_blank" rel="noopener noreferrer"><MessageCircle className="mr-2 h-4 w-4" />Send on WhatsApp</a>
        </Button>
        <Button variant="outline" className="flex-1" onClick={copy}><Copy className="mr-2 h-4 w-4" />Copy</Button>
      </div>
    </div>
  );
}

function PersonDaysOff({ user, name }: { user: string; name: string }) {
  const { data, isError } = useDaysOff();
  if (isError) return null; // before the database update
  const rows = data?.filter((d) => d.user_id === user) ?? [];
  return (
    <div>
      <div className="mb-1 flex items-center justify-between gap-2">
        <h3 className="text-sm font-medium text-muted-foreground">Days off</h3>
        <AskDaysOff approved person={{ id: user, name }} />
      </div>
      <DaysOffList rows={rows} asAdmin empty="Nothing planned." />
      <p className="text-xs text-muted-foreground">{plural(daysInYear(rows, kigaliToday().slice(0, 4)), "day")} off this year, weekends included</p>
    </div>
  );
}

type Ask = { kind: "remove" | "pause" | "cancel"; member: TeamMember };

function PersonDetails({ member, isMe, branch, limit, onEdit, onAsk }: {
  member: TeamMember; isMe: boolean; branch: string; limit?: number | null; onEdit: () => void; onAsk: (ask: Ask) => void;
}) {
  const queryClient = useQueryClient();
  const job = JOBS[jobOf(member.roles)];
  const letIn = useMutation({
    mutationFn: async () => {
      if (member.state === "paused") await setPaused(member.user_id!, false);
      else await addMember(member.email, member.roles, member.location_id);
    },
    onSuccess: () => { toast.success(member.state === "paused" ? "Access given back" : "Added to the team"); void queryClient.invalidateQueries({ queryKey: ["staff"] }); },
    onError: (e: Error) => toast.error(e.message),
  });
  const onTeam = !!member.user_id;
  const discount = limit === undefined || !job.roles.includes("staff") ? null
    : limit === null ? "Give any discount" : limit > 0 ? `Give discounts up to ${limit}%` : "Give discounts";
  const can = discount && limit !== 0 ? [job.can[0], discount, ...job.can.slice(1)] : job.can;
  const cannot = discount && limit === 0 ? [discount, ...job.cannot] : job.cannot;

  return (
    <div className="space-y-4">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="break-words font-semibold">{memberName(member)}{isMe && " (you)"}</h2>
          <p className="text-sm text-muted-foreground">{job.label} · {branch}</p>
          {member.full_name?.trim() && <p className="break-all text-sm text-muted-foreground">{member.email}</p>}
          {member.phone && <a href={`tel:${member.phone}`} className="text-sm underline underline-offset-2">{member.phone}</a>}
        </div>
        {onTeam && <Button size="sm" variant="outline" onClick={onEdit}>Edit</Button>}
      </div>

      {member.state === "paused" && (
        <div className="space-y-3 rounded-lg bg-muted p-3 text-sm">
          <p>Access is paused. {memberName(member)} can still shop, but cannot open the admin pages.</p>
          <Button className="w-full" onClick={() => letIn.mutate()} disabled={letIn.isPending}>Give access back</Button>
        </div>
      )}
      {member.state === "signed_up" && (
        <div className="space-y-3 rounded-lg bg-muted p-3 text-sm">
          <p>Someone signed up with this email. Check with the person that it was them, then let them in.</p>
          <Button className="w-full" onClick={() => letIn.mutate()} disabled={letIn.isPending}>Let them in</Button>
        </div>
      )}
      {member.state === "invited" && <InviteActions email={member.email} />}

      <div>
        <h3 className="mb-1 text-sm font-medium text-muted-foreground">Can do</h3>
        <ul className="divide-y text-sm">
          {can.map((t) => <li key={t} className="flex gap-2 py-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-green-700" />{t}</li>)}
        </ul>
      </div>
      {cannot.length > 0 && (
        <div>
          <h3 className="mb-1 text-sm font-medium text-muted-foreground">Cannot do</h3>
          <ul className="divide-y text-sm">
            {cannot.map((t) => <li key={t} className="flex gap-2 py-2"><X className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />{t}</li>)}
            {member.location_id && <li className="flex gap-2 py-2"><X className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />Change the stock count of another branch</li>}
          </ul>
        </div>
      )}

      {onTeam && <StaffResults user={member.user_id!} />}
      {member.state === "active" && <PersonDaysOff user={member.user_id!} name={memberName(member)} />}

      {!isMe && (
        <div className="flex gap-2">
          {!onTeam && <Button variant="outline" className="flex-1 text-destructive" onClick={() => onAsk({ kind: "cancel", member })}>Cancel invitation</Button>}
          {member.state === "active" && <Button variant="outline" className="flex-1" onClick={() => onAsk({ kind: "pause", member })}>Pause access</Button>}
          {onTeam && <Button variant="outline" className="flex-1 text-destructive" onClick={() => onAsk({ kind: "remove", member })}>Remove from team</Button>}
        </div>
      )}
    </div>
  );
}

const ASK_TEXT: Record<Ask["kind"], { title: (name: string) => string; text: string; button: string; done: string }> = {
  remove: { title: (n) => `Remove ${n} from the team?`, text: "They lose access to the admin pages now. Their shop account and past sales stay.", button: "Remove", done: "Removed from the team" },
  pause: { title: (n) => `Pause access for ${n}?`, text: "They cannot open the admin pages until you give access back. Their job and branch are kept.", button: "Pause", done: "Access paused" },
  cancel: { title: (n) => `Cancel the invitation for ${n}?`, text: "If they sign up later, they will be a normal customer.", button: "Cancel invitation", done: "Invitation cancelled" },
};

function StaffHistory() {
  const { data, isError, isLoading } = useQuery({ queryKey: ["staff", "history"], queryFn: loadStaffHistory });
  if (isLoading) return <p className="py-6 text-sm text-muted-foreground">Loading...</p>;
  if (isError) return <p className="py-6 text-sm">The history could not be loaded.</p>;
  if (!data?.length) return <p className="py-6 text-sm text-muted-foreground">Changes made on this page from now on are listed here.</p>;
  return (
    <ul className="divide-y text-sm">
      {data.map((c) => (
        <li key={c.id} className="py-3">
          <p><span className="font-semibold">{c.person}</span> · {c.action}</p>
          {c.detail && <p>{c.detail}</p>}
          <p className="text-xs text-muted-foreground">{format(new Date(c.created_at), "d MMM yyyy, HH:mm")}{c.changed_by && ` · by ${c.changed_by}`}</p>
        </li>
      ))}
    </ul>
  );
}

export default function Staff() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const narrow = useIsMobile(1024);
  const { data: locations = [] } = useLocations();
  const [selected, setSelected] = useState<string | null>(null);
  const [dialog, setDialog] = useState<"add" | "edit" | "history" | null>(null);
  const [invited, setInvited] = useState<string | null>(null);
  const [ask, setAsk] = useState<Ask | null>(null);

  const { data, isLoading, error } = useQuery({ queryKey: ["staff", "team"], queryFn: loadTeam, retry: false });
  const { data: limits } = useQuery({ queryKey: ["staff", "limits"], queryFn: loadLimits, retry: false });
  const limitOf = (m: TeamMember) => limits && (limits.get(m.user_id ?? m.email.toLowerCase()) ?? null);
  const team = useMemo(() => sortTeam(data ?? [], user?.id), [data, user?.id]);
  // On a wide screen someone is always open next to the list; on a phone only after a tap.
  const current = team.find((m) => keyOf(m) === selected) ?? (narrow ? undefined : team[0]);
  const isMe = (m: TeamMember) => !!m.user_id && m.user_id === user?.id;
  const branchOf = (m: TeamMember) => m.roles.includes("admin") || !m.location_id
    ? "All branches" : locations.find((l) => l.id === m.location_id)?.name ?? "Closed branch";

  const confirm = useMutation({
    mutationFn: async ({ kind, member }: Ask) => {
      if (kind === "remove") await removeMember(member.user_id!);
      else if (kind === "pause") await setPaused(member.user_id!, true);
      else await cancelInvite(member.email);
    },
    onSuccess: (_d, { kind }) => { toast.success(ASK_TEXT[kind].done); if (kind !== "pause") setSelected(null); },
    onError: (e: Error) => toast.error(e.message),
    onSettled: () => { setAsk(null); void queryClient.invalidateQueries({ queryKey: ["staff"] }); },
  });

  const details = current && (
    <PersonDetails key={keyOf(current)} member={current} isMe={isMe(current)} branch={branchOf(current)} limit={limitOf(current)} onEdit={() => setDialog("edit")} onAsk={setAsk} />
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="mr-auto basis-full font-serif sm:basis-auto text-2xl font-semibold">Your team</h1>
        <Button variant="outline" onClick={() => setDialog("history")}><History className="mr-2 h-4 w-4" />History</Button>
        <Button onClick={() => { setInvited(null); setDialog("add"); }}><UserPlus className="mr-2 h-4 w-4" />Add a person</Button>
      </div>

      <DaysOffRequests />

      {error ? (
        <div className="rounded-xl border bg-card p-6 text-sm">{(error as Error).message}</div>
      ) : isLoading ? (
        <p className="py-10 text-center text-muted-foreground">Loading...</p>
      ) : (
        <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
          <ul className="rounded-xl border bg-card p-1.5">
            {team.map((m) => (
              <li key={keyOf(m)} className="border-t first:border-t-0">
                <button type="button" onClick={() => setSelected(keyOf(m))} aria-current={m === current || undefined}
                  className={cn("flex w-full items-center gap-3 rounded-lg p-3 text-left hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", !narrow && m === current && "bg-muted")}>
                  <span aria-hidden className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-primary/10 text-sm font-semibold text-primary">{initials(memberName(m))}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{memberName(m)}{isMe(m) && " (you)"}</span>
                    <span className="block truncate text-xs text-muted-foreground">{branchOf(m)} · {seen(m, isMe(m))}</span>
                  </span>
                  <Tag member={m} />
                </button>
              </li>
            ))}
          </ul>
          {!narrow && details && <aside className="rounded-xl border bg-card p-4">{details}</aside>}
        </div>
      )}

      <Dialog open={narrow && !!current && dialog === null && !ask} onOpenChange={(open) => { if (!open) setSelected(null); }}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          <DialogHeader className="sr-only"><DialogTitle>Team member</DialogTitle><DialogDescription>Access and details</DialogDescription></DialogHeader>
          <div className="pt-4">{details}</div>
        </DialogContent>
      </Dialog>

      <Dialog open={dialog !== null} onOpenChange={(open) => { if (!open) setDialog(null); }}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{dialog === "history" ? "History of changes" : dialog === "edit" ? "Edit" : invited ? "Send the invitation" : "Add a person"}</DialogTitle>
            <DialogDescription className={invited && dialog === "add" ? undefined : "sr-only"}>
              {invited ? "They have no account yet. Send them this message:" : "Team access"}
            </DialogDescription>
          </DialogHeader>
          {dialog === "history" && <StaffHistory />}
          {dialog === "add" && (invited ? <InviteActions email={invited} />
            : <PersonForm limit={limits && 10} onDone={(email) => { if (email) setInvited(email); else setDialog(null); }} />)}
          {dialog === "edit" && current && <PersonForm member={current} isMe={isMe(current)} limit={limitOf(current)} onDone={() => setDialog(null)} />}
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!ask} onOpenChange={(open) => { if (!open) setAsk(null); }}>
        {ask && (
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{ASK_TEXT[ask.kind].title(memberName(ask.member))}</AlertDialogTitle>
              <AlertDialogDescription>{ASK_TEXT[ask.kind].text}</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Go back</AlertDialogCancel>
              <AlertDialogAction disabled={confirm.isPending} onClick={(e) => { e.preventDefault(); confirm.mutate(ask); }}>{ASK_TEXT[ask.kind].button}</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        )}
      </AlertDialog>
    </div>
  );
}

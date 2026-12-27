import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { format, nextMonday, parseISO } from "date-fns";
import { Loader2, Paperclip } from "lucide-react";
import { toast } from "sonner";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";
import { dayKey, isShopEntry, plusDays, whoText, type CalendarItem } from "./agenda";
import { KINDS, LINKS, PRIORITIES, kindInfo, type Kind, type Priority, type Recurrence } from "./types";
import type { CalendarActions, StaffMember } from "./useCalendarData";

const WEEKDAYS = [["Mon", 1], ["Tue", 2], ["Wed", 3], ["Thu", 4], ["Fri", 5], ["Sat", 6], ["Sun", 0]] as const;
const UNITS: Record<Recurrence, string> = { daily: "days", weekly: "weeks", monthly: "months", yearly: "years" };
const DAY = 1440;

/** Who does it: a person, the whole team, or nobody yet. */
const TEAM = "team";
const NOBODY = "nobody";

const reminderText = (minutes: number | null, timed: boolean) => {
  if (minutes === null) return "No";
  if (!minutes) return timed ? "At the time" : "Same morning";
  if (minutes % DAY === 0) return `${minutes / DAY} ${minutes === DAY ? "day" : "days"} before`;
  return minutes % 60 === 0 ? `${minutes / 60} ${minutes === 60 ? "hour" : "hours"} before` : `${minutes} minutes before`;
};

interface Form {
  title: string; kind: Kind; day: string; endDay: string; time: string; endTime: string; who: string; reminder: number | null;
  rule: Recurrence | null; every: number; weekdays: number[]; until: string; count: number | null;
  priority: Priority; notes: string; files: string[]; linkType: string; linkId: string;
}

const emptyForm = (day: string, me: string): Form => ({
  title: "", kind: "task", day, endDay: "", time: "", endTime: "", who: me, reminder: 0, rule: null, every: 1, weekdays: [], until: "",
  count: null, priority: "medium", notes: "", files: [], linkType: "", linkId: "",
});

const formOf = (item: CalendarItem): Form => {
  const row = (item.event ?? item.task)!;
  const e = item.event;
  return {
    title: row.title, kind: item.kind, day: e?.start_date ?? item.task?.due_date ?? "", endDay: e?.end_date ?? "",
    time: item.time ?? "", endTime: (!e?.all_day && e?.end_time?.slice(0, 5)) || "",
    who: row.for_team ? TEAM : row.assigned_to ?? NOBODY,
    // Before the database update a task has no reminder of its own yet.
    reminder: row.reminder_minutes_before === undefined ? 0 : row.reminder_minutes_before,
    rule: row.is_recurring ? row.recurrence_rule : null, every: row.recurrence_interval || 1, weekdays: e?.recurrence_days_of_week ?? [],
    until: row.recurrence_end_date ?? "", count: e?.recurrence_count ?? null, priority: row.priority,
    notes: (e ? e.notes ?? e.description : row.description) ?? "", files: e?.attachments ?? [],
    linkType: e?.linked_entity_type ?? "", linkId: e?.linked_entity_id ?? "",
  };
};

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The entry to change, or nothing to add a new one. */
  item: CalendarItem | null;
  day: string;
  today: string;
  staff: StaffMember[];
  actions: CalendarActions;
}

export function ItemDialog(props: Props) {
  const { open, onOpenChange, item, actions } = props;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92dvh] max-w-lg overflow-y-auto">
        {!item || actions.canEdit(item) ? <EditForm key={item?.key ?? `new-${props.day}`} {...props} /> : <Details {...props} item={item} />}
      </DialogContent>
    </Dialog>
  );
}

/** An entry that is only to be read: made by the shop system, or someone else's. */
function Details({ item, staff }: Props & { item: CalendarItem }) {
  const shop = isShopEntry(item) ? LINKS[item.event!.linked_entity_type!] : undefined;
  const notes = item.event?.notes ?? item.task?.description;
  return (
    <>
      <DialogHeader>
        <DialogTitle>{item.title}</DialogTitle>
        <DialogDescription>
          {[format(parseISO(item.day), "EEEE d MMMM"), item.time, whoText(item, staff), kindInfo(item.kind).label].filter(Boolean).join(" · ")}
        </DialogDescription>
      </DialogHeader>
      {notes && <p className="whitespace-pre-wrap text-sm">{notes}</p>}
      {shop && <p className="text-sm text-muted-foreground">Added by the shop system. To change it, change the {shop.label.toLowerCase()} itself.</p>}
      {shop && <DialogFooter><Button asChild><Link to={shop.to}>Open {shop.label.toLowerCase()}s</Link></Button></DialogFooter>}
    </>
  );
}

function EditForm({ item, day, today, staff, actions, onOpenChange }: Props) {
  const { user, isAdmin } = useAuth();
  const me = user?.id ?? NOBODY;
  const [form, setForm] = useState<Form>(() => (item ? formOf(item) : emptyForm(day, me)));
  const set = (patch: Partial<Form>) => setForm((f) => ({ ...f, ...patch }));
  const [custom, setCustom] = useState(!!form.rule && (form.every > 1 || !!form.weekdays.length || !!form.until || !!form.count || !["weekly", "monthly"].includes(form.rule)));
  const [more, setMore] = useState(!!(form.time || form.endDay || form.notes || form.files.length || form.linkType || form.priority !== "medium"));
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);

  // A new "Task" is kept with the tasks. Every other kind is an event, and an entry stays what it was when it was made.
  const isTask = item ? !!item.task : form.kind === "task";
  const monday = dayKey(nextMonday(parseISO(today)));
  const people: [string, string][] = [
    ...(user ? [[me, "Me"] as [string, string]] : []),
    ...(isAdmin ? staff.filter((s) => s.user_id !== me).map((s) => [s.user_id, s.full_name] as [string, string]) : []),
    [TEAM, "Whole team"],
  ];
  if (form.who === NOBODY) people.push([NOBODY, "Not assigned"]);
  else if (!people.some(([id]) => id === form.who)) people.push([form.who, staff.find((s) => s.user_id === form.who)?.full_name ?? "Team member"]);
  const reminders = [0, ...(form.time ? [60] : []), DAY, 3 * DAY, 7 * DAY, ...(form.reminder === null ? [] : [form.reminder])];

  const save = async () => {
    const title = form.title.trim();
    const problem = !title ? "Write what needs doing"
      : !form.day && !isTask ? "Choose a date"
      : !form.day && form.rule ? "A repeating task needs a date"
      : !isTask && form.endDay && form.endDay < form.day ? "The last day is before the first day"
      : form.endTime && !form.time ? "Choose a start time too"
      : !isTask && form.endTime && (!form.endDay || form.endDay === form.day) && form.endTime <= form.time ? "The end time is before the start time"
      : form.until && form.until < form.day ? "The repeats end before the first date" : null;
    if (problem) { toast.error(problem); return; }

    const before = item?.event ?? item?.task;
    const shared = {
      title, priority: form.priority, assigned_to: form.who === TEAM || form.who === NOBODY ? null : form.who,
      is_recurring: !!form.rule, recurrence_rule: form.rule, recurrence_interval: Math.max(1, form.every || 1), recurrence_end_date: (form.rule && form.until) || null,
      // Sent only when it says something new, so saving also works before the database update.
      ...((form.who === TEAM) !== !!before?.for_team && { for_team: form.who === TEAM }),
    };
    setBusy(true);
    const saved = isTask
      ? await actions.saveTask({
        ...shared, description: form.notes.trim() || null, due_date: form.day || null, due_time: form.time || null,
        ...(form.reminder !== (before?.reminder_minutes_before === undefined ? 0 : before.reminder_minutes_before) && { reminder_minutes_before: form.reminder }),
        ...(!item && { status: "todo" as const }),
      }, item?.task?.id)
      : await actions.saveEvent({
        ...shared, notes: form.notes.trim() || null, start_date: form.day, end_date: form.endDay || null,
        all_day: !form.time, start_time: form.time || null, end_time: form.endTime || null, reminder_minutes_before: form.reminder,
        recurrence_days_of_week: form.rule === "weekly" ? form.weekdays : [], recurrence_count: form.rule ? form.count : null, attachments: form.files,
        linked_entity_type: (form.linkId && form.linkType) || null, linked_entity_id: form.linkId || null,
        ...(form.kind !== item?.kind && { event_type: kindInfo(form.kind).type, color: kindInfo(form.kind).ink }),
      }, item?.event?.id);
    setBusy(false);
    if (saved) {
      toast.success(item ? "Saved" : "Added to the calendar");
      onOpenChange(false);
    }
  };

  const remove = async (onlyThisDay: boolean) => {
    if (await actions.remove(item!, onlyThisDay)) {
      toast.success("Deleted");
      onOpenChange(false);
    }
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>{item ? "Change entry" : "Add to calendar"}</DialogTitle>
        <DialogDescription className={cn(!item?.repeats && "sr-only")}>
          {item?.repeats ? "This entry repeats. Changes here apply to every repeat." : "Write what it is, when, and who does it."}
        </DialogDescription>
      </DialogHeader>

      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <div>
          <Label htmlFor="cal-title">What needs doing?</Label>
          <Input id="cal-title" value={form.title} onChange={(e) => set({ title: e.target.value })} autoFocus={!item} className="mt-1.5" />
        </div>

        <Group label={form.rule ? "First date" : "When"}>
          {!item && ([["Today", today], ["Tomorrow", plusDays(today, 1)], ...(monday > plusDays(today, 1) ? [["Next Monday", monday]] : []), ...(form.kind === "task" ? [["No date", ""]] : [])] as [string, string][]).map(([label, value]) => (
            <Chip key={label} on={form.day === value} onClick={() => set({ day: value })}>{label}</Chip>
          ))}
          <Input type="date" aria-label="Date" value={form.day} onChange={(e) => set({ day: e.target.value })} className="h-9 w-40" />
        </Group>

        {!item?.task && (
          <Group label="Kind">
            {KINDS.map((k) => (
              <Chip key={k.value} on={form.kind === k.value} onClick={() => set({ kind: k.value, day: form.day || today })}>{k.short}</Chip>
            ))}
          </Group>
        )}

        <Group label="Who does it">
          {people.map(([id, label]) => <Chip key={id} on={form.who === id} onClick={() => set({ who: id })}>{label}</Chip>)}
        </Group>

        <Group label="Remind on the phone">
          {[...new Set(reminders)].sort((a, b) => a - b).map((m) => (
            <Chip key={m} on={form.reminder === m} onClick={() => set({ reminder: m })}>{reminderText(m, !!form.time)}</Chip>
          ))}
          <Chip on={form.reminder === null} onClick={() => set({ reminder: null })}>No</Chip>
        </Group>

        <Group label="Repeat">
          <Chip on={!form.rule} onClick={() => { setCustom(false); set({ rule: null }); }}>No</Chip>
          {(["weekly", "monthly"] as const).map((rule) => (
            <Chip key={rule} on={form.rule === rule && !custom}
              onClick={() => { setCustom(false); set({ rule, every: 1, weekdays: [], until: "", count: null }); }}>
              {rule === "weekly" ? "Every week" : "Every month"}
            </Chip>
          ))}
          <Chip on={custom} onClick={() => { setCustom(true); set({ rule: form.rule ?? "daily" }); }}>Other</Chip>
        </Group>
        {custom && form.rule && (
          <div className="space-y-3 rounded-md border p-3">
            <div className="flex items-center gap-2 text-sm">
              Every
              <Input type="number" min={1} aria-label="Repeat every" value={form.every || ""} onChange={(e) => set({ every: Number(e.target.value) })} className="h-9 w-16" />
              <Select value={form.rule} onValueChange={(v) => set({ rule: v as Recurrence })}>
                <SelectTrigger aria-label="Days, weeks, months or years" className="h-9 w-28"><SelectValue /></SelectTrigger>
                <SelectContent>{Object.entries(UNITS).map(([v, label]) => <SelectItem key={v} value={v}>{label}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            {!isTask && form.rule === "weekly" && (
              <div className="flex flex-wrap gap-1.5">
                {WEEKDAYS.map(([label, n]) => (
                  <Chip key={n} on={form.weekdays.includes(n)}
                    onClick={() => set({ weekdays: form.weekdays.includes(n) ? form.weekdays.filter((d) => d !== n) : [...form.weekdays, n] })}>{label}</Chip>
                ))}
              </div>
            )}
            <div className="flex flex-wrap items-end gap-3">
              <Field label="Until (optional)"><Input type="date" value={form.until} min={form.day} onChange={(e) => set({ until: e.target.value })} className="h-9 w-40" /></Field>
              {!isTask && (
                <Field label="Or after this many times">
                  <Input type="number" min={1} value={form.count ?? ""} onChange={(e) => set({ count: Number(e.target.value) || null })} className="h-9 w-24" />
                </Field>
              )}
            </div>
          </div>
        )}

        <button type="button" aria-expanded={more} onClick={() => setMore(!more)} className="text-sm font-medium underline underline-offset-4">
          {more ? "Less" : isTask ? "More: time, priority, notes" : "More: time, notes, files, link"}
        </button>
        {more && (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-3">
              <Field label="Time"><Input type="time" value={form.time} onChange={(e) => set({ time: e.target.value })} className="h-9 w-32" /></Field>
              {!isTask && <Field label="Until"><Input type="time" value={form.endTime} onChange={(e) => set({ endTime: e.target.value })} className="h-9 w-32" /></Field>}
              {!isTask && <Field label="Last day, if longer"><Input type="date" value={form.endDay} min={form.day} onChange={(e) => set({ endDay: e.target.value })} className="h-9 w-40" /></Field>}
            </div>
            <Group label="Priority">
              {PRIORITIES.map((p) => <Chip key={p.value} on={form.priority === p.value} onClick={() => set({ priority: p.value })}>{p.label}</Chip>)}
            </Group>
            <div>
              <Label htmlFor="cal-notes">Notes</Label>
              <Textarea id="cal-notes" rows={3} value={form.notes} onChange={(e) => set({ notes: e.target.value })} className="mt-1.5" />
            </div>
            {!isTask && <Files files={form.files} onChange={(files) => set({ files })} />}
            {!isTask && <LinkTo type={form.linkType} id={form.linkId} onChange={(linkType, linkId) => set({ linkType, linkId })} />}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2 pt-1">
          {item && actions.canDelete(item) && <Button type="button" variant="outline" className="text-destructive" onClick={() => setAsking(true)}>Delete</Button>}
          <Button type="submit" disabled={busy} className="ml-auto flex-1 sm:flex-none sm:px-10">
            {busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}Save
          </Button>
        </div>
      </form>

      <AlertDialog open={asking} onOpenChange={setAsking}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete "{item?.title}"?</AlertDialogTitle>
            <AlertDialogDescription>
              {item?.repeats ? "This entry repeats. You can delete one day or every repeat." : "It is removed from the calendar for everyone."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="gap-2 sm:space-x-0">
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            {item?.repeats && !item.planned && (
              <Button variant="outline" onClick={() => { setAsking(false); void remove(true); }}>Only {format(parseISO(item.day), "d MMM")}</Button>
            )}
            <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={() => void remove(false)}>
              {item?.repeats ? "Every repeat" : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

const Group = ({ label, children }: { label: string; children: ReactNode }) => (
  <div role="group" aria-label={label}>
    <p className="mb-1.5 text-sm font-medium">{label}</p>
    <div className="flex flex-wrap gap-1.5">{children}</div>
  </div>
);

const Field = ({ label, children }: { label: string; children: ReactNode }) => (
  <label className="block text-sm"><span className="mb-1 block text-xs text-muted-foreground">{label}</span>{children}</label>
);

const Chip = ({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) => (
  <button type="button" aria-pressed={on} onClick={onClick}
    className={cn("h-9 rounded-md border px-3 text-sm transition-colors", on ? "border-primary bg-primary font-medium text-primary-foreground" : "bg-background hover:bg-muted")}>
    {children}
  </button>
);

function Files({ files, onChange }: { files: string[]; onChange: (files: string[]) => void }) {
  const [busy, setBusy] = useState(false);

  const upload = async (list: FileList | null) => {
    if (!list?.length) return;
    setBusy(true);
    const added: string[] = [];
    for (const file of Array.from(list)) {
      // The storage refuses accents, spaces and symbols in a name.
      const path = `calendar/${crypto.randomUUID()}/${file.name.normalize("NFKD").replace(/[^\w.-]+/g, "-")}`;
      const { error } = await supabase.storage.from("documents").upload(path, file);
      if (error) toast.error(`${file.name} was not added: ${error.message}`);
      else added.push(path);
    }
    setBusy(false);
    onChange([...files, ...added]);
  };

  const show = async (path: string) => {
    // Opened before the wait, because a browser blocks a window that opens later.
    const tab = window.open("", "_blank");
    const { data, error } = await supabase.storage.from("documents").createSignedUrl(path, 300);
    if (error || !data) { tab?.close(); toast.error("This file could not be opened"); return; }
    if (tab) tab.location.href = data.signedUrl;
    else window.location.href = data.signedUrl;
  };

  return (
    <div>
      <Label htmlFor="cal-files">Files</Label>
      <Input id="cal-files" type="file" multiple disabled={busy} onChange={(e) => { void upload(e.target.files); e.target.value = ""; }} className="mt-1.5" />
      <ul className="mt-1.5 space-y-1">
        {files.map((path) => (
          <li key={path} className="flex items-center gap-2 text-sm">
            <Paperclip aria-hidden className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
            <button type="button" onClick={() => void show(path)} className="min-w-0 truncate underline underline-offset-4">{path.split("/").pop()}</button>
            <button type="button" onClick={() => onChange(files.filter((f) => f !== path))} className="ml-auto text-xs text-destructive">Remove</button>
          </li>
        ))}
      </ul>
    </div>
  );
}

async function linkOptions(type: string): Promise<{ id: string; label: string }[]> {
  if (type === "invoice") {
    const { data } = await supabase.from("invoices").select("id, document_number, client_name").order("created_at", { ascending: false }).limit(200);
    return (data ?? []).map((d) => ({ id: d.id, label: [d.document_number, d.client_name].filter(Boolean).join(", ") }));
  }
  if (type === "purchase_order") {
    const { data } = await supabase.from("purchase_orders").select("id, po_number").order("created_at", { ascending: false }).limit(200);
    return (data ?? []).map((d) => ({ id: d.id, label: d.po_number }));
  }
  if (type === "product") {
    const { data } = await supabase.from("products").select("id, name").order("name").limit(1000);
    return (data ?? []).map((d) => ({ id: d.id, label: d.name }));
  }
  const { data } = await supabase.from("profiles").select("user_id, full_name").order("full_name").limit(1000);
  return (data ?? []).map((d) => ({ id: d.user_id, label: d.full_name || "Customer" }));
}

function LinkTo({ type, id, onChange }: { type: string; id: string; onChange: (type: string, id: string) => void }) {
  const [options, setOptions] = useState<{ id: string; label: string }[]>([]);
  useEffect(() => {
    let current = true;
    setOptions([]);
    if (type) void linkOptions(type).then((list) => { if (current) setOptions(list); });
    return () => { current = false; };
  }, [type]);

  return (
    <div className="flex flex-wrap items-end gap-3">
      <Field label="Link to">
        <Select value={type || "none"} onValueChange={(v) => onChange(v === "none" ? "" : v, "")}>
          <SelectTrigger className="h-9 w-40"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="none">Nothing</SelectItem>
            {Object.entries(LINKS).map(([value, l]) => <SelectItem key={value} value={value}>{l.label}</SelectItem>)}
          </SelectContent>
        </Select>
      </Field>
      {type && (
        <Field label={`Which ${LINKS[type]?.label.toLowerCase() ?? "one"}`}>
          <Select value={options.some((o) => o.id === id) ? id : ""} onValueChange={(v) => onChange(type, v)}>
            <SelectTrigger className="h-9 w-56"><SelectValue placeholder="Choose" /></SelectTrigger>
            <SelectContent>{options.map((o) => <SelectItem key={o.id} value={o.id}>{o.label}</SelectItem>)}</SelectContent>
          </Select>
        </Field>
      )}
      {type && id && LINKS[type] && <Link to={LINKS[type].to} className="pb-2 text-sm font-medium underline underline-offset-4">Open</Link>}
    </div>
  );
}

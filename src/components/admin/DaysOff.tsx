import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { kigaliToday } from "@/components/admin/calendar/agenda";
import { plural } from "@/components/admin/WorkList";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  alsoOff, askDaysOff, cancelDaysOff, datesText, dayCount, DAYS_OFF_STATUS, decideDaysOff, loadDaysOff, type DaysOff,
} from "@/lib/daysOff";

/** Everyone's days off for an admin, one person's with a user id. `isError` also means the database update was not run. */
export const useDaysOff = (user?: string) =>
  useQuery({ queryKey: ["days-off", user ?? "all"], queryFn: () => loadDaysOff(user), retry: false, refetchInterval: 60_000 });

function useDaysOffChange<T>(work: (value: T) => Promise<unknown>, done: (value: T) => string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: work,
    onSuccess: (_d, value) => { toast.success(done(value)); },
    onError: (e: Error) => { toast.error(e.message); },
    onSettled: () => ["days-off", "admin-calendar", "admin-menu-counts"].forEach((key) => void queryClient.invalidateQueries({ queryKey: [key] })),
  });
}

/** A button with the form to ask for days off, or for an admin to enter them for someone. */
export function AskDaysOff({ person, approved, variant = "outline" }: {
  person?: { id: string; name: string };
  /** What an admin enters needs no approval. */
  approved: boolean;
  variant?: "outline" | "default";
}) {
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [note, setNote] = useState("");
  const ask = useDaysOffChange(() => askDaysOff(from, to || from, note.trim(), person?.id), () => (approved ? "Days off saved" : "Request sent"));
  const label = approved ? "Add days off" : "Ask for days off";
  const show = (next: boolean) => { if (next) { setFrom(""); setTo(""); setNote(""); } setOpen(next); };

  return (
    <>
      <Button size="sm" variant={variant} onClick={() => show(true)}>{label}</Button>
      <Dialog open={open} onOpenChange={show}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{label}</DialogTitle>
            <DialogDescription>
              {person ? `For ${person.name}. ` : ""}{approved ? "The team sees the days on the calendar, not the reason." : "An admin answers. The team never sees the reason."}
            </DialogDescription>
          </DialogHeader>
          <form className="space-y-4" onSubmit={(e: FormEvent) => { e.preventDefault(); ask.mutate(undefined, { onSuccess: () => setOpen(false) }); }}>
            <div className="grid grid-cols-2 gap-3">
              <div className="min-w-0 space-y-1.5"><Label htmlFor="off-from">First day</Label><Input id="off-from" type="date" required value={from} onChange={(e) => setFrom(e.target.value)} /></div>
              <div className="min-w-0 space-y-1.5"><Label htmlFor="off-to">Last day</Label><Input id="off-to" type="date" min={from || undefined} value={to || from} onChange={(e) => setTo(e.target.value)} /></div>
            </div>
            <div className="space-y-1.5"><Label htmlFor="off-note">Reason (optional)</Label><Input id="off-note" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} /></div>
            <Button type="submit" className="w-full" disabled={!from || ask.isPending}>{approved ? "Save" : "Send request"}</Button>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** One person's coming days off, with the answer to each request. */
export function DaysOffList({ rows, asAdmin, empty }: { rows: DaysOff[]; asAdmin: boolean; empty: string }) {
  const cancel = useDaysOffChange(cancelDaysOff, () => "Days off cancelled");
  const today = kigaliToday();
  const coming = rows.filter((d) => d.end_date >= today && d.status !== "cancelled");
  if (!coming.length) return <p className="py-2 text-sm text-muted-foreground">{empty}</p>;
  return (
    <ul className="divide-y text-sm">
      {coming.map((d) => (
        <li key={d.id} className="flex items-center justify-between gap-3 py-2">
          <span className="min-w-0">
            <span className="block font-medium">{datesText(d)}</span>
            <span className="block break-words text-xs text-muted-foreground">{DAYS_OFF_STATUS[d.status]}{asAdmin && d.note && ` · ${d.note}`}</span>
          </span>
          {(d.status === "pending" || (d.status === "approved" && (asAdmin || d.start_date > today))) && (
            <Button size="sm" variant="ghost" className="shrink-0" disabled={cancel.isPending} onClick={() => cancel.mutate(d.id)} aria-label={`Cancel ${datesText(d)}`}>Cancel</Button>
          )}
        </li>
      ))}
    </ul>
  );
}

/** Requests an admin has to answer. Shows nothing when there are none. */
export function DaysOffRequests() {
  const { data: all = [] } = useDaysOff();
  const decide = useDaysOffChange(({ id, approve }: { id: string; approve: boolean }) => decideDaysOff(id, approve),
    ({ approve }) => (approve ? "Days off approved" : "Days off not approved"));
  const waiting = all.filter((d) => d.status === "pending");
  if (!waiting.length) return null;
  return (
    <section aria-labelledby="days-off-requests" className="space-y-2">
      <h2 id="days-off-requests" className="text-lg font-semibold">Days off to approve</h2>
      <ul className="grid grid-cols-[minmax(0,1fr)] gap-3 md:grid-cols-2">
        {waiting.map((d) => {
          const others = alsoOff(d, all);
          return (
            <li key={d.id} className="flex flex-col gap-3 rounded-xl border bg-card p-4 text-sm">
              <div>
                <p className="font-semibold">{d.person}</p>
                <p>{datesText(d)}, {plural(dayCount(d), "day")}</p>
                {d.note && <p className="mt-1 break-words text-muted-foreground">{d.note}</p>}
                {others.length > 0 && <p className="mt-1 text-amber-800">Also off then: {others.join(", ")}</p>}
              </div>
              <div className="mt-auto flex gap-2">
                <Button className="flex-1" disabled={decide.isPending} onClick={() => decide.mutate({ id: d.id, approve: true })}>Approve</Button>
                <Button variant="outline" className="flex-1" disabled={decide.isPending} onClick={() => decide.mutate({ id: d.id, approve: false })}>Refuse</Button>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

import { useState } from "react";
import { Link } from "react-router-dom";
import { addMonths, endOfMonth, format, parseISO, startOfMonth, startOfWeek } from "date-fns";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { Panel } from "@/components/admin/analytics/shared";
import { CalendarGrid } from "@/components/admin/calendar/CalendarGrid";
import { ItemDialog } from "@/components/admin/calendar/ItemDialog";
import { ItemList } from "@/components/admin/calendar/ItemRow";
import {
  dayKey, dayLabel, daysBetween, isRestock, itemsBetween, kigaliToday, lateItems, onDay, openRestocks, plusDays, undatedTasks, type CalendarItem,
} from "@/components/admin/calendar/agenda";
import { KINDS, type Kind } from "@/components/admin/calendar/types";
import { useCalendarActions, useCalendarRows, useCalendarStaff } from "@/components/admin/calendar/useCalendarData";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAuth } from "@/contexts/AuthContext";
import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "@/lib/utils";

type View = "month" | "week" | "list";
const LIST_DAYS = 30;
const EVERYONE = "everyone";

const monday = (day: string) => dayKey(startOfWeek(parseISO(day), { weekStartsOn: 1 }));

export default function AdminCalendar() {
  const { user, isAdmin } = useAuth();
  const isMobile = useIsMobile();
  const { data: rows, isError, refetch } = useCalendarRows();
  const staff = useCalendarStaff();
  const actions = useCalendarActions();
  const today = kigaliToday();

  const [chosenView, setView] = useState<View | null>(null);
  const [day, setDay] = useState(today);
  const [hidden, setHidden] = useState<Kind[]>([]);
  const [person, setPerson] = useState(EVERYONE);
  const [dialog, setDialog] = useState<{ item: CalendarItem | null } | null>(null);

  // A phone starts with the list, and has no room for the week.
  const view = isMobile && chosenView !== "month" ? "list" : chosenView ?? "month";
  const from = view === "list" ? day : monday(view === "month" ? dayKey(startOfMonth(parseISO(day))) : day);
  const to = view === "list" ? plusDays(day, LIST_DAYS - 1)
    : plusDays(view === "month" ? monday(dayKey(endOfMonth(parseISO(day)))) : from, 6);
  const days = Array.from({ length: daysBetween(from, to) + 1 }, (_, i) => plusDays(from, i));

  const wanted = (i: CalendarItem) => !hidden.includes(i.kind) && (person === EVERYONE || i.assignedTo === person || i.forTeam);
  const items = rows ? itemsBetween(rows, from, to).filter(wanted) : [];
  const late = rows ? lateItems(rows, today).filter(wanted) : [];
  const soon = rows ? itemsBetween(rows, plusDays(today, 1), plusDays(today, 14)).filter((i) => i.day > today && !i.done && wanted(i)) : [];
  const undated = rows ? undatedTasks(rows).filter(wanted) : [];
  const restocks = rows && !hidden.includes("task") && person === EVERYONE ? openRestocks(rows) : 0;

  const step = (n: number) => setDay(view === "month" ? dayKey(addMonths(startOfMonth(parseISO(day)), n)) : plusDays(day, n * (view === "week" ? 7 : LIST_DAYS)));
  const title = view === "month" ? format(parseISO(day), "MMMM yyyy")
    : `${format(parseISO(from), "d MMM")} to ${format(parseISO(to), "d MMM yyyy")}`;
  const list = { today, staff, actions, onOpen: (item: CalendarItem) => setDialog({ item }) };

  const latePanel = (late.length > 0 || restocks > 0) && (
    <Panel title="Late">
      <ItemList {...list} items={late} lead={(i) => format(parseISO(i.day), "d MMM")} />
      {restocks > 0 && (
        <p className={cn("flex justify-between gap-3 py-2.5 text-sm", late.length > 0 && "border-t")}>
          {restocks} {restocks === 1 ? "product" : "products"} to restock
          <Link to="/admin/stock?view=low-stock" className="text-xs font-medium underline underline-offset-4">See stock</Link>
        </p>
      )}
    </Panel>
  );
  const undatedPanel = undated.length > 0 && <Panel title="No date yet"><ItemList {...list} items={undated} /></Panel>;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="mr-auto font-serif text-2xl font-semibold">{title}</h1>
        <div className="flex gap-1">
          <Button variant="outline" size="icon" className="h-9 w-9" aria-label="Earlier" onClick={() => step(-1)}><ChevronLeft className="h-4 w-4" /></Button>
          <Button variant="outline" size="sm" className="h-9" onClick={() => setDay(today)}>Today</Button>
          <Button variant="outline" size="icon" className="h-9 w-9" aria-label="Later" onClick={() => step(1)}><ChevronRight className="h-4 w-4" /></Button>
        </div>
        <div role="group" aria-label="View" className="inline-flex overflow-hidden rounded-md border">
          {(isMobile ? ["list", "month"] as const : ["month", "week", "list"] as const).map((v) => (
            <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)}
              className={cn("h-9 px-3 text-sm capitalize", view === v ? "bg-primary font-medium text-primary-foreground" : "bg-background hover:bg-muted")}>{v}</button>
          ))}
        </div>
        <Button size="sm" className="h-9" onClick={() => setDialog({ item: null })}><Plus className="mr-1 h-4 w-4" /> Add</Button>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {KINDS.map((k) => {
          const on = !hidden.includes(k.value);
          return (
            <button key={k.value} type="button" aria-pressed={on} onClick={() => setHidden(on ? [...hidden, k.value] : hidden.filter((h) => h !== k.value))}
              className={cn("flex h-8 items-center gap-1.5 rounded-full border bg-card px-3 text-xs", !on && "text-muted-foreground line-through opacity-70")}>
              <span aria-hidden className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: k.ink }} />{k.label}
            </button>
          );
        })}
        {isAdmin && staff.length > 1 && (
          <Select value={person} onValueChange={setPerson}>
            <SelectTrigger aria-label="Whose entries" className="ml-auto h-8 w-40 text-xs"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={EVERYONE}>Everyone</SelectItem>
              {staff.map((s) => <SelectItem key={s.user_id} value={s.user_id}>{s.user_id === user?.id ? "Me" : s.full_name}</SelectItem>)}
            </SelectContent>
          </Select>
        )}
      </div>

      {isError && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-destructive/50 bg-destructive/5 p-3 text-sm">
          The calendar could not be loaded, so it may be out of date.
          <Button size="sm" variant="outline" onClick={() => void refetch()}>Try again</Button>
        </div>
      )}

      {view === "list" ? (
        <div className="max-w-3xl space-y-3">
          {day === today && latePanel}
          {days.map((d) => {
            const entries = items.filter((i) => i.day === d || (d === from && i.day < d && i.endDay >= d));
            if (!entries.length && d !== today) return null;
            const label = dayLabel(d, today, "EEEE d MMMM");
            return (
              <Panel key={d} title={d === today || d === plusDays(today, 1) ? `${label}, ${format(parseISO(d), "EEE d MMMM")}` : label}>
                {entries.length ? <ItemList {...list} items={entries} /> : <Nothing ready={!!rows} />}
              </Panel>
            );
          })}
          {day !== today && !items.length && <Nothing ready={!!rows} />}
          {day === today && undatedPanel}
        </div>
      ) : (
        <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,1fr)_18.5rem]">
          <CalendarGrid days={days} month={view === "month" ? day.slice(0, 7) : null} items={items} today={today} selected={day}
            canMove={actions.canMove} onSelect={setDay} onOpen={list.onOpen} onMove={(item, d) => void actions.move(item, d)} />
          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-1">
            <Panel title={`${day === today ? "Today, " : ""}${format(parseISO(day), "EEE d MMMM")}`}
              action={<button type="button" onClick={() => setDialog({ item: null })} className="text-sm font-medium underline underline-offset-4">Add</button>}>
              {onDay(items, day).length ? <ItemList {...list} items={onDay(items, day)} /> : <Nothing ready={!!rows} />}
            </Panel>
            {latePanel}
            {soon.length > 0 && (
              <Panel title="Coming up"><ItemList {...list} items={soon.filter((i) => !isRestock(i)).slice(0, 5)} lead={(i) => dayLabel(i.day, today)} /></Panel>
            )}
            {undatedPanel}
          </div>
        </div>
      )}

      <ItemDialog open={!!dialog} onOpenChange={(open) => !open && setDialog(null)} item={dialog?.item ?? null} day={day} today={today} staff={staff} actions={actions} />
    </div>
  );
}

const Nothing = ({ ready }: { ready: boolean }) => <p className="py-3 text-sm text-muted-foreground">{ready ? "Nothing planned." : "Loading"}</p>;

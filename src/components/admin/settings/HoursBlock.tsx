import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { DAYS, USUAL_HOURS, type Day, type OpeningHours } from "@/lib/openingHours";
import { Block, useEditing } from "./parts";

export function HoursBlock() {
  const { draft, problems, set } = useEditing();
  const saved = draft.values.opening_hours;
  if (saved === undefined) return null;
  const hours = saved ? (JSON.parse(String(saved)) as OpeningHours) : null;
  const change = (next: OpeningHours | null) => set("opening_hours", next ? JSON.stringify(next) : "");
  const setDay = (i: number, day: Day) => hours && change({ ...hours, week: hours.week.map((d, n) => (n === i ? day : d)) });
  const setClosed = (closed: OpeningHours["closed"]) => hours && change({ ...hours, closed });
  const first = hours?.week.find(Boolean) ?? USUAL_HOURS.week[0];

  return (
    <Block title="Opening hours" note="Shown at the bottom of the website, on the Contact page and to Google.">
      <div className="flex items-center justify-between gap-4">
        <Label htmlFor="show-hours">Show the opening hours</Label>
        <Switch id="show-hours" checked={!!hours} onCheckedChange={(on) => change(on ? USUAL_HOURS : null)} />
      </div>
      {hours && (
        <>
          <ul className="divide-y">
            {hours.week.map((day, i) => (
              <li key={DAYS[i]} className="flex min-h-14 flex-wrap items-center gap-x-3 gap-y-2 py-2">
                <Switch checked={!!day} aria-label={`Open on ${DAYS[i]}`} onCheckedChange={(on) => setDay(i, on ? first : null)} />
                <span className="min-w-24 flex-1 text-sm font-medium">{DAYS[i]}</span>
                {day ? (
                  <span className="flex items-center gap-2 text-sm">
                    <Input type="time" value={day[0]} aria-label={`${DAYS[i]} opens`} className="w-[8.5rem]" onChange={(e) => setDay(i, [e.target.value, day[1]])} />
                    to
                    <Input type="time" value={day[1]} aria-label={`${DAYS[i]} closes`} className="w-[8.5rem]" onChange={(e) => setDay(i, [day[0], e.target.value])} />
                  </span>
                ) : <span className="text-sm text-muted-foreground">Closed</span>}
              </li>
            ))}
          </ul>
          <Button variant="outline" size="sm" onClick={() => change({ ...hours, week: hours.week.map((d) => d && first) })}>Use the first day's times for every open day</Button>
          <div className="space-y-2">
            <p className="text-sm font-medium">Extra closed days, such as holidays</p>
            {hours.closed.map((c, i) => (
              <div key={i} className="flex items-center gap-2">
                <Input type="date" value={c.date} aria-label="Closed day" className="w-40 shrink-0" onChange={(e) => setClosed(hours.closed.map((x, n) => (n === i ? { ...x, date: e.target.value } : x)))} />
                <Input value={c.note} maxLength={40} placeholder="Reason, such as New Year" aria-label="Reason" onChange={(e) => setClosed(hours.closed.map((x, n) => (n === i ? { ...x, note: e.target.value } : x)))} />
                <Button variant="ghost" size="icon" aria-label="Remove this day" onClick={() => setClosed(hours.closed.filter((_, n) => n !== i))}><Trash2 className="h-4 w-4" /></Button>
              </div>
            ))}
            <Button variant="outline" size="sm" onClick={() => setClosed([...hours.closed, { date: "", note: "" }])}>Add a closed day</Button>
            <p className="text-xs text-muted-foreground">Customers see it from two weeks before.</p>
          </div>
          {problems.opening_hours && <p className="text-xs font-medium text-destructive">{problems.opening_hours}</p>}
        </>
      )}
    </Block>
  );
}

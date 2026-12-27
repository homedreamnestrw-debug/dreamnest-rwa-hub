import { useState } from "react";
import { format, parseISO } from "date-fns";
import { cn } from "@/lib/utils";
import { onDay, type CalendarItem } from "./agenda";
import { kindInfo } from "./types";

const SHOWN = 3;

interface Props {
  days: string[];
  /** "yyyy-MM" of the month on screen; days outside it are faded. Empty in the week view. */
  month: string | null;
  items: CalendarItem[];
  today: string;
  selected: string;
  canMove: (item: CalendarItem) => boolean;
  onSelect: (day: string) => void;
  onOpen: (item: CalendarItem) => void;
  onMove: (item: CalendarItem, day: string) => void;
}

/** Month or week, Monday first. Phones show a coloured dot per entry; the entries of the chosen day are listed below. */
export function CalendarGrid({ days, month, items, today, selected, canMove, onSelect, onOpen, onMove }: Props) {
  const [dragged, setDragged] = useState<CalendarItem | null>(null);
  const [over, setOver] = useState<string | null>(null);

  return (
    <div className="grid grid-cols-7 overflow-hidden rounded-lg border bg-card">
      {days.slice(0, 7).map((d) => (
        <div key={d} className="py-2 text-center text-xs font-semibold text-muted-foreground sm:px-2.5 sm:text-left">{format(parseISO(d), "EEE")}</div>
      ))}
      {days.map((day, i) => {
        const list = onDay(items, day);
        const shown = !month || list.length <= SHOWN ? list : list.slice(0, SHOWN - 1);
        const holiday = list.some((item) => item.kind === "holiday");
        return (
          <div
            key={day}
            data-day={day}
            onClick={() => onSelect(day)}
            onDragOver={(e) => { if (dragged) { e.preventDefault(); setOver(day); } }}
            onDrop={(e) => {
              e.preventDefault();
              if (dragged && day !== dragged.day) onMove(dragged, day);
              setDragged(null);
              setOver(null);
            }}
            className={cn("min-w-0 cursor-pointer border-t p-1 sm:p-1.5", i % 7 > 0 && "border-l",
              month ? "min-h-[3.75rem] sm:min-h-[7.5rem]" : "min-h-[24rem]",
              holiday && "bg-muted/60", day === selected && "ring-2 ring-inset ring-primary/60", over === day && "bg-accent/30")}
          >
            <button type="button" onClick={(e) => { e.stopPropagation(); onSelect(day); }} aria-pressed={day === selected}
              aria-label={`${format(parseISO(day), "EEEE d MMMM")}, ${list.length} ${list.length === 1 ? "entry" : "entries"}`}
              className={cn("mx-auto mb-1 flex h-6 min-w-6 items-center justify-center rounded-full text-xs font-semibold sm:mx-0",
                month && !day.startsWith(month) && "font-normal text-muted-foreground", day === today && "bg-primary font-semibold text-primary-foreground")}>
              {Number(day.slice(8))}
            </button>
            <div aria-hidden className="flex flex-wrap justify-center gap-0.5 sm:hidden">
              {list.slice(0, 4).map((item) => (
                <span key={item.key} className={cn("h-1.5 w-1.5 rounded-full", item.done && "opacity-40")} style={{ backgroundColor: kindInfo(item.kind).ink }} />
              ))}
            </div>
            <div className="hidden space-y-1 sm:block">
              {shown.map((item) => {
                const { ink, fill } = kindInfo(item.kind);
                return (
                  <button key={item.key} type="button" title={item.title} draggable={canMove(item)}
                    onClick={(e) => { e.stopPropagation(); onOpen(item); }}
                    onDragStart={(e) => { e.dataTransfer.setData("text/plain", item.title); e.dataTransfer.effectAllowed = "move"; setDragged(item); }}
                    onDragEnd={() => { setDragged(null); setOver(null); }}
                    className={cn("block w-full rounded border-l-[3px] px-1.5 py-0.5 text-left text-[11.5px] font-medium leading-snug hover:brightness-95",
                      item.done && "line-through opacity-60", item.planned && "border-dashed")}
                    style={{ backgroundColor: fill, borderColor: ink, color: ink }}>
                    <span className="line-clamp-2 break-words">{item.time && `${item.time} `}{item.title}</span>
                  </button>
                );
              })}
              {shown.length < list.length && (
                <button type="button" onClick={(e) => { e.stopPropagation(); onSelect(day); }} className="px-1.5 text-[11.5px] font-semibold text-primary hover:underline">
                  {list.length - shown.length} more
                </button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

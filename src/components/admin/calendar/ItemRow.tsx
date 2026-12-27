import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { Repeat } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { cn } from "@/lib/utils";
import { daysBetween, isShopEntry, whoText, type CalendarItem } from "./agenda";
import { LINKS, kindInfo } from "./types";
import type { CalendarActions, StaffMember } from "./useCalendarData";

interface Props {
  items: CalendarItem[];
  today: string;
  staff: StaffMember[];
  actions: CalendarActions;
  onOpen: (item: CalendarItem) => void;
  /** Shown before the person and kind, such as the date in "Coming up". */
  lead?: (item: CalendarItem) => ReactNode;
}

/** Entries with a box to tick them off. Pressing the title opens the entry. */
export function ItemList({ items, today, staff, actions, onOpen, lead }: Props) {
  return (
    <ul className="divide-y">
      {items.map((item) => {
        const late = item.day && !item.done && !item.planned && item.endDay < today ? daysBetween(item.endDay, today) : 0;
        const kind = kindInfo(item.kind);
        const shop = isShopEntry(item) ? LINKS[item.event!.linked_entity_type!] : undefined;
        const facts = [lead?.(item), item.time, whoText(item, staff), shop ? "Added by the shop system" : kind.short].filter(Boolean);
        return (
          <li key={item.key} className="flex items-start gap-3 py-2.5 text-sm">
            {actions.canTick(item)
              ? <Checkbox checked={item.done} onCheckedChange={(v) => void actions.setDone(item, v === true)}
                  aria-label={`${item.title}, done`} className="mt-0.5 h-5 w-5" />
              : <span aria-hidden className="mt-0.5 h-5 w-5 shrink-0 rounded-sm border-l-4" style={{ backgroundColor: kind.fill, borderColor: kind.ink }} />}
            <button type="button" onClick={() => onOpen(item)} className="min-w-0 flex-1 rounded text-left hover:underline">
              <span className={cn("block break-words font-medium", item.done && "text-muted-foreground line-through")}>
                {item.title}
                {item.repeats && <Repeat aria-label="Repeats" className="ml-1.5 inline h-3 w-3 text-muted-foreground" />}
              </span>
              <span className="block text-xs text-muted-foreground">{facts.join(" · ")}</span>
            </button>
            {late > 0 && <Tag>{late} {late === 1 ? "day" : "days"} late</Tag>}
            {!late && !item.done && item.priority === "urgent" && <Tag>Urgent</Tag>}
            {shop && !late && !item.done && <Link to={shop.to} className="shrink-0 text-xs font-medium underline underline-offset-4">Open</Link>}
          </li>
        );
      })}
    </ul>
  );
}

const Tag = ({ children }: { children: ReactNode }) => (
  <span className="shrink-0 whitespace-nowrap rounded-md bg-destructive/10 px-1.5 py-0.5 text-xs font-semibold text-destructive">{children}</span>
);

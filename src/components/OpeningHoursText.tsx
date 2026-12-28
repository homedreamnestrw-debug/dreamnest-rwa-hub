import { usePublicSettings } from "@/hooks/usePublicSettings";
import { closedSoon, hoursLines, isOpen } from "@/lib/openingHours";

/** The opening hours from Settings, or nothing when they are not shown. */
export function OpeningHoursText({ now = false, className }: { now?: boolean; className?: string }) {
  const hours = usePublicSettings().data?.opening_hours;
  if (!hours) return null;
  return (
    <div className={className}>
      {now && <p className="font-medium">{isOpen(hours) ? "Open now" : "Closed now"}</p>}
      {hoursLines(hours).map((l) => <p key={l.days}>{l.days}: {l.hours}</p>)}
      {closedSoon(hours).map((text) => <p key={text} className="font-medium">{text}</p>)}
    </div>
  );
}

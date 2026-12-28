/** One day: opening and closing time as "09:00", or null when closed. */
export type Day = [string, string] | null;
export interface OpeningHours {
  /** Monday first. */
  week: Day[];
  /** Days the shop is closed although it is normally open, such as a holiday. */
  closed: { date: string; note: string }[];
}

export const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
export const USUAL_HOURS: OpeningHours = { week: DAYS.map((_, i) => (i < 6 ? ["09:00", "19:00"] : null)), closed: [] };

const short = (time: string) => time.replace(/^0/, "");
const same = (a: Day, b: Day) => (a && b ? a[0] === b[0] && a[1] === b[1] : a === b);

/** "Monday to Saturday" with "9:00 to 19:00": days next to each other with the same hours are one line. */
export function hoursLines({ week }: OpeningHours): { days: string; hours: string }[] {
  const lines: { from: number; to: number; day: Day }[] = [];
  week.forEach((day, i) => {
    const last = lines[lines.length - 1];
    if (last && same(last.day, day)) last.to = i;
    else lines.push({ from: i, to: i, day });
  });
  return lines.map(({ from, to, day }) => ({
    days: from === 0 && to === 6 ? "Every day" : from === to ? DAYS[from] : `${DAYS[from]} ${to === from + 1 ? "and" : "to"} ${DAYS[to]}`,
    hours: day ? `${short(day[0])} to ${short(day[1])}` : "Closed",
  }));
}

const kigali = (now: Date) => ({
  date: new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Kigali" }).format(now),
  time: new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Kigali", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(now),
});
const dayOf = (date: string) => (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;

/** Whether the shop is open at this moment in Kigali. */
export function isOpen(hours: OpeningHours, now = new Date()): boolean {
  const { date, time } = kigali(now);
  const today = hours.week[dayOf(date)];
  return !!today && !hours.closed.some((c) => c.date === date) && time >= today[0] && time < today[1];
}

/** Closed days of the coming two weeks, to warn customers in time. */
export function closedSoon(hours: OpeningHours, now = new Date()): string[] {
  const from = kigali(now).date;
  const until = kigali(new Date(now.getTime() + 14 * 86_400_000)).date;
  return hours.closed
    .filter((c) => c.date >= from && c.date <= until)
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((c) => {
      const day = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${c.date}T00:00:00Z`));
      return `Closed on ${day}${c.note ? ` (${c.note})` : ""}`;
    });
}

/** What Google reads. */
export const hoursForGoogle = ({ week, closed }: OpeningHours) => [
  ...week.flatMap((day, i) => (day ? [{ "@type": "OpeningHoursSpecification", dayOfWeek: DAYS[i], opens: day[0], closes: day[1] }] : [])),
  ...closed.map(({ date }) => ({ "@type": "OpeningHoursSpecification", validFrom: date, validThrough: date, opens: "00:00", closes: "00:00" })),
];

export function hoursProblem({ week, closed }: OpeningHours): string | null {
  const wrong = week.findIndex((d) => d && (!d[0] || !d[1] || d[0] >= d[1]));
  if (wrong >= 0) return `${DAYS[wrong]}: the closing time must be later than the opening time`;
  if (!week.some(Boolean)) return "Open at least one day, or turn the hours off";
  if (closed.some((c) => !c.date)) return "Choose a date for every closed day";
  return new Set(closed.map((c) => c.date)).size < closed.length ? "The same closed day is listed twice" : null;
}

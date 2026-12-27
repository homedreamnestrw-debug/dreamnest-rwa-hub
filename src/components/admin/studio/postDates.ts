import { format, parseISO } from "date-fns";
import { kigaliToday, plusDays } from "@/components/admin/calendar/agenda";

const TIME_ZONE = "Africa/Kigali";

const kigaliTime = (at: string) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: TIME_ZONE, hour: "2-digit", minute: "2-digit" }).format(new Date(at));

/** "Fri 25 Dec", the day it was in Kigali. */
export const shortDay = (at: string) => format(parseISO(kigaliToday(new Date(at))), "EEE d MMM");

/** "Fri 25 Dec, 18:00" in Kigali. */
export const dayAndTime = (at: string) => `${shortDay(at)}, ${kigaliTime(at)}`;

/** Date and time fields for a moment, or tomorrow evening when there is none yet. */
export const planFields = (at: string | null) =>
  at ? { day: kigaliToday(new Date(at)), time: kigaliTime(at) } : { day: plusDays(kigaliToday(), 1), time: "18:00" };

/** Kigali has no summer time: always two hours ahead of UTC. */
export const planMoment = (day: string, time: string) => new Date(`${day}T${time}:00+02:00`);

import { daysLeft, ENDS_SOON_DAYS, stateOf, type EGift } from "@/lib/eGift";

const LOOK = {
  green: "bg-emerald-100 text-emerald-900", amber: "bg-amber-100 text-amber-900", red: "bg-red-100 text-red-900", grey: "bg-muted text-foreground",
};

export function EGiftStateTag({ card, now }: { card: EGift; now: Date }) {
  const days = daysLeft(card, now);
  const [look, text] = ((): [keyof typeof LOOK, string] => {
    switch (stateOf(card, now)) {
      case "waiting": return ["amber", "Waiting"];
      case "used": return ["grey", "Used up"];
      case "ended": return ["red", "Ended"];
      case "refused": return ["grey", card.payment_approved ? "Cancelled" : "Refused"];
      default:
        if (days < ENDS_SOON_DAYS) return ["amber", days < 1 ? "Ends today" : `Ends in ${days} ${days === 1 ? "day" : "days"}`];
        return ["green", card.balance < card.amount ? "Partly used" : "Not used"];
    }
  })();
  return <span className={`whitespace-nowrap rounded px-1.5 py-0.5 text-xs font-medium ${LOOK[look]}`}>{text}</span>;
}

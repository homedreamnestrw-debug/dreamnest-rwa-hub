import { Link } from "react-router-dom";
import { AlertTriangle, CheckCircle2, CircleAlert } from "lucide-react";
import { cn } from "@/lib/utils";

export interface WorkItem { key: string; urgent: boolean; title: string; detail: string; action: string; to: string }

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Things to do, each with a link to the page where it is done. */
export function WorkList({ items, status }: { items: WorkItem[]; status: "loading" | "ready" | "failed" }) {
  if (status === "failed") return <p role="alert" className="py-6 text-sm text-destructive">This list could not be loaded. Refresh the page to try again.</p>;
  if (status === "loading") return <p className="py-6 text-sm text-muted-foreground">Checking…</p>;
  if (!items.length) {
    return <p className="flex items-center gap-2 py-6 text-sm text-muted-foreground"><CheckCircle2 className="h-4 w-4 text-emerald-700" /> Nothing right now.</p>;
  }
  return (
    <ul className="divide-y">
      {items.map((i) => (
        <li key={i.key} className="flex items-center gap-3 py-2.5">
          <span className={cn("grid h-7 w-7 shrink-0 place-items-center rounded-md", i.urgent ? "bg-red-100 text-red-800" : "bg-amber-100 text-amber-800")}>
            {i.urgent ? <AlertTriangle className="h-4 w-4" aria-label="Urgent" /> : <CircleAlert className="h-4 w-4" aria-hidden />}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-medium leading-snug">{i.title}</span>
            <span className="block text-xs text-muted-foreground">{i.detail}</span>
          </span>
          <Link to={i.to} className="shrink-0 text-sm font-medium underline underline-offset-4">{i.action}</Link>
        </li>
      ))}
    </ul>
  );
}

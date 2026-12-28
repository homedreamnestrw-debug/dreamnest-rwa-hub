import { useEffect, useState } from "react";
import { AlertTriangle, ExternalLink } from "lucide-react";
import { LoadState } from "@/components/admin/stock/LoadState";
import { Button } from "@/components/ui/button";
import { ALERT_AT, loadUsage, megabytes, usedPercent, type Usage } from "@/lib/safety";
import { cn } from "@/lib/utils";
import { Block } from "./parts";

const NAMES: Record<Usage["item"], { title: string; about: string }> = {
  database: { title: "Database", about: "Orders, products, customers and everything else in the lists." },
  files: { title: "File storage", about: "Product photos and other uploaded files." },
  users: { title: "Active users", about: "People who used an account in the last 30 days." },
};
const amount = (item: Usage["item"], n: number) => (item === "users" ? n.toLocaleString("en-US") : megabytes(n));

export function UsageSection() {
  const [usage, setUsage] = useState<Usage[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const load = () => { setProblem(null); loadUsage().then(setUsage, (e: Error) => setProblem(e.message)); };
  useEffect(load, []);

  return (
    <>
      <Block title="Supabase Free plan" note={`Supabase holds the shop's data and files. Checked every morning. Admins get an alert when something passes ${ALERT_AT}%.`}>
        {!usage || problem ? <LoadState loading={!problem} problem={problem} retry={load} /> : (
          <ul className="space-y-5">
            {usage.map((u) => {
              const percent = usedPercent(u);
              const high = percent >= ALERT_AT;
              return (
                <li key={u.item} className="space-y-1.5">
                  <div className="flex items-baseline justify-between gap-3 text-sm">
                    <span className="font-medium">{NAMES[u.item].title}</span>
                    <span><span className="font-medium">{amount(u.item, u.used)}</span> <span className="text-muted-foreground">of {amount(u.item, u.allowed)}</span></span>
                  </div>
                  <div role="meter" aria-label={NAMES[u.item].title} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, Math.round(percent))} className="relative h-2 rounded-full bg-muted">
                    <div className={cn("h-full min-w-1 rounded-full", high ? "bg-destructive" : "bg-primary")} style={{ width: `${Math.min(100, percent)}%` }} />
                    <span className="absolute -inset-y-0.5 w-px bg-foreground/50" style={{ left: `${ALERT_AT}%` }} aria-hidden />
                  </div>
                  <p className={cn("flex items-center gap-1.5 text-xs", high ? "font-medium text-destructive" : "text-muted-foreground")}>
                    {high && <AlertTriangle className="h-3.5 w-3.5" aria-hidden />}
                    {percent > 0 && percent < 1 ? "Less than 1" : Math.floor(percent)}% used. {NAMES[u.item].about}
                  </p>
                </li>
              );
            })}
          </ul>
        )}
      </Block>
      <Block title="Only on Supabase's own page" note="Supabase does not let the app read data traffic (egress, 5 GB a month) or logs. Look at them there from time to time.">
        <Button size="sm" variant="outline" asChild>
          <a href="https://supabase.com/dashboard/org/_/usage" target="_blank" rel="noreferrer"><ExternalLink className="mr-1.5 h-4 w-4" /> Open Supabase usage</a>
        </Button>
      </Block>
    </>
  );
}

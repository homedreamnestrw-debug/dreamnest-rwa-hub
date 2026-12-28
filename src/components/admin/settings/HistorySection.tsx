import { useCallback, useEffect, useState } from "react";
import { format } from "date-fns";
import { LoadState } from "@/components/admin/stock/LoadState";
import { Button } from "@/components/ui/button";
import { changeLabel, changeValue, HISTORY_PAGE, loadHistory, type Change } from "@/lib/safety";
import { Block } from "./parts";

export function HistorySection() {
  const [changes, setChanges] = useState<Change[]>([]);
  const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [problem, setProblem] = useState<string | null>(null);

  const load = useCallback(async (from: number) => {
    setLoading(true);
    setProblem(null);
    try {
      const page = await loadHistory(from);
      // A change made meanwhile pushes the list down, so a row can come twice.
      setChanges((c) => (from ? [...c, ...page.filter((p) => !c.some((x) => x.id === p.id))] : page));
      setMore(page.length === HISTORY_PAGE);
    } catch (e) {
      setProblem(e instanceof Error ? e.message : "The history could not be loaded.");
    }
    setLoading(false);
  }, []);
  useEffect(() => { void load(0); }, [load]);

  return (
    <Block title="Who changed what" note="Every change to the settings and website texts, newest first. Only admins see this, and nobody can edit it.">
      {!changes.length && (loading || problem) ? <LoadState loading={loading} problem={problem} retry={() => load(0)} /> : !changes.length ? (
        <p className="py-6 text-center text-sm text-muted-foreground">No changes yet. The next one you save shows here.</p>
      ) : (
        <>
          <ul className="divide-y">
            {changes.map((c) => (
              <li key={c.id} className="space-y-1 py-3 text-sm">
                <p className="font-medium">{changeLabel(c)}</p>
                <p className="line-clamp-4 break-words">
                  <span className="text-muted-foreground">From </span><span className="text-muted-foreground line-through decoration-muted-foreground/50">{changeValue(c.field, c.old_value)}</span>
                  <span className="text-muted-foreground"> to </span>{changeValue(c.field, c.new_value)}
                </p>
                <p className="text-xs text-muted-foreground">{format(new Date(c.changed_at), "d MMM yyyy, HH:mm")}, {c.changed_by_name ?? "outside the admin (Supabase or Lovable)"}</p>
              </li>
            ))}
          </ul>
          {problem && <p role="alert" className="text-sm text-destructive">{problem}</p>}
          {more && <Button variant="outline" size="sm" disabled={loading} onClick={() => load(changes.length)}>Show more</Button>}
        </>
      )}
    </Block>
  );
}

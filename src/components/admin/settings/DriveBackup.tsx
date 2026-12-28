import { useCallback, useEffect, useState } from "react";
import { format } from "date-fns";
import { AlertTriangle, CheckCircle2, CloudUpload, ExternalLink, Loader2 } from "lucide-react";
import { LoadState } from "@/components/admin/stock/LoadState";
import { Button } from "@/components/ui/button";
import { toast } from "@/hooks/use-toast";
import { backupProblem, isRunning, loadBackups, makeBackup, megabytes, type DriveRun } from "@/lib/safety";
import { Block } from "./parts";

const when = (date: string) => format(new Date(date), "d MMM yyyy, HH:mm");

export function DriveBackup() {
  const [runs, setRuns] = useState<DriveRun[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);

  const load = useCallback(() => loadBackups().then((r) => { setRuns(r); setProblem(null); }, (e: Error) => setProblem(e.message)), []);
  useEffect(() => { void load(); }, [load]);

  const latest = runs?.[0];
  const running = isRunning(latest);
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(load, 4000);
    return () => clearInterval(timer);
  }, [running, load]);

  const start = async () => {
    setAsking(true);
    try { await makeBackup(); }
    catch (e) { toast({ title: "The copy was not started", description: e instanceof Error ? e.message : undefined, variant: "destructive" }); }
    await load();
    setAsking(false);
  };

  const wrong = backupProblem(latest);
  const good = runs?.find((r) => r.status === "ok");

  return (
    <Block title="Every Sunday to Google Drive" note={'A full copy is saved by itself in the "DreamNest Backups" folder. Admins get an alert if it fails.'}>
      {!runs || (problem && !runs) ? <LoadState loading={!problem} problem={problem} retry={load} /> : (
        <>
          <div className="space-y-2 text-sm" aria-live="polite">
            {running && <p className="flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Making a copy. This can take a minute.</p>}
            {wrong && <p role="alert" className="flex items-start gap-2 font-medium text-destructive"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /> {when(latest!.created_at)}: {wrong}</p>}
            {good ? (
              <p className="flex items-start gap-2">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-green-600" aria-hidden />
                <span>
                  Last good copy: <span className="font-medium">{when(good.finished_at ?? good.created_at)}</span>
                  <span className="text-muted-foreground"> ({good.row_count?.toLocaleString("en-US")} rows, {megabytes(good.size_bytes ?? 0)})</span>
                </span>
              </p>
            ) : !running && <p className="text-muted-foreground">No copy in Google Drive yet.</p>}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={running || asking} onClick={start}><CloudUpload className="mr-1.5 h-4 w-4" /> Make a copy now</Button>
            {good?.file_url && (
              <Button size="sm" variant="outline" asChild>
                <a href={good.file_url} target="_blank" rel="noreferrer"><ExternalLink className="mr-1.5 h-4 w-4" /> Open it in Drive</a>
              </Button>
            )}
          </div>
        </>
      )}
    </Block>
  );
}

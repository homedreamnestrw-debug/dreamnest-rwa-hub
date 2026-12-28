import { useState } from "react";
import { Download, Loader2 } from "lucide-react";
import { ChipButton } from "@/components/admin/stock/ChipButton";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { toast } from "@/hooks/use-toast";
import { BACKUP_GROUPS, backupExcel, backupJson, readBackup } from "@/lib/backup";
import { Block } from "./parts";

function save(file: Blob, name: string) {
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export function Backup() {
  const [chosen, setChosen] = useState<string[]>(BACKUP_GROUPS.map((g) => g.id));
  const [excel, setExcel] = useState(true);
  const [reading, setReading] = useState<string | null>(null);
  const [missing, setMissing] = useState<string[]>([]);

  const run = async () => {
    setMissing([]);
    setReading("");
    try {
      const result = await readBackup(chosen, setReading);
      if (!result.lists.length) throw new Error("Nothing could be read. Check the internet connection and try again.");
      const name = `dreamnest-backup-${new Date().toLocaleDateString("sv")}`;
      if (excel) save(await backupExcel(result), `${name}.xlsx`);
      else save(backupJson(result), `${name}.json`);
      setMissing(result.missing);
      const rows = result.lists.reduce((n, l) => n + l.rows.length, 0);
      if (!result.missing.length) toast({ title: "Backup downloaded", description: `${rows.toLocaleString("en-US")} rows from ${result.lists.length} lists.` });
    } catch (e) {
      toast({ title: "The backup was not made", description: e instanceof Error ? e.message : undefined, variant: "destructive" });
    }
    setReading(null);
  };

  return (
    <Block title="Download a copy" note="Keep it somewhere safe: it holds customer details and cost prices. Product photos and receipt files are not in it.">
      <div className="grid gap-2 sm:grid-cols-2">
        {BACKUP_GROUPS.map((g) => (
          <label key={g.id} className="flex cursor-pointer items-start gap-3 rounded-lg border p-3 hover:bg-muted/40">
            <Checkbox checked={chosen.includes(g.id)} disabled={reading !== null} className="mt-0.5"
              onCheckedChange={(on) => setChosen((c) => (on ? [...c, g.id] : c.filter((id) => id !== g.id)))} />
            <span>
              <span className="block text-sm font-medium">{g.label}</span>
              <span className="block text-xs text-muted-foreground">{g.lists.map((l) => l.title).join(", ")}</span>
            </span>
          </label>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <ChipButton on={excel} onClick={() => setExcel(true)}>Excel, to read</ChipButton>
        <ChipButton on={!excel} onClick={() => setExcel(false)}>JSON, to restore</ChipButton>
      </div>
      <Button onClick={run} disabled={reading !== null || !chosen.length}>
        {reading !== null ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Download className="mr-2 h-4 w-4" />}
        {reading === null ? "Download the copy" : reading ? `Reading ${reading}` : "Starting"}
      </Button>
      {missing.length > 0 && <p role="alert" className="text-sm font-medium text-destructive">The copy was downloaded without: {missing.join(", ")}. Try again, or tell us if it keeps happening.</p>}
    </Block>
  );
}

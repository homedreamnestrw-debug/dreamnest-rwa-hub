import { useRef, useState } from "react";
import { FileText, Loader2, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "@/hooks/use-toast";
import { addFile, MAX_FILE, removeFile, useRefreshShipments, useShipmentFiles, type ShipmentFile } from "@/lib/shipments";

/** Loading photos, packing list, supplier list, customs papers. */
export function ShipmentFiles({ id }: { id: string }) {
  const { data: files, isError, refetch } = useShipmentFiles(id);
  const refresh = useRefreshShipments();
  const picker = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  const add = async (list: File[]) => {
    setBusy(true);
    const problems: string[] = [];
    for (const f of list) {
      const problem = f.size > MAX_FILE ? "larger than 15 MB" : await addFile(id, f).catch((e: Error) => e.message);
      if (problem) problems.push(`${f.name}: ${problem}`);
    }
    await refresh();
    setBusy(false);
    if (problems.length) toast({ title: `${problems.length} of ${list.length} not added`, description: problems.join(". "), variant: "destructive" });
  };
  const remove = async (f: ShipmentFile) => {
    if (!window.confirm(`Delete ${f.name}?`)) return;
    const problem = await removeFile(f);
    if (problem) toast({ title: "Not deleted", description: problem, variant: "destructive" });
    await refresh();
  };

  return (
    <section aria-label="Papers and photos" className="rounded-lg border bg-card p-4">
      <h3 className="mb-3 font-semibold">Papers and photos</h3>
      <input ref={picker} type="file" multiple className="hidden" aria-label="Add papers or photos" accept="image/*,application/pdf,.xls,.xlsx,.csv,.doc,.docx"
        onChange={(e) => { const list = [...(e.target.files ?? [])]; e.target.value = ""; if (list.length) void add(list); }} />
      {isError && <p className="mb-3 text-sm text-destructive">The files could not be loaded. <button type="button" className="underline" onClick={() => refetch()}>Try again</button></p>}
      <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4">
        {(files ?? []).map((f) => (
          <li key={f.id} className="relative">
            <a href={f.url ?? undefined} target="_blank" rel="noopener noreferrer" className="block">
              {f.mime?.startsWith("image/") && f.url
                ? <img src={f.url} alt={f.name} loading="lazy" className="aspect-square w-full rounded-md border object-cover" />
                : <span className="flex aspect-square w-full items-center justify-center rounded-md border bg-muted"><FileText className="h-7 w-7 text-muted-foreground" /></span>}
              <span className="mt-1 block truncate text-xs text-muted-foreground" title={f.name}>{f.name}</span>
            </a>
            <Button type="button" variant="secondary" size="icon" className="absolute right-1 top-1 h-7 w-7 rounded-full shadow" aria-label={`Delete ${f.name}`} onClick={() => remove(f)}><X className="h-3.5 w-3.5" /></Button>
          </li>
        ))}
        <li>
          <button type="button" disabled={busy} onClick={() => picker.current?.click()}
            className="flex aspect-square w-full flex-col items-center justify-center gap-1 rounded-md border border-dashed text-sm text-muted-foreground hover:border-primary">
            {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Plus className="h-5 w-5" />}{busy ? "Adding" : "Add"}
          </button>
        </li>
      </ul>
    </section>
  );
}

import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Download, FileUp, ImagePlus, Loader2, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ProductThumb } from "@/components/ui/product-thumb";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/hooks/use-toast";
import { isChinese, type Purchasing } from "@/lib/purchasing";
import { guessCategory } from "@/lib/productDetails";
import { addFile, CURRENCIES, currencyName, formatMoney, formatRate, lastRate, MAX_FILE, rateOf, type Currency, type Shipment } from "@/lib/shipments";
import { buildStockGroups, filterGroups, type StockLine } from "@/lib/stock";
import {
  askReader, findProduct, findSupplier, isOurList, lineForPhoto, lineProblems, optionName, ordersOf, readTable, saveList, shareVolume, tableText, toListLine, uploadPhotos, type ListLine, type Photo, type ReadList,
} from "@/lib/supplierList";
import { emptyList, pdfPages, photoPage, readSheet, type Sheet } from "@/lib/supplierListFiles";
import { visibleImages } from "@/lib/utils";
import { ChipButton } from "../ChipButton";
import { DecimalBox } from "../DecimalBox";
import { NumberBox } from "../NumberBox";

export interface Category { id: string; name: string }
const CARD = "rounded-lg border bg-card p-4";
const SELECT = "h-11 w-full rounded-md border border-input bg-background px-2 text-sm";
const toPhoto = (file: File): Photo => ({ id: crypto.randomUUID(), file, preview: URL.createObjectURL(file) });
const fullName = (s: StockLine) => [s.product.name, s.option?.variant_name].filter(Boolean).join(", ");
const MAX_TEXT = 30_000;

const emptyLine = (): ListLine => ({ id: crypto.randomUUID(), supplier: "", code: "", supplierName: "", name: "", size: "", color: "", quantity: null, price: null, cbm: null, cbmTotal: null, category: "", match: null, maybe: null, photos: [] });

/** A supplier's list, or products typed by hand, become supplier orders in this shipment. Products the shop does not have yet are made, hidden. */
export function UploadList({ shipment, shipments, data, categories, byHand, onBack, onSaved }: {
  shipment: Shipment; shipments: Shipment[]; data: Purchasing; categories: Category[]; byHand: boolean; onBack: () => void; onSaved: () => Promise<unknown>;
}) {
  /** For every line that has none of its own. */
  const [supplier, setSupplier] = useState("");
  const [currency, setCurrency] = useState<Currency>("CNY");
  const chosenCurrency = useRef(false);
  /** What the lists on the screen say. One order has one currency. */
  const readCurrency = useRef<Currency | null>(null);
  const [typedRate, setTypedRate] = useState<number | null | undefined>();
  const [pasted, setPasted] = useState("");
  const [lines, setLines] = useState<ListLine[]>(() => (byHand ? [emptyLine()] : []));
  const [loose, setLoose] = useState<Photo[]>([]);
  const [papers, setPapers] = useState<File[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [onlyWrong, setOnlyWrong] = useState(false);
  const listPicker = useRef<HTMLInputElement>(null);
  const photoPicker = useRef<HTMLInputElement>(null);
  const stock = useMemo(() => buildStockGroups(data.stock, null), [data.stock]);
  const stockLines = useMemo(() => stock.flatMap((g) => g.lines), [stock]);

  // The empty line of the start is nothing to lose.
  const filled = lines.some((l) => l.name.trim() || l.supplierName || l.code || l.match || l.quantity || l.price || l.photos.length);
  useEffect(() => {
    if (!filled) return;
    const leaving = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", leaving);
    return () => window.removeEventListener("beforeunload", leaving);
  }, [filled]);
  // The small pictures on the screen are let go with the page.
  const shown = useRef<Photo[]>([]);
  shown.current = [...lines.flatMap((l) => l.photos), ...loose];
  useEffect(() => () => shown.current.forEach((p) => URL.revokeObjectURL(p.preview)), []);

  const shipmentRate = rateOf(shipment, currency);
  const rate = shipmentRate ?? (typedRate !== undefined ? typedRate : lastRate(shipments, currency));
  const names = categories.map((c) => c.name);
  const ask = (input: Parameters<typeof askReader>[0]) => askReader(input, names, data.suppliers.map((s) => s.name));

  const take = (list: ReadList, sheet?: Sheet) => {
    if (list.lines.length && list.currency) {
      if (readCurrency.current && readCurrency.current !== list.currency) throw new Error(`Its prices are in ${currencyName(list.currency)} and the products here are in ${currencyName(readCurrency.current)}. Add these first, then upload it as its own order.`);
      readCurrency.current = list.currency;
      if (!chosenCurrency.current) setCurrency(list.currency);
    }
    setLines((old) => [...old, ...list.lines.map((r) =>
      toListLine(r, stockLines, data.orders, categories, sheet?.pictures.filter((p) => r.row !== null && p.row === r.row).map((p) => toPhoto(p.file))))]);
    return list.lines.length;
  };

  const readFile = async (file: File): Promise<number> => {
    if (file.size > MAX_FILE) throw new Error("The file is larger than 15 MB.");
    if (/\.xls$/i.test(file.name)) throw new Error("This is an old kind of Excel file. Open it and save it as .xlsx first.");
    if (/\.(xlsx|csv)$/i.test(file.name)) {
      const sheet = await readSheet(file).catch(() => { throw new Error("This Excel file could not be opened."); });
      const table = readTable(sheet.cells);
      if (isOurList(sheet.cells)) {
        if (!table) throw new Error("The list is still empty. Write the names and pieces first.");
        return take(table, sheet);
      }
      const words = tableText(sheet.cells);
      if (words.length > MAX_TEXT && !table) throw new Error("This list is too long to read at once. Split it in two files.");
      let read: ReadList | null = null;
      try {
        if (words.length > MAX_TEXT) throw new Error("Too long");
        read = await ask({ text: words });
      } catch (e) {
        // The columns say enough to go on without the reader. Names stay as the supplier wrote them.
        if (!table) throw e;
      }
      return take(read?.lines.length || !table ? read! : table, sheet);
    }
    if (file.type === "application/pdf" || /\.pdf$/i.test(file.name)) {
      const pdf = await pdfPages(file).catch(() => { throw new Error("This PDF could not be opened."); });
      let found = 0;
      try {
        for (const [i, page] of pdf.pages.entries()) {
          setBusy(`Reading page ${i + 1} of ${pdf.pages.length}`);
          try { found += take(await ask({ image: await page() })); } catch (e) {
            throw found ? new Error(`Stopped at page ${i + 1}. ${(e as Error).message} The products before it are in the list.`) : e;
          }
        }
      } finally { pdf.close(); }
      if (pdf.more) toast({ title: `Only the first ${pdf.pages.length} pages were read`, description: `${pdf.more} more are in this PDF.` });
      return found;
    }
    if (!file.type.startsWith("image/")) throw new Error("Choose an Excel, CSV, PDF or photo file.");
    return take(await ask({ image: await photoPage(file) }));
  };

  const run = async (jobs: { name: string; paper?: File; job: () => Promise<number> }[]) => {
    const problems: string[] = [];
    for (const [i, { name, paper, job }] of jobs.entries()) {
      setBusy(jobs.length > 1 ? `Reading ${i + 1} of ${jobs.length}` : "Reading the list");
      try {
        if (!(await job())) problems.push(`${name}: no products were found in it.`);
        else if (paper) setPapers((old) => [...old.filter((f) => f.name !== paper.name || f.size !== paper.size), paper]);
      } catch (e) { problems.push(`${name}: ${(e as Error).message}`); }
    }
    setBusy(null);
    if (problems.length) toast({ title: problems.length === jobs.length ? "Nothing was read" : "Not everything was read", description: problems.join(" "), variant: "destructive" });
    return !problems.length;
  };
  const readPasted = async () => { if (await run([{ name: "Text", job: async () => take(await ask({ text: pasted })) }])) setPasted(""); };

  const change = (id: string, part: Partial<ListLine>) => setLines((old) => old.map((l) => (l.id === id ? { ...l, ...part } : l)));
  const addPhotos = (id: string, photos: Photo[]) => setLines((old) => old.map((l) => (l.id === id ? { ...l, photos: [...l.photos, ...photos] } : l)));
  const dropPhotos = (files: File[]) => {
    const rest: Photo[] = [];
    let placed = 0;
    files.filter((f) => f.type.startsWith("image/")).forEach((f) => {
      const id = lineForPhoto(f.name, lines);
      const photo = toPhoto(f);
      if (id) { addPhotos(id, [photo]); placed++; } else rest.push(photo);
    });
    setLoose((old) => [...old, ...rest]);
    if (placed) toast({ title: `${placed} ${placed === 1 ? "photo" : "photos"} matched by name`, description: rest.length ? rest.length === 1 ? "Say which product the other one shows." : `Say which products the other ${rest.length} show.` : undefined });
  };

  const problems = new Map(lines.map((l) => [l.id, lineProblems(l, lines)]));
  const wrong = lines.filter((l) => problems.get(l.id)!.length);
  const fresh = lines.filter((l) => !l.match && !l.maybe);
  const total = lines.reduce((s, l) => s + (l.quantity ?? 0) * (l.price ?? 0), 0);
  const complete = lines.map((l) => ({ ...l, supplier: l.supplier.trim() || supplier.trim() }));
  const orders = ordersOf(complete, data.suppliers);
  const stop = !lines.length ? "Choose a list first" : currency !== "RWF" && !rate ? "Write the exchange rate"
    : wrong.length ? `${wrong.length} ${wrong.length === 1 ? "line needs" : "lines need"} you` : lines.length > 300 ? "Add at most 300 products at a time" : null;

  const save = async () => {
    const photos = fresh.flatMap((l) => l.photos);
    let sent = 0;
    setBusy(photos.length ? `Sending photo 1 of ${photos.length}` : "Saving");
    let error = await uploadPhotos(photos, () => { sent++; setBusy(sent < photos.length ? `Sending photo ${sent + 1} of ${photos.length}` : "Saving"); }).catch((e: Error) => e.message);
    if (!error) error = await saveList({ shipmentId: shipment.id, currency, rate, lines: complete, stock: stockLines });
    if (error) { setBusy(null); return void toast({ title: "Nothing was added", description: error, variant: "destructive" }); }
    // The list itself stays with the papers of the shipment.
    let lost = 0;
    for (const f of papers) if (await addFile(shipment.id, f).catch(() => "failed")) lost++;
    await onSaved();
    toast({ title: `${lines.length} products added to ${shipment.shipment_number}`, description: [fresh.length && "The new ones stay hidden until you approve the shipment.", lost && "The list itself could not be kept with the papers."].filter(Boolean).join(" ") || undefined });
    onBack();
  };

  const back = () => { if (!filled || window.confirm("Leave without adding these products?")) onBack(); };
  const download = async () => {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(await emptyList(names));
    link.download = "dreamnest-product-list.xlsx";
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  };

  return (
    <div className="space-y-4">
      <Button variant="ghost" size="sm" className="-ml-2" disabled={!!busy} onClick={back}><ArrowLeft className="mr-1.5 h-4 w-4" /> Shipment {shipment.shipment_number}</Button>
      <section aria-label="The list" className={`${CARD} space-y-4`}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">{byHand ? "Add products by hand" : "Upload a supplier's list"}</h2>
            <p className="text-sm text-muted-foreground">{byHand ? "One line for each product, size and colour. The same name on several lines becomes one product." : "Chinese is translated. You check everything before it is saved."}</p>
          </div>
          {!byHand && <Button variant="outline" size="sm" onClick={download}><Download className="mr-1.5 h-4 w-4" /> Download our empty list</Button>}
        </div>
        {!byHand && <div className="grid gap-4 md:grid-cols-2">
          <button type="button" disabled={!!busy} onClick={() => listPicker.current?.click()}
            onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); void run([...e.dataTransfer.files].map((f) => ({ name: f.name, paper: f, job: () => readFile(f) }))); }}
            className="flex min-h-36 flex-col items-center justify-center gap-1.5 rounded-lg border-2 border-dashed px-4 text-center text-sm hover:border-primary">
            {busy ? <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /> : <FileUp className="h-6 w-6 text-muted-foreground" />}
            <span className="font-medium" aria-live="polite">{busy ?? "Choose the list"}</span>
            {!busy && <span className="text-muted-foreground">Excel, PDF or photos of it</span>}
          </button>
          <input ref={listPicker} type="file" multiple className="hidden" aria-label="Choose the list" accept=".xlsx,.xls,.csv,application/pdf,image/*"
            onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ""; if (files.length) void run(files.map((f) => ({ name: f.name, paper: f, job: () => readFile(f) }))); }} />
          <div className="flex flex-col gap-2">
            <Textarea aria-label="Paste the list" className="min-h-24 flex-1" maxLength={MAX_TEXT} placeholder="Or paste the text from WeChat here" value={pasted} onChange={(e) => setPasted(e.target.value)} />
            <Button variant="outline" disabled={!!busy || !pasted.trim()} onClick={readPasted}>Read this text</Button>
          </div>
        </div>}
        <div className={`flex flex-wrap items-end gap-x-6 gap-y-4 text-sm ${byHand ? "" : "border-t pt-4"}`}>
          <label className="w-full space-y-1.5 sm:w-72"><span className="block font-medium">Supplier <span className="font-normal text-muted-foreground">{byHand ? "for every line without its own" : "if the list does not say it"}</span></span>
            <Input aria-label="Supplier" list="list-suppliers" className="h-11" maxLength={200} placeholder="Can stay empty" value={supplier} onChange={(e) => setSupplier(e.target.value)} />
          </label>
          <datalist id="list-suppliers">{data.suppliers.map((s) => <option key={s.id} value={s.name} />)}</datalist>
          <div className="space-y-1.5"><p className="font-medium">Prices in</p>
            <div className="flex flex-wrap items-center gap-2">
              {CURRENCIES.map((c) => <ChipButton key={c} on={c === currency} onClick={() => { chosenCurrency.current = true; setCurrency(c); setTypedRate(undefined); }}>{currencyName(c)}</ChipButton>)}
              {currency !== "RWF" && (shipmentRate
                ? <span className="text-muted-foreground">1 {currencyName(currency)} = Rwf {formatRate(Number(shipmentRate))}, from the shipment</span>
                : <span className="flex items-center gap-2">1 {currencyName(currency)} = Rwf <DecimalBox key={currency} label="Exchange rate" value={rate} onChange={setTypedRate} /></span>)}
            </div>
          </div>
        </div>
      </section>

      {fresh.length > 0 && (
        <section aria-label="Photos" className={`${CARD} space-y-3`}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 flex-1 basis-64">
              <h3 className="font-semibold">Photos of the new products</h3>
              <p className="text-sm text-muted-foreground">Choose them all at once. A photo named like the product or its code goes to the right one.</p>
            </div>
            <Button variant="outline" disabled={!!busy} onClick={() => photoPicker.current?.click()}><ImagePlus className="mr-2 h-4 w-4" /> Add photos</Button>
            <input ref={photoPicker} type="file" multiple accept="image/*" className="hidden" aria-label="Add photos" onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ""; dropPhotos(files); }} />
          </div>
          {loose.length > 0 && (
            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {loose.map((p) => (
                <li key={p.id} className="flex items-center gap-3">
                  <img src={p.preview} alt={p.file.name} className="h-16 w-16 shrink-0 rounded-md border object-contain" />
                  <span className="min-w-0 flex-1 space-y-1">
                    <span className="block truncate text-xs text-muted-foreground">{p.file.name}</span>
                    <select className={SELECT} aria-label={`Product of ${p.file.name}`} value="" onChange={(e) => { addPhotos(e.target.value, [p]); setLoose((old) => old.filter((x) => x !== p)); }}>
                      <option value="">Which product?</option>{fresh.map((l) => <option key={l.id} value={l.id}>{[l.name || l.supplierName || l.code, optionName(l)].filter(Boolean).join(", ")}</option>)}
                    </select>
                  </span>
                  <button type="button" className="p-1 text-muted-foreground hover:text-destructive" aria-label={`Leave out ${p.file.name}`} onClick={() => { URL.revokeObjectURL(p.preview); setLoose((old) => old.filter((x) => x !== p)); }}><X className="h-4 w-4" /></button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {(byHand || lines.length > 0) && (
        <section aria-label="Products in the list" className={`${CARD} space-y-3`}>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="mr-auto font-semibold">{byHand ? "Products" : "Check the products"}</h3>
            <ChipButton on={!onlyWrong} onClick={() => setOnlyWrong(false)}>All {lines.length}</ChipButton>
            <ChipButton on={onlyWrong} onClick={() => setOnlyWrong(true)}>To check {wrong.length}</ChipButton>
          </div>
          <ul className="divide-y">
            {lines.filter((l) => !onlyWrong || problems.get(l.id)!.length).map((l) => (
              <LineCard key={l.id} line={l} supplier={supplier} known={!!findSupplier(l.supplier, data.suppliers)} stock={stockLines} groups={stock} categories={categories} currency={currency} problems={problems.get(l.id)!} busy={!!busy}
                onCheck={() => {
                  const category = l.category || guessCategory({ title: l.name, description: "", key_features: [], whats_included: [] }, categories) || "";
                  change(l.id, { ...findProduct(l, stockLines, data.orders), category });
                }}
                onChange={(part) => change(l.id, part)} onPhotos={(files) => addPhotos(l.id, files.map(toPhoto))}
                onRemove={() => { l.photos.forEach((p) => URL.revokeObjectURL(p.preview)); setLines((old) => old.filter((x) => x.id !== l.id)); if (lines.length === 1) { setPapers([]); readCurrency.current = null; } }} />
            ))}
          </ul>
          {onlyWrong && !wrong.length && <p className="py-4 text-center text-sm text-muted-foreground">Everything is filled in.</p>}
          <Button variant="outline" size="sm" disabled={!!busy} onClick={() => { setOnlyWrong(false); setLines((old) => [...old, emptyLine()]); }}><Plus className="mr-1.5 h-4 w-4" /> Add a line</Button>
          <div className="border-t pt-4 text-sm">
            <p className="font-medium">{orders.length === 1 ? "This becomes 1 supplier order" : `This becomes ${orders.length} supplier orders`}</p>
            <ul aria-label="Supplier orders" className="mt-1 space-y-0.5 text-muted-foreground">
              {orders.map((o) => <li key={o.name ?? ""}><span className="text-foreground">{o.name ?? "Without a supplier"}</span>, {o.lines} {o.lines === 1 ? "line" : "lines"}{o.isNew && <span className="text-emerald-800">, new supplier, added when you save</span>}{!o.name && ", you can choose it later in the order"}</li>)}
            </ul>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm"><b className="tabular-nums">{formatMoney(total, currency)}</b> <span className="text-muted-foreground">for {lines.reduce((s, l) => s + (l.quantity ?? 0), 0).toLocaleString("en-US")} pieces, {fresh.length} new {fresh.length === 1 ? "product" : "products or sizes"}</span></p>
            <Button className="h-11 w-full sm:w-auto" disabled={!!busy || !!stop} onClick={save}>{busy ?? stop ?? `Add ${lines.length} to the shipment`}</Button>
          </div>
        </section>
      )}
    </div>
  );
}

function LineCard({ line: l, supplier, known: knownSupplier, stock, groups, categories, currency, problems, busy, onCheck, onChange, onPhotos, onRemove }: {
  line: ListLine; supplier: string; known: boolean; stock: StockLine[]; groups: ReturnType<typeof buildStockGroups>; categories: Category[]; currency: Currency; problems: string[]; busy: boolean; onCheck: () => void;
  onChange: (part: Partial<ListLine>) => void; onPhotos: (files: File[]) => void; onRemove: () => void;
}) {
  const [search, setSearch] = useState<string | null>(null);
  const known = stock.find((s) => s.key === l.match);
  // A Chinese name is saved but not shown, unless it is all there is to go by.
  const [hideInvoice] = useState(isChinese(l.supplierName) && (!!l.name.trim() || !!known));
  const maybe = stock.find((s) => s.key === l.maybe);
  // A typed product is looked up in the shop when its box is left, until the person says it is new.
  const checked = useRef(`${l.name}|${l.code}|${l.size}|${l.color}`);
  const isNew = useRef(false);
  const check = () => {
    const now = `${l.name}|${l.code}|${l.size}|${l.color}`;
    if (known || maybe || isNew.current || now === checked.current || !(l.name.trim() || l.code.trim())) return;
    checked.current = now;
    onCheck();
  };
  const sizes = maybe ? stock.filter((s) => s.product.id === maybe.product.id) : [];
  const label = l.name || l.supplierName || l.code || "new line";
  const found = search?.trim() ? filterGroups(groups, search, new Set()).flatMap((g) => g.lines).slice(0, 8) : [];
  const link = "font-medium text-foreground underline underline-offset-4";
  const field = (key: "size" | "color" | "supplierName" | "code", title: string, max: number, className = "") => (
    <label className={className}><span className="mb-1 block text-xs text-muted-foreground">{title}</span><Input aria-label={`${title} ${label}`} className="h-10" maxLength={max} value={l[key]} onBlur={check} onChange={(e) => onChange({ [key]: e.target.value })} /></label>
  );
  return (
    <li className="space-y-3 py-4 text-sm">
      <div className="flex items-start gap-3">
        {known ? <ProductThumb src={visibleImages(known.product)[0]} alt={known.product.name} className="h-14 w-14" /> : (
          <label className="relative flex h-14 w-14 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-md border border-dashed bg-muted hover:border-primary">
            {l.photos.length ? <img src={l.photos[0].preview} alt="" className="h-full w-full bg-white object-contain" /> : <ImagePlus className="h-5 w-5 text-muted-foreground" />}
            {l.photos.length > 1 && <span className="absolute bottom-0 right-0 rounded-tl bg-primary px-1 text-xs text-primary-foreground">{l.photos.length}</span>}
            <input type="file" multiple accept="image/*" className="sr-only" disabled={busy} aria-label={`Photo of ${label}`} onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ""; onPhotos(files); }} />
          </label>
        )}
        <div className="min-w-0 flex-1 space-y-1.5">
          {known ? <p className="font-medium leading-snug">{fullName(known)}</p>
            : <Input aria-label={`Shop name ${label}`} className="h-10 font-medium" maxLength={200} placeholder="Name in the shop" value={l.name} onBlur={check} onChange={(e) => onChange({ name: e.target.value })} />}
          {known ? (
            <p className="text-muted-foreground"><span className="text-emerald-800">{known.product.is_active ? "You have it, stock is added on arrival." : "Hidden now, it goes in the shop when you approve."}</span> <button type="button" className={link} onClick={() => { isNew.current = true; onChange({ match: null, maybe: null, name: l.name || known.product.name }); }}>Not this one</button></p>
          ) : maybe ? (
            <div className="flex flex-wrap items-center gap-2 rounded-md bg-amber-100 px-3 py-2 text-amber-950">
              <span className="basis-full sm:basis-auto">Is this your {maybe.product.name}?</span>
              {sizes.length > 1
                ? <select className="h-9 rounded-md border border-input bg-background px-2" aria-label={`Size of ${label}`} value="" onChange={(e) => onChange({ match: e.target.value, maybe: null })}><option value="">Yes, choose the size</option>{sizes.map((s) => <option key={s.key} value={s.key}>{s.option?.variant_name}</option>)}</select>
                : <Button size="sm" variant="outline" onClick={() => onChange({ match: maybe.key, maybe: null })}>Yes</Button>}
              <Button size="sm" variant="outline" onClick={() => { isNew.current = true; onChange({ maybe: null }); }}>No, it is new</Button>
              {sizes.length > 1 && <span className="basis-full text-xs">Is the size new? Add it to the product under Products first.</span>}
            </div>
          ) : <p className="text-muted-foreground">New, hidden until you approve the shipment. <button type="button" className={link} onClick={() => setSearch(search === null ? "" : null)}>I have it already</button></p>}
          {!known && !maybe && search !== null && (
            <div className="space-y-1">
              <Input autoFocus aria-label={`Find ${label}`} className="h-10" placeholder="Search your products" value={search} onChange={(e) => setSearch(e.target.value)} />
              <ul className="divide-y rounded-md border empty:hidden">
                {found.map((s) => <li key={s.key}><button type="button" className="w-full px-3 py-2 text-left hover:bg-muted" onClick={() => { onChange({ match: s.key }); setSearch(null); }}>{fullName(s)}</button></li>)}
              </ul>
            </div>
          )}
        </div>
        <button type="button" className="p-1 text-muted-foreground hover:text-destructive" aria-label={`Remove ${label}`} disabled={busy} onClick={onRemove}><X className="h-4 w-4" /></button>
      </div>
      <div className="grid grid-cols-6 gap-2 lg:grid-cols-[1.4fr_1.6fr_1fr_1fr_1fr_1.3fr_5rem_5.5rem_5.5rem]">
        <label className={hideInvoice ? "col-span-6 lg:col-span-2" : "col-span-6 lg:col-span-1"}><span className="mb-1 block text-xs text-muted-foreground">Supplier{l.supplier.trim() && !knownSupplier ? ", new" : ""}</span>
          <Input aria-label={`Supplier ${label}`} list="list-suppliers" className="h-10" maxLength={200} placeholder={supplier.trim() || "Not known"} value={l.supplier} onChange={(e) => onChange({ supplier: e.target.value })} />
        </label>
        {!hideInvoice && field("supplierName", "Name on the invoice", 200, "col-span-4 lg:col-span-1")}
        {field("code", "Code", 80, hideInvoice ? "col-span-6 lg:col-span-1" : "col-span-2 lg:col-span-1")}
        {!known ? <>
          {field("size", "Size", 60, "col-span-3 lg:col-span-1")}
          {field("color", "Colour", 60, "col-span-3 lg:col-span-1")}
          <label className="col-span-6 lg:col-span-1"><span className="mb-1 block text-xs text-muted-foreground">Category</span>
            <select className="h-10 w-full rounded-md border border-input bg-background px-2" aria-label={`Category ${label}`} value={l.category} onChange={(e) => onChange({ category: e.target.value })}>
              <option value="">Choose</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
        </> : <span className="hidden lg:col-span-3 lg:block" />}
        <label className="col-span-2 lg:col-span-1"><span className="mb-1 block text-xs text-muted-foreground">Pieces</span><NumberBox className="h-10 w-full" label={`Pieces ${label}`} value={l.quantity ?? 0} onChange={(n) => onChange({ quantity: n || null, ...(l.cbmTotal && { cbm: shareVolume(l.cbmTotal, n) }) })} /></label>
        <label className="col-span-2 lg:col-span-1"><span className="mb-1 block text-xs text-muted-foreground">{currencyName(currency)} for one</span><DecimalBox className="h-10 w-full" placeholder="?" label={`Price ${label}`} value={l.price} onChange={(price) => onChange({ price })} /></label>
        <label className="col-span-2 lg:col-span-1"><span className="mb-1 block text-xs text-muted-foreground">CBM of one</span><DecimalBox className="h-10 w-full" placeholder="?" label={`CBM ${label}`} value={l.cbm} onChange={(cbm) => onChange({ cbm, cbmTotal: null })} /></label>
      </div>
      {l.cbmTotal && !l.quantity && <p className="text-muted-foreground">{l.cbmTotal} CBM together. Write the pieces and the CBM of one is worked out.</p>}
      {problems.length > 0 && <p className="font-medium text-destructive">{problems.join(". ")}</p>}
    </li>
  );
}

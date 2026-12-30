import { useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ChevronRight, Sparkles } from "lucide-react";
import { ProductAutoFill } from "@/components/admin/ProductAutoFill";
import { ProductImageUpload } from "@/components/admin/ProductImageUpload";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ProductThumb } from "@/components/ui/product-thumb";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/hooks/use-toast";
import { listToText, matchCategoryName, textToList } from "@/lib/productDetails";
import { useRefreshShipments } from "@/lib/shipments";
import { saveNewProduct, stillToDo, useNewProducts, type NewProduct } from "@/lib/supplierList";
import { visibleImages } from "@/lib/utils";
import type { Category } from "./UploadList";

/** The products of a shipment that the shop does not show yet, and what they still need. */
export function NewProducts({ shipmentId, categories }: { shipmentId: string; categories: Category[] }) {
  const { data, isError, refetch } = useNewProducts(shipmentId);
  const [open, setOpen] = useState<NewProduct | null>(null);
  if (isError) return <p className="rounded-lg border bg-card p-4 text-sm text-destructive">The new products could not be loaded. <button type="button" className="underline" onClick={() => refetch()}>Try again</button></p>;
  if (!data?.length) return null;
  const ready = data.filter((p) => !stillToDo(p).length).length;
  return (
    <section aria-label="New products" className="rounded-lg border bg-card p-4">
      <div className="flex items-baseline justify-between gap-3"><h3 className="font-semibold">New products</h3><span className="text-sm text-muted-foreground">{ready} of {data.length} ready</span></div>
      <p className="text-sm text-muted-foreground">Hidden from the shop. They go live with their price when the costs are approved.</p>
      <ul className="mt-2 divide-y">
        {data.map((p) => {
          const todo = stillToDo(p);
          return (
            <li key={p.id}>
              <button type="button" className="flex w-full items-center gap-3 py-2.5 text-left text-sm hover:bg-muted/50" onClick={() => setOpen(p)}>
                <ProductThumb src={visibleImages(p)[0]} alt={p.name} className="h-11 w-11" />
                <span className="min-w-0 flex-1"><span className="block font-medium leading-snug">{p.name}</span>
                  <span className={todo.length ? "text-amber-800" : "text-emerald-800"}>{todo.length ? `Still to do: ${todo.join(", ")}` : "Ready"}</span></span>
                <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
              </button>
            </li>
          );
        })}
      </ul>
      {open && <NewProductDialog key={open.id} product={open} categories={categories} onClose={() => setOpen(null)} />}
    </section>
  );
}

function NewProductDialog({ product, categories, onClose }: { product: NewProduct; categories: Category[]; onClose: () => void }) {
  const cache = useQueryClient();
  const refresh = useRefreshShipments();
  const [p, setP] = useState(product);
  const [features, setFeatures] = useState(listToText(product.key_features));
  const [included, setIncluded] = useState(listToText(product.whats_included));
  const [filling, setFilling] = useState(false);
  const [saving, setSaving] = useState(false);
  const change = (part: Partial<NewProduct>) => setP((old) => ({ ...old, ...part }));

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    const error = await saveNewProduct({ ...p, key_features: textToList(features), whats_included: textToList(included) });
    if (!error) await Promise.all([refresh(), cache.invalidateQueries({ queryKey: ["admin-new-products"] })]);
    setSaving(false);
    if (error) return void toast({ title: "Product not saved", description: error, variant: "destructive" });
    onClose();
  };

  return (
    <Dialog open onOpenChange={(o) => !o && !saving && onClose()}>
      <DialogContent className="max-h-[90dvh] max-w-lg grid-cols-1 overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{product.name}</DialogTitle>
          <DialogDescription>{[product.sku, "hidden from the shop"].filter(Boolean).join(", ")}</DialogDescription>
        </DialogHeader>
        <form onSubmit={save} className="space-y-4">
          <div className="space-y-2">
            <Label>Photos</Label>
            <ProductImageUpload images={p.images ?? []} onChange={(images) => change({ images })} hiddenImages={p.hidden_images ?? []} onHiddenChange={(hidden_images) => change({ hidden_images })} />
          </div>
          <Button type="button" variant="outline" className="w-full" onClick={() => setFilling(true)}><Sparkles className="mr-2 h-4 w-4" /> Fill in from a photo or text</Button>
          <div className="space-y-2"><Label htmlFor="np-name">Name in the shop</Label><Input id="np-name" className="h-11" required maxLength={200} value={p.name} onChange={(e) => change({ name: e.target.value })} /></div>
          <div className="space-y-2"><Label htmlFor="np-category">Category</Label>
            <select id="np-category" required className="h-11 w-full rounded-md border border-input bg-background px-2 text-sm" value={p.category_id ?? ""} onChange={(e) => change({ category_id: e.target.value })}>
              <option value="" disabled>Choose</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          <div className="space-y-2"><Label htmlFor="np-description">Description</Label><Textarea id="np-description" className="min-h-28" value={p.description ?? ""} onChange={(e) => change({ description: e.target.value })} /></div>
          <div className="space-y-2"><Label htmlFor="np-included">What's included, one on each line</Label><Textarea id="np-included" value={included} onChange={(e) => setIncluded(e.target.value)} /></div>
          <div className="space-y-2"><Label htmlFor="np-features">Key features, one on each line</Label><Textarea id="np-features" value={features} onChange={(e) => setFeatures(e.target.value)} /></div>
          <Button type="submit" className="h-11 w-full" disabled={saving}>{saving ? "Saving..." : "Save, keep it hidden"}</Button>
        </form>
        <ProductAutoFill open={filling} onOpenChange={setFilling} productImages={p.images ?? []} productName={p.name} category={categories.find((c) => c.id === p.category_id)?.name} categoryNames={categories.map((c) => c.name)}
          onApply={(d) => {
            // The name on the order stays the one that was checked.
            const category = p.category_id ? null : matchCategoryName(d.category, categories);
            change({ ...(d.description && { description: d.description }), ...(category && { category_id: category }) });
            if (d.key_features.length) setFeatures(listToText(d.key_features));
            if (d.whats_included.length) setIncluded(listToText(d.whats_included));
            return category ? categories.find((c) => c.id === category)!.name : null;
          }} />
      </DialogContent>
    </Dialog>
  );
}

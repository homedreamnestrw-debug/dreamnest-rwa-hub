import { useEffect, useMemo, useRef, useState } from "react";
import { buildVariantSku } from "@/lib/sku";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Plus, X, Sparkles, ImageIcon, Trash2 } from "lucide-react";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/hooks/use-toast";
import { percentOff, regularPrice, applyPercentOff } from "@/lib/discount";

export type OptionsSchema = Record<string, string[]>;
/** Every product starts with these two option groups; empty groups aren't saved. */
export const DEFAULT_OPTIONS: OptionsSchema = { Color: [], Size: [] };
export interface VariantRow {
  id?: string;             // existing variant id
  variant_name: string;    // e.g. "Queen / Beige"
  attributes: Record<string, string>; // {Size: "Queen", Color: "Beige"}
  sku: string;
  price_override: number | null;
  /** Price before discount. When higher than the selling price the shop shows a -% badge. */
  compare_at_price?: number | null;
  cost_price?: number | null;
  is_active: boolean;
  image_url: string | null; // optional override image (must be one of product.images)
  description?: string | null; // optional variant-specific description
  stock: Record<string, number>; // location_id -> qty
}

interface Props {
  productId: string | null; // null when product not yet created
  basePrice: number;
  locations: { id: string; name: string }[];
  options: OptionsSchema;
  onOptionsChange: (next: OptionsSchema) => void;
  variants: VariantRow[];
  onVariantsChange: (next: VariantRow[]) => void;
  productImages?: string[];
  baseSku?: string;
  baseCost?: number;
  showCost?: boolean;
}

const cartesian = (lists: string[][]): string[][] => {
  if (lists.length === 0) return [];
  return lists.reduce<string[][]>(
    (acc, list) => acc.flatMap((a) => list.map((v) => [...a, v])),
    [[]]
  );
};

const blankRow = (attrs: Record<string, string>, names: string[], locations: { id: string }[]): VariantRow => {
  const stock: Record<string, number> = {};
  locations.forEach((l) => { stock[l.id] = 0; });
  return {
    variant_name: names.map((n) => attrs[n]).join(" / "),
    attributes: attrs,
    sku: "",
    price_override: null,
    compare_at_price: null,
    cost_price: null,
    is_active: true,
    image_url: null,
    description: null,
    stock,
  };
};

/**
 * Variant rows for an options schema, keeping existing rows (their id, SKU,
 * prices, image and stock) wherever they still fit:
 * - a row whose values all still exist is kept as is;
 * - when a new option group is added (e.g. Size on a colour-only product), each
 *   existing row is kept for the first value of the new group, so nothing is reset;
 * - when a group is removed, rows that become identical are merged (stock added up);
 * - a new combination is only created when it uses a newly added value, so a
 *   combination deleted by hand doesn't come back.
 */
export function buildVariantRows(
  options: OptionsSchema,
  rows: VariantRow[],
  locations: { id: string }[],
  /** Options before this change; values not in it count as newly added. */
  prevOptions: OptionsSchema = {},
): VariantRow[] {
  const names = Object.keys(options).filter((n) => options[n].length > 0);
  if (names.length === 0) return [];
  const combos = cartesian(names.map((n) => options[n]));
  const isNew = (n: string, val: string) => !(prevOptions[n] ?? []).includes(val);

  const claimed = new Set<number>();
  const out: VariantRow[] = [];
  for (const combo of combos) {
    const attrs: Record<string, string> = {};
    names.forEach((n, i) => { attrs[n] = combo[i]; });
    const variant_name = combo.join(" / ");

    const exact = rows.findIndex((r, i) => !claimed.has(i) && names.every((n) => r.attributes[n] === attrs[n]));
    if (exact >= 0) {
      claimed.add(exact);
      out.push({ ...rows[exact], attributes: attrs, variant_name });
      continue;
    }
    // Row from before a new group was added: all the values it has match.
    const partial = rows.findIndex((r, i) =>
      !claimed.has(i) &&
      names.some((n) => r.attributes[n] === undefined) &&
      names.every((n) => r.attributes[n] === undefined || r.attributes[n] === attrs[n]) &&
      !rows.some((o, j) => j !== i && names.every((n) => o.attributes[n] === attrs[n]))
    );
    if (partial >= 0) {
      claimed.add(partial);
      out.push({ ...rows[partial], attributes: attrs, variant_name });
      continue;
    }
    if (rows.length === 0 || names.some((n) => isNew(n, attrs[n]))) {
      out.push(blankRow(attrs, names, locations));
    }
  }

  // Merge rows that became duplicates (e.g. after removing an option group).
  rows.forEach((r, i) => {
    if (claimed.has(i)) return;
    const target = out.find((o) => names.every((n) => o.attributes[n] === r.attributes[n]));
    if (!target) return;
    const stock = { ...target.stock };
    Object.entries(r.stock).forEach(([loc, q]) => { stock[loc] = (stock[loc] || 0) + (q || 0); });
    target.stock = stock;
  });
  return out;
}

/** Renames an option group in the rows; rows keep their id, stock and prices. */
export function renameOptionInRows(rows: VariantRow[], oldName: string, newName: string): VariantRow[] {
  return rows.map((v) => {
    if (!(oldName in v.attributes)) return v;
    const attrs = Object.fromEntries(Object.entries(v.attributes).map(([k, val]) => [k === oldName ? newName : k, val]));
    return { ...v, attributes: attrs };
  });
}

/** Renames one value (e.g. colour "Gray" -> "Grey"); rows keep their id, stock and prices. */
export function renameValueInRows(rows: VariantRow[], optionName: string, oldVal: string, newVal: string): VariantRow[] {
  return rows.map((v) => {
    if (v.attributes[optionName] !== oldVal) return v;
    const attrs = { ...v.attributes, [optionName]: newVal };
    const parts = v.variant_name.split(" / ").map((p) => (p === oldVal ? newVal : p));
    return { ...v, attributes: attrs, variant_name: parts.join(" / ") };
  });
}

export function VariantManager({
  basePrice,
  locations,
  options,
  onOptionsChange,
  variants,
  onVariantsChange,
  productImages = [],
  baseSku = "",
  baseCost = 0,
  showCost = true,
}: Props) {
  const [newOptValue, setNewOptValue] = useState<Record<string, string>>({});
  const lastNamesRef = useRef<Record<number, string>>({});

  const optionNames = Object.keys(options);
  // Groups that have at least one value; only these make variants.
  const usedNames = optionNames.filter((n) => options[n].length > 0);
  const hasOptions = usedNames.length > 0;

  // Applies an options change and keeps the variant rows in step with it.
  const applyOptions = (nextOptions: OptionsSchema, rows: VariantRow[] = variants) => {
    onOptionsChange(nextOptions);
    onVariantsChange(buildVariantRows(nextOptions, rows, locations, options));
  };

  const addOption = () => {
    let i = 1;
    let name = "Option";
    while (options[name]) name = `Option ${++i}`;
    onOptionsChange({ ...options, [name]: [] });
  };

  const renameOption = (oldName: string, raw: string) => {
    const name = raw.trim();
    if (!name || name === oldName) return;
    if (options[name]) { toast({ title: `"${name}" already exists`, variant: "destructive" }); return; }
    // Keep group order
    onOptionsChange(Object.fromEntries(optionNames.map((n) => [n === oldName ? name : n, options[n]])));
    onVariantsChange(renameOptionInRows(variants, oldName, name));
  };

  const [editingValue, setEditingValue] = useState<{ name: string; val: string } | null>(null);
  const renameValue = (name: string, oldVal: string, raw: string) => {
    setEditingValue(null);
    const val = raw.trim();
    if (!val || val === oldVal) return;
    if (options[name].includes(val)) { toast({ title: `"${val}" already exists`, variant: "destructive" }); return; }
    onOptionsChange({ ...options, [name]: options[name].map((v) => (v === oldVal ? val : v)) });
    onVariantsChange(renameValueInRows(variants, name, oldVal, val));
  };

  const removeOption = (name: string) => {
    const { [name]: _, ...rest } = options;
    const stripped = variants.map((v) => {
      const { [name]: __, ...attrs } = v.attributes;
      return { ...v, attributes: attrs };
    });
    applyOptions(rest, stripped);
  };

  const addOptionValue = (name: string) => {
    const vals = (newOptValue[name] || "").split(",").map((x) => x.trim()).filter(Boolean);
    if (vals.length === 0) return;
    const next = [...options[name]];
    vals.forEach((v) => { if (!next.includes(v)) next.push(v); });
    setNewOptValue({ ...newOptValue, [name]: "" });
    if (next.length === options[name].length) return;
    applyOptions({ ...options, [name]: next });
  };

  const removeOptionValue = (name: string, val: string) => {
    applyOptions({ ...options, [name]: options[name].filter((v) => v !== val) });
  };

  const updateVariant = (idx: number, patch: Partial<VariantRow>) => {
    onVariantsChange(variants.map((v, i) => (i === idx ? { ...v, ...patch } : v)));
  };

  const updateVariantStock = (idx: number, locId: string, qty: number) => {
    onVariantsChange(
      variants.map((v, i) =>
        i === idx ? { ...v, stock: { ...v.stock, [locId]: qty } } : v
      )
    );
  };

  return (
    <div className="space-y-4 rounded-md border p-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <Label className="text-sm font-medium">Options</Label>
          <p className="text-xs text-muted-foreground">Type a value and press Enter (or separate several with commas). Click a value to rename it. Variants are created automatically; existing ones keep their stock and prices.</p>
        </div>
      </div>

      {/* Option groups: Color and Size by default, more can be added */}
      <div className="space-y-2">
        {optionNames.map((name) => (
          <div key={name} className="rounded-md border bg-muted/30 p-2.5 space-y-2">
            <div className="flex items-center gap-2">
              <Input
                key={name}
                defaultValue={name}
                aria-label="Option name"
                className="h-7 w-36 text-xs font-semibold"
                onBlur={(e) => { if (e.target.value.trim() !== name) renameOption(name, e.target.value); }}
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); (e.target as HTMLInputElement).blur(); } }}
              />
              <span className="text-xs text-muted-foreground flex-1">
                {options[name].length === 0 ? "Not used" : `${options[name].length} value${options[name].length === 1 ? "" : "s"}`}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-7 w-7 text-muted-foreground hover:text-destructive"
                onClick={() => {
                  const affected = variants.filter((v) => v.attributes[name] !== undefined).length;
                  if (affected > 0 && !confirm(`Remove "${name}" from all ${affected} variants?`)) return;
                  removeOption(name);
                }}
                title={`Remove ${name}`}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {options[name].map((v) => (
                editingValue?.name === name && editingValue.val === v ? (
                  <Input
                    key={v}
                    autoFocus
                    defaultValue={v}
                    aria-label={`Rename ${v}`}
                    className="h-6 w-28 text-xs"
                    onBlur={(e) => renameValue(name, v, e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") { e.preventDefault(); (e.target as HTMLInputElement).blur(); }
                      if (e.key === "Escape") setEditingValue(null);
                    }}
                  />
                ) : (
                <Badge key={v} variant="secondary" className="gap-1 font-normal">
                  <button type="button" title="Click to rename" onClick={() => setEditingValue({ name, val: v })}>{v}</button>
                  <button type="button" onClick={() => removeOptionValue(name, v)} aria-label={`Remove ${v}`}>
                    <X className="h-3 w-3" />
                  </button>
                </Badge>
                )
              ))}
              <Input
                placeholder={`Add ${name.toLowerCase()}…`}
                className="h-7 w-40 text-xs"
                value={newOptValue[name] || ""}
                onChange={(e) => setNewOptValue({ ...newOptValue, [name]: e.target.value })}
                onKeyDown={(e) => { if (e.key === "Enter" || e.key === ",") { e.preventDefault(); addOptionValue(name); } }}
                onBlur={() => addOptionValue(name)}
              />
            </div>
          </div>
        ))}
        <Button type="button" variant="ghost" size="sm" className="h-8 text-xs" onClick={addOption}>
          <Plus className="h-3.5 w-3.5 mr-1" /> Add another option
        </Button>
        {!hasOptions && (
          <p className="text-xs text-muted-foreground">
            No variants. This product will sell as a single SKU.
          </p>
        )}
      </div>

      {/* Variant rows */}
      {variants.length > 0 && (
        <div className="space-y-2">
          <div className="text-xs text-muted-foreground">
            {variants.length} variant{variants.length === 1 ? "" : "s"} — SKU auto-fills if blank; price, % off and cost use the product's if blank; stock is per location.
          </div>
          <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
            {variants.map((v, idx) => (
              <div key={idx} className="rounded-md border p-2 space-y-2 bg-card">
                <div className="flex items-center gap-2">
                  <Input
                    placeholder="Variant name"
                    value={v.variant_name}
                    onChange={(e) => updateVariant(idx, { variant_name: e.target.value })}
                    onFocus={(e) => {
                      if (lastNamesRef.current[idx] === undefined) {
                        lastNamesRef.current[idx] = e.target.value;
                      }
                    }}
                    onBlur={(e) => {
                      const next = e.target.value.trim();
                      const prev = lastNamesRef.current[idx] ?? v.variant_name;
                      if (next && next !== prev) {
                        toast({ title: "Variant renamed", description: `"${prev}" → "${next}"` });
                        lastNamesRef.current[idx] = next;
                      }
                    }}
                    className="h-7 flex-1 text-xs font-medium"
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7 text-destructive hover:text-destructive"
                    onClick={() => {
                      if (!confirm(`Remove variant "${v.variant_name || "(unnamed)"}"?`)) return;
                      onVariantsChange(variants.filter((_, i) => i !== idx));
                    }}
                    title="Delete this variant"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <label className="space-y-0.5">
                    <span className="text-[10px] uppercase tracking-wide text-muted-foreground">SKU</span>
                  <Input
                    placeholder={baseSku ? buildVariantSku(baseSku, v.variant_name, idx) : "SKU (auto)"}
                    value={v.sku}
                    onChange={(e) => updateVariant(idx, { sku: e.target.value })}
                    className="h-7 w-full text-xs"
                    title="Leave blank to auto-generate"
                  />
                  </label>
                  <label className="space-y-0.5">
                    <span className="text-[10px] uppercase tracking-wide text-muted-foreground">Price</span>
                  <Input
                    type="number"
                    placeholder={`Price (${basePrice})`}
                    value={regularPrice(v.price_override, v.compare_at_price) ?? ""}
                    onChange={(e) => {
                      if (e.target.value === "") return updateVariant(idx, { price_override: null, compare_at_price: null });
                      const r = applyPercentOff(+e.target.value, percentOff(v.price_override, v.compare_at_price));
                      updateVariant(idx, { price_override: r.price, compare_at_price: r.compare_at_price });
                    }}
                    className="h-7 w-full text-xs"
                    min={0}
                    title="Regular price (blank = product price)"
                  />
                  </label>
                  <label className="space-y-0.5">
                    <span className="text-[10px] uppercase tracking-wide text-muted-foreground">% off</span>
                  <Input
                    type="number"
                    placeholder="% off"
                    value={percentOff(v.price_override, v.compare_at_price) || ""}
                    onChange={(e) => {
                      const reg = regularPrice(v.price_override, v.compare_at_price) ?? basePrice;
                      const r = applyPercentOff(reg, e.target.value === "" ? 0 : +e.target.value);
                      updateVariant(idx, { price_override: r.price, compare_at_price: r.compare_at_price });
                    }}
                    className="h-7 w-full text-xs"
                    min={0}
                    max={95}
                    title="Discount for this variant (% off)"
                  />
                  </label>
                  {showCost && (
                  <label className="space-y-0.5">
                    <span className="text-[10px] uppercase tracking-wide text-muted-foreground">Cost</span>
                    <Input
                      type="number"
                      placeholder={`Cost (${baseCost})`}
                      value={v.cost_price ?? ""}
                      onChange={(e) =>
                        updateVariant(idx, { cost_price: e.target.value === "" ? null : +e.target.value })
                      }
                      className="h-7 w-full text-xs"
                      min={0}
                      title="Cost price (blank = product cost)"
                    />
                  </label>
                  )}
                </div>
                <Textarea
                  placeholder="Variant description (optional)"
                  value={v.description ?? ""}
                  onChange={(e) => updateVariant(idx, { description: e.target.value })}
                  rows={1}
                  className="text-xs min-h-[32px] py-1"
                />
                {locations.length > 0 && (
                  <div className="grid grid-cols-2 gap-1.5">
                    {locations.map((l) => (
                      <div key={l.id} className="flex items-center gap-2">
                        <span className="text-[11px] text-muted-foreground flex-1 truncate">{l.name}</span>
                        <Input
                          type="number"
                          min={0}
                          value={v.stock[l.id] ?? 0}
                          onChange={(e) => updateVariantStock(idx, l.id, +e.target.value || 0)}
                          className="h-7 w-20 text-xs"
                        />
                      </div>
                    ))}
                  </div>
                )}
                {productImages.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                      <ImageIcon className="h-3 w-3" />
                      Variant image (optional — shown on product page when this variant is selected)
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => updateVariant(idx, { image_url: null })}
                        className={`h-12 w-12 rounded border-2 flex items-center justify-center text-[10px] ${v.image_url == null ? "border-primary bg-primary/10" : "border-muted text-muted-foreground hover:border-foreground/50"}`}
                        title="Use default product images"
                      >
                        Default
                      </button>
                      {productImages.map((img) => {
                        const selected = v.image_url === img;
                        return (
                          <button
                            key={img}
                            type="button"
                            onClick={() => updateVariant(idx, { image_url: img })}
                            className={`h-12 w-12 rounded overflow-hidden border-2 ${selected ? "border-primary ring-2 ring-primary/30" : "border-transparent hover:border-foreground/40"}`}
                            title={selected ? "Selected" : "Use this image"}
                          >
                            <img src={img} alt="" className="w-full h-full object-cover" />
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Persist variants for a product. Inserts/updates product_variants and upserts variant_stock.
 * Variants previously present and now removed (by attribute combo) are deactivated, not deleted,
 * so historical orders keep their FK.
 */
export async function persistVariants(
  productId: string,
  variants: VariantRow[],
  baseSku = ""
): Promise<{ error: string | null }> {
  // Fetch existing variants for this product
  const { data: existing, error: fetchErr } = await supabase
    .from("product_variants")
    .select("id, attributes, is_active")
    .eq("product_id", productId);
  if (fetchErr) return { error: fetchErr.message };

  const keyOf = (attrs: Record<string, any>) =>
    Object.keys(attrs).sort().map((k) => `${k}=${attrs[k]}`).join("|");

  const existingByKey = new Map((existing ?? []).map((e: any) => [keyOf(e.attributes ?? {}), e]));
  const existingById = new Map((existing ?? []).map((e: any) => [e.id as string, e]));
  const incomingKeys = new Set(variants.map((v) => keyOf(v.attributes)));
  const incomingIds = new Set(variants.map((v) => v.id).filter(Boolean));

  // Deactivate removed
  const toDeactivate = (existing ?? []).filter(
    (e: any) => e.is_active && !incomingIds.has(e.id) && !incomingKeys.has(keyOf(e.attributes ?? {}))
  );
  if (toDeactivate.length > 0) {
    const { error } = await supabase
      .from("product_variants")
      .update({ is_active: false })
      .in("id", toDeactivate.map((e: any) => e.id));
    if (error) return { error: error.message };
  }

  // SKUs must be unique across all variants (product_variants_sku_key), including
  // inactive ones and other products. Auto-generated codes use the first two
  // letters of each value, so "Grey / Queen" and "Green / Queen" both give
  // -GR-QU. Look up the SKUs already in use and pick a free one for each row.
  const skuOwner = new Map<string, string>(); // sku -> variant id (or "new:<index>")
  {
    const prefixes = new Set<string>();
    if (baseSku) prefixes.add(baseSku);
    variants.forEach((v) => { if (v.sku) prefixes.add(v.sku); });
    for (const prefix of prefixes) {
      const { data } = await supabase
        .from("product_variants")
        .select("id, sku")
        .ilike("sku", `${prefix.replace(/[%_\\]/g, "\\$&")}%`);
      (data ?? []).forEach((r: any) => { if (r.sku) skuOwner.set(r.sku, r.id); });
    }
  }
  // Reserve SKUs typed on new rows first, so an earlier blank row's generated
  // code doesn't take a SKU a later row asked for.
  variants.forEach((v, vi) => {
    const typed = (v.sku || "").trim();
    const match = ((v.id && existingById.get(v.id)) || existingByKey.get(keyOf(v.attributes))) as any;
    if (typed && !skuOwner.has(typed)) skuOwner.set(typed, match?.id ?? `new:${vi}`);
  });
  const pickSku = (v: VariantRow, vi: number, ownerId: string): { sku: string | null; error?: string } => {
    const typed = (v.sku || "").trim();
    if (typed) {
      const owner = skuOwner.get(typed);
      if (owner && owner !== ownerId) {
        return { sku: null, error: `SKU "${typed}" (${v.variant_name}) is already used by another variant. Change it or leave it blank to auto-generate.` };
      }
      skuOwner.set(typed, ownerId);
      return { sku: typed };
    }
    if (!baseSku) return { sku: null };
    const base = buildVariantSku(baseSku, v.variant_name, vi);
    let sku = base;
    for (let n = 2; skuOwner.has(sku) && skuOwner.get(sku) !== ownerId; n++) sku = `${base}-${n}`;
    skuOwner.set(sku, ownerId);
    return { sku };
  };

  // Upsert each variant
  for (const [vi, v] of variants.entries()) {
    const key = keyOf(v.attributes);
    // Match by id first so a variant whose options changed (e.g. a Size was
    // added) keeps its row and stock instead of being replaced.
    const match = ((v.id && existingById.get(v.id)) || existingByKey.get(key)) as any;
    const picked = pickSku(v, vi, match?.id ?? `new:${vi}`);
    if (picked.error) return { error: picked.error };
    const sku = picked.sku;
    let variantId: string;
    if (match) {
      const { error } = await supabase
        .from("product_variants")
        .update({
          variant_name: v.variant_name,
          attributes: v.attributes,
          sku,
          price_override: v.price_override,
          compare_at_price: v.compare_at_price || null,
          cost_price: v.cost_price ?? null,
          image_url: v.image_url ?? null,
          description: v.description ?? null,
          is_active: true,
        } as any)
        .eq("id", match.id);
      if (error) return { error: error.message };
      variantId = match.id;
    } else {
      const { data, error } = await supabase
        .from("product_variants")
        .insert({
          product_id: productId,
          variant_name: v.variant_name,
          attributes: v.attributes,
          sku,
          price_override: v.price_override,
          compare_at_price: v.compare_at_price || null,
          cost_price: v.cost_price ?? null,
          image_url: v.image_url ?? null,
          description: v.description ?? null,
          is_active: true,
        } as any)
        .select("id")
        .single();
      if (error || !data) return { error: error?.message ?? "insert failed" };
      variantId = data.id;
    }

    // Upsert stock rows
    const stockRows = Object.entries(v.stock).map(([location_id, quantity]) => ({
      variant_id: variantId,
      location_id,
      quantity: quantity || 0,
    }));
    if (stockRows.length > 0) {
      const { error } = await supabase
        .from("variant_stock")
        .upsert(stockRows, { onConflict: "variant_id,location_id" });
      if (error) return { error: error.message };
    }
  }

  return { error: null };
}

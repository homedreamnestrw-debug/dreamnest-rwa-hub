import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { adminProducts, adminVariants } from "@/lib/adminProducts";
import { useAuth } from "@/contexts/AuthContext";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import { toast } from "@/hooks/use-toast";
import { downloadCSV, serializeCSV, slugify } from "@/lib/csv";
import { nextSku, buildVariantSku, parseVariantAttributes } from "@/lib/sku";
import { ImportExportBar } from "@/components/admin/stock/ImportExportBar";
import type { ImportResult } from "@/components/admin/stock/ImportDialog";
import { StockHistory } from "@/components/admin/stock/StockHistory";
import { Counts } from "@/components/admin/stock/Counts";
import { Shipments } from "@/components/admin/stock/shipments/Shipments";
import { ToOrder } from "@/components/admin/stock/ToOrder";
import { StockList } from "@/components/admin/stock/StockList";
import { fetchAll } from "@/lib/fetchAll";
import { movementDelta } from "@/lib/inventoryLedger";
import { loadStaffNames } from "@/lib/staffNames";
import { blankCells, importedStock, stockByPlace } from "@/lib/stockFiles";
import { changeStock, loadOptions, loadOptionStock, loadProductStock, moveLabel, moveNote, STOCK_QUERY, type StockMove } from "@/lib/stock";

import Products from "./Products";
import Categories from "./Categories";
import Locations from "./Locations";
import { useSearchParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";

const TABS = ["inventory", "order", "deliveries", "counts", "history", "products", "categories", "locations"] as const;
type TabKey = (typeof TABS)[number];
/** Tabs that need more than selling. */
const MANAGER_TABS: TabKey[] = ["order", "deliveries", "locations"];

export default function Stock() {
  const { canManageStock } = useAuth();
  const [params, setParams] = useSearchParams();
  // The address decides the tab, so a link to another tab also works while this page is open.
  const asked = params.get("tab") as TabKey;
  const tab: TabKey = TABS.includes(asked) && (canManageStock || !MANAGER_TABS.includes(asked)) ? asked : "inventory";
  const setTab = (next: TabKey) => setParams((p) => { p.set("tab", next); p.delete("shipment"); p.delete("list"); return p; }, { replace: true });
  const [reloadKey, setReloadKey] = useState(0);
  const cache = useQueryClient();

  const bump = () => {
    setReloadKey((k) => k + 1);
    cache.invalidateQueries({ queryKey: STOCK_QUERY });
  };

  // ============ Per-tab import/export configs ============

  // PRODUCTS (with variants + Excel template w/ category dropdown)
  // slug, sku, variant_sku and variant_attributes are generated automatically on import
  // (legacy files that still contain them are respected).
  const PRODUCT_HEADERS = [
    "name","price","cost_price","stock_quantity","low_stock_threshold",
    "category_name","is_active","featured","tax_enabled","description",
    "variant_name","variant_price","variant_cost_price","variant_stock","location_name",
    "country_of_origin","supplier_invoice",
  ];
  const productsBar = (
    <ImportExportBar
      canImport={canManageStock}
      label="Products"
      exportFilename="products.csv"
      templateFilename="products-template.xlsx"
      templateHeaders={PRODUCT_HEADERS}
      exportRows={async () => {
        const [{ data: prods }, { data: cats }, { data: vars }] = await Promise.all([
          fetchAll<any>((a, b) => adminProducts("*").order("name").order("id").range(a, b)).then((data) => ({ data })),
          supabase.from("categories").select("id,name"),
          fetchAll<any>((a, b) => adminVariants("id,product_id,variant_name,price_override,cost_price,stock_quantity,is_active", (q) => q.eq("is_active", true).order("id").range(a, b))).then((data) => ({ data })),
        ]);
        const catMap = new Map((cats || []).map((c) => [c.id, c.name]));
        const varsByProduct = new Map<string, any[]>();
        (vars || []).forEach((v: any) => {
          const list = varsByProduct.get(v.product_id) || [];
          list.push(v); varsByProduct.set(v.product_id, list);
        });
        const out: any[] = [];
        (prods || []).forEach((p) => {
          out.push({
            name: p.name,
            price: p.price, cost_price: p.cost_price,
            stock_quantity: p.stock_quantity, low_stock_threshold: p.low_stock_threshold,
            category_name: p.category_id ? catMap.get(p.category_id) || "" : "",
            is_active: p.is_active, featured: p.featured, tax_enabled: p.tax_enabled,
            description: p.description || "",
            variant_name: "", variant_price: "", variant_cost_price: "", variant_stock: "", location_name: "",
          });
          (varsByProduct.get(p.id) || []).forEach((v) => {
            out.push({
              name: "", price: "", cost_price: "",
              stock_quantity: "", low_stock_threshold: "",
              category_name: "", is_active: "", featured: "", tax_enabled: "", description: "",
              variant_name: v.variant_name,
              variant_price: v.price_override ?? "",
              variant_cost_price: v.cost_price ?? "",
              variant_stock: v.stock_quantity ?? 0,
              location_name: "",
            });
          });
        });
        return out;
      }}
      templateSample={await_sample_products()}
      xlsxTemplate={async () => {
        const ExcelJS = (await import("exceljs")).default;
        const [{ data: cats }, { data: locs }] = await Promise.all([
          supabase.from("categories").select("name").order("name"),
          supabase.from("stock_locations").select("name").eq("is_active", true).order("name"),
        ]);
        const firstLoc = locs?.[0]?.name || "";
        const wb = new ExcelJS.Workbook();
        const ws = wb.addWorksheet("Products");
        ws.addRow(PRODUCT_HEADERS);
        ws.getRow(1).font = { bold: true };
        // Sample product row + variant rows (blank name = belongs to product above)
        ws.addRow(["Sample Pillow",15000,9000,20,5,(cats?.[0]?.name || "Bedding"),"true","false","true","Soft cotton pillow","","","","",firstLoc]);
        ws.addRow(["","","","","","","","","","","Queen / Beige",18000,10000,10,firstLoc]);
        ws.addRow(["","","","","","","","","","","King / Beige","","",5,firstLoc]);

        // Hidden sheet holding category list for the dropdown
        const listWs = wb.addWorksheet("_lists");
        listWs.state = "hidden";
        const catNames = (cats || []).map((c) => c.name);
        catNames.forEach((n, i) => { listWs.getCell(i + 1, 1).value = n; });
        const catRange = catNames.length > 0 ? `=_lists!$A$1:$A$${catNames.length}` : undefined;
        const locNames = (locs || []).map((l) => l.name);
        locNames.forEach((n, i) => { listWs.getCell(i + 1, 2).value = n; });
        const locRange = locNames.length > 0 ? `=_lists!$B$1:$B$${locNames.length}` : undefined;
        const locCol = PRODUCT_HEADERS.indexOf("location_name") + 1;

        // Apply data validation to category_name column for first 1000 rows
        const catCol = PRODUCT_HEADERS.indexOf("category_name") + 1;
        const boolCols = ["is_active","featured","tax_enabled"].map((h) => PRODUCT_HEADERS.indexOf(h) + 1);
        for (let r = 2; r <= 1001; r++) {
          if (catRange) {
            ws.getCell(r, catCol).dataValidation = {
              type: "list", allowBlank: true, formulae: [catRange],
              showErrorMessage: true, errorStyle: "warning",
              errorTitle: "Unknown category", error: "Pick a category from the dropdown or it will be created on import.",
            } as any;
          }
          if (locRange) {
            ws.getCell(r, locCol).dataValidation = {
              type: "list", allowBlank: true, formulae: [locRange],
              showErrorMessage: true, errorStyle: "stop",
              errorTitle: "Unknown location", error: "Pick a stock location from the dropdown.",
            } as any;
          }
          boolCols.forEach((c) => {
            ws.getCell(r, c).dataValidation = {
              type: "list", allowBlank: true, formulae: ['"true,false"'],
            } as any;
          });
        }
        ws.columns.forEach((col) => { col.width = 18; });

        const buf = await wb.xlsx.writeBuffer();
        const blob = new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
        return { blob, filename: "products-template.xlsx" };
      }}
      importNotes={`One row per product. For variants, add rows right below the product with the name left blank (or repeated) and variant_name filled, e.g. "Queen / Beige". Slug, SKU and variant SKUs are generated automatically. Blank variant price/cost uses the product's price/cost. Category is matched by name (created if missing). Pick location_name from the dropdown — stock is set at that location (blank = product row's location). With one branch it can stay blank. Empty cells keep what an existing product already has, stock included.`}
      batchFields={[
        { key: "supplier_invoice", label: "Supplier invoice #", placeholder: "e.g. INV-2026-014" },
        { key: "country_of_origin", label: "Country of origin", placeholder: "e.g. Turkey" },
        { key: "notes", label: "Batch notes / delivery ref", placeholder: "Optional" },
      ]}
      onImport={async (rows, batch = {}): Promise<ImportResult> => {
        const errors: string[] = [];
        let ok = 0, failed = 0;
        const { data: { user: me } } = await supabase.auth.getUser();
        const importReason = ["Product import", batch.supplier_invoice && `Inv ${batch.supplier_invoice}`, batch.notes].filter(Boolean).join(" · ");
        const [{ data: cats }, { data: allLocs }, { data: existingProds }] = await Promise.all([
          supabase.from("categories").select("id,name"),
          supabase.from("stock_locations").select("id,name,created_at").eq("is_active", true).order("created_at"),
          fetchAll<any>((a, b) => supabase.from("products").select("name,slug,sku,variant_attributes,stock_quantity").order("id").range(a, b)).then((data) => ({ data })),
        ]);
        const locByName = new Map((allLocs || []).map((l: any) => [String(l.name).toLowerCase(), l.id as string]));
        const resolveLoc = (...names: (string | undefined)[]) => {
          for (const n of names) {
            const k = String(n || "").trim().toLowerCase();
            if (!k) continue;
            const id = locByName.get(k);
            if (!id) throw new Error(`unknown location "${n}"`);
            return id;
          }
          return undefined;
        };
        const branchIds = (allLocs || []).map((l: any) => l.id as string);
        const catByName = new Map((cats || []).map((c) => [c.name.toLowerCase(), c.id]));
        const prodBySlug = new Map((existingProds || []).map((p: any) => [p.slug, p]));
        const slugByName = new Map((existingProds || []).map((p: any) => [String(p.name).trim().toLowerCase(), p.slug as string]));
        const takenSkus = new Set((existingProds || []).map((p: any) => (p.sku || "").toUpperCase()).filter(Boolean));

        // Group rows: a named row starts a product; blank-name rows attach to the previous product.
        const groups = new Map<string, Record<string, string>[]>();
        let currentKey = "";
        for (const r of rows) {
          const explicit = (r.slug || (r.name ? slugify(r.name) : "")).toLowerCase();
          const key = explicit || currentKey;
          if (!key) { failed++; errors.push("(row missing product name)"); continue; }
          currentKey = key;
          const arr = groups.get(key) || []; arr.push(r); groups.set(key, arr);
        }

        for (const [slugKey, group] of groups) {
          try {
            const header = group.find((r) => r.name) || group[0];
            const variantRows = group.filter((r) => r.variant_name);
            if (!header.name) throw new Error("product name is required");

            let category_id: string | null = null;
            if (header.category_name) {
              const k = header.category_name.toLowerCase();
              category_id = catByName.get(k) || null;
              if (!category_id) {
                const { data: newCat, error: cErr } = await supabase
                  .from("categories").insert({ name: header.category_name, slug: slugify(header.category_name) }).select("id").single();
                if (cErr) throw cErr;
                category_id = newCat!.id;
                catByName.set(k, category_id);
              }
            }
            // A renamed product keeps its old web address, so look for the name as well before making a new product.
            const slug = header.slug || (prodBySlug.has(slugKey) ? slugKey : slugByName.get(header.name.trim().toLowerCase()) ?? slugKey);
            const existingProd: any = prodBySlug.get(slug);
            let sku = (header.sku || "").trim();
            if (!sku) sku = existingProd?.sku || nextSku(header.category_name, takenSkus);
            else takenSkus.add(sku.toUpperCase());

            // Build option schema from variant names
            const parsedAttrs = variantRows.map((vr) => {
              if (vr.variant_attributes) {
                try { return JSON.parse(vr.variant_attributes); } catch { /* fall through */ }
              }
              return parseVariantAttributes(vr.variant_name, Object.keys(existingProd?.variant_attributes || {}));
            });
            const schema: Record<string, string[]> = {};
            parsedAttrs.forEach((a) => Object.entries(a).forEach(([k, v]) => {
              schema[k] = schema[k] || [];
              if (!schema[k].includes(String(v))) schema[k].push(String(v));
            }));

            const payload: any = {
              name: header.name, slug, sku,
              price: Number(header.price || 0), cost_price: Number(header.cost_price || 0),
              low_stock_threshold: Number(header.low_stock_threshold || 5),
              category_id,
              is_active: parseBool(header.is_active, true),
              featured: parseBool(header.featured, false),
              tax_enabled: parseBool(header.tax_enabled, true),
              description: header.description || null,
              country_of_origin: (header.country_of_origin || batch.country_of_origin || "").trim() || null,
              supplier_invoice: (header.supplier_invoice || batch.supplier_invoice || "").trim() || null,
            };
            if (variantRows.length > 0) payload.variant_attributes = schema;
            // Not an upsert: that has to read back the cost price, which the table no longer allows.
            const { data: known, error: findErr } = await supabase.from("products").select("id").eq("slug", slug).maybeSingle();
            if (findErr) throw findErr;
            // An empty cell keeps what the product already has.
            if (known) blankCells(header, batch).forEach((column) => { delete payload[column]; });
            const { data: prod, error } = known
              ? await supabase.from("products").update(payload).eq("id", known.id).select("id").single()
              : await supabase.from("products").insert(payload).select("id").single();
            if (error) throw error;
            ok++;
            await (supabase.from("product_audit_log" as any) as any).insert({
              product_id: prod!.id, product_name: header.name, action: "imported", performed_by: me?.id,
              changes: { supplier_invoice: payload.supplier_invoice, country_of_origin: payload.country_of_origin, notes: batch.notes || null, variants: variantRows.length },
            });

            // Non-variant product: place stock at the chosen location
            if (variantRows.length === 0 && String(header.stock_quantity ?? "").trim() !== "") {
              const place = importedStock(header.stock_quantity, resolveLoc(header.location_name), branchIds, known ? existingProd?.stock_quantity ?? 0 : null);
              if (place) {
                const { error: stockErr } = await changeStock({ productId: prod!.id, ...place, cause: "import", note: importReason });
                if (stockErr) throw new Error(stockErr);
              }
            }

            for (const [vi, vr] of variantRows.entries()) {
              try {
                const attributes = parsedAttrs[vi];
                const { data: existing, error: selErr } = await supabase
                  .from("product_variants").select("id,sku,stock_quantity,is_active")
                  .eq("product_id", prod!.id).eq("variant_name", vr.variant_name).maybeSingle();
                if (selErr) throw selErr;
                const filled = (cell: string | undefined) => String(cell ?? "").trim() !== "";
                const vPayload: any = {
                  product_id: prod!.id,
                  variant_name: vr.variant_name,
                  sku: vr.variant_sku || existing?.sku || buildVariantSku(sku, vr.variant_name, vi),
                  ...((filled(vr.variant_price) || !existing) && { price_override: filled(vr.variant_price) ? Number(vr.variant_price) : null }),
                  ...((filled(vr.variant_cost_price) || !existing) && { cost_price: filled(vr.variant_cost_price) ? Number(vr.variant_cost_price) : null }),
                  attributes,
                  is_active: true,
                };
                let variantId = existing?.id as string | undefined;
                const { data: savedVariant, error: vErr } = existing
                  ? await supabase.from("product_variants").update(vPayload).eq("id", existing.id).select("id").single()
                  : await supabase.from("product_variants").insert(vPayload).select("id").single();
                if (vErr) throw vErr;
                variantId = variantId || savedVariant?.id;

                if (String(vr.variant_stock ?? "").trim() !== "") {
                  const place = importedStock(vr.variant_stock, resolveLoc(vr.location_name, header.location_name), branchIds,
                    existing?.is_active ? existing.stock_quantity ?? 0 : null);
                  if (place) {
                    const { error: stockErr } = await changeStock({ productId: prod!.id, variantId, ...place, cause: "import", note: importReason });
                    if (stockErr) throw new Error(stockErr);
                  }
                }
                ok++;
              } catch (ve: any) {
                failed++;
                const msg = ve?.message || ve?.details || JSON.stringify(ve);
                errors.push(`variant "${vr.variant_name}": ${msg}`);
                console.error("[import variant failed]", vr, ve);
              }
            }

            // Aggregate variant_attributes onto the product so storefront/admin recognise variants
            try {
              const { data: allVariants } = await supabase
                .from("product_variants")
                .select("attributes")
                .eq("product_id", prod!.id)
                .eq("is_active", true);
              const schema: Record<string, string[]> = {};
              for (const v of allVariants || []) {
                const attrs = (v.attributes ?? {}) as Record<string, any>;
                for (const [k, val] of Object.entries(attrs)) {
                  if (val == null || val === "") continue;
                  const sval = String(val);
                  if (!schema[k]) schema[k] = [];
                  if (!schema[k].includes(sval)) schema[k].push(sval);
                }
              }
              if (Object.keys(schema).length > 0) {
                await supabase.from("products").update({ variant_attributes: schema as any }).eq("id", prod!.id);
              }
            } catch (aggErr) {
              console.warn("[import] failed to aggregate variant_attributes", aggErr);
            }
          } catch (e: any) {
            failed++;
            const msg = e?.message || e?.details || JSON.stringify(e);
            errors.push(`${slugKey}: ${msg}`);
            console.error("[import product failed]", slugKey, e);
          }
        }
        return { ok, failed, errors };
      }}
      onImported={bump}
    />
  );

  // CATEGORIES
  const categoriesBar = (
    <ImportExportBar
      canImport={canManageStock}
      label="Categories"
      exportFilename="categories.csv"
      templateFilename="categories-template.csv"
      templateHeaders={["name","slug","description","image_url"]}
      templateSample={{ name: "Bedding", slug: "bedding", description: "Premium bedding sets", image_url: "" }}
      exportRows={async () => {
        const { data } = await supabase.from("categories").select("name,slug,description,image_url").order("name");
        return (data || []).map((c) => ({ ...c, description: c.description || "", image_url: c.image_url || "" }));
      }}
      importNotes="Match by slug. Slug auto-generated from name if blank."
      onImport={async (rows): Promise<ImportResult> => {
        const errors: string[] = []; let ok = 0, failed = 0;
        for (const r of rows) {
          try {
            if (!r.name) throw new Error("name required");
            const slug = r.slug || slugify(r.name);
            const { error } = await supabase.from("categories").upsert(
              { name: r.name, slug, description: r.description || null, image_url: r.image_url || null },
              { onConflict: "slug" }
            );
            if (error) throw error;
            ok++;
          } catch (e: any) { failed++; errors.push(`${r.name}: ${e.message}`); }
        }
        return { ok, failed, errors };
      }}
      onImported={bump}
    />
  );

  // LOCATIONS
  const locationsBar = (
    <ImportExportBar
      label="Locations"
      exportFilename="locations.csv"
      templateFilename="locations-template.csv"
      templateHeaders={["name","address","is_active"]}
      templateSample={{ name: "Main Warehouse", address: "Kigali, Rwanda", is_active: "true" }}
      exportRows={async () => {
        const { data } = await supabase.from("stock_locations").select("name,address,is_active").order("name");
        return (data || []).map((l) => ({ ...l, address: l.address || "" }));
      }}
      importNotes="Match by name. Existing locations with the same name will be updated."
      onImport={async (rows): Promise<ImportResult> => {
        const errors: string[] = []; let ok = 0, failed = 0;
        const { data: existing } = await supabase.from("stock_locations").select("id,name");
        const byName = new Map((existing || []).map((l) => [l.name.toLowerCase(), l.id]));
        for (const r of rows) {
          try {
            if (!r.name) throw new Error("name required");
            const id = byName.get(r.name.toLowerCase());
            const payload = { name: r.name, address: r.address || null, is_active: parseBool(r.is_active, true) };
            const { error } = id
              ? await supabase.from("stock_locations").update(payload).eq("id", id)
              : await supabase.from("stock_locations").insert(payload);
            if (error) throw error;
            ok++;
          } catch (e: any) { failed++; errors.push(`${r.name}: ${e.message}`); }
        }
        return { ok, failed, errors };
      }}
      onImported={bump}
    />
  );

  // ============ Reports ============
  // Every row names the size or colour, and the branch it is in.
  const stockLines = async () => {
    const [prods, vars, pStock, vStock, { data: locs, error }] = await Promise.all([
      fetchAll<any>((a, b) => adminProducts("id,name,sku,price,cost_price,category_id,low_stock_threshold,is_active").order("id").range(a, b)),
      fetchAll<any>((a, b) => adminVariants("id,product_id,variant_name,sku,price_override,cost_price,is_active", (q) => q.eq("is_active", true).order("id").range(a, b))),
      loadProductStock(), loadOptionStock(),
      supabase.from("stock_locations").select("id,name,is_active"),
    ]);
    if (error) throw error;
    return stockByPlace({ products: prods, options: vars, productStock: pStock, optionStock: vStock, branches: locs ?? [] });
  };

  const stockRows = async () => (await stockLines()).map((l) => ({
    product_name: l.product.name, product_sku: l.product.sku || "", variant_name: l.option?.variant_name || "", variant_sku: l.option?.sku || "",
    location_name: l.branch, quantity: l.quantity, low_stock_threshold: l.product.low_stock_threshold,
  }));

  const report = (make: () => Promise<{ file: string; rows: Record<string, unknown>[] }>) => async () => {
    try {
      const { file, rows } = await make();
      downloadCSV(`${file}-${todayStr()}.csv`, serializeCSV(rows));
      toast({ title: "Report exported", description: `${rows.length} rows.` });
    } catch (e: any) {
      toast({ title: "Report failed", description: e?.message, variant: "destructive" });
    }
  };

  const reportInventory = async () => ({
    file: "stock-and-value",
    rows: (await stockLines()).map((l) => ({
      product: l.product.name, option: l.option?.variant_name || "", sku: l.option?.sku || l.product.sku || "", location: l.branch,
      quantity: l.quantity, low_stock_threshold: l.product.low_stock_threshold, unit_price: l.price,
      // Someone who only sells does not see costs.
      ...(canManageStock && { unit_cost: l.cost, stock_value_at_cost: l.cost * l.quantity }),
    })),
  });

  const reportLowStock = async () => {
    const totals = new Map<string, { product: string; option: string; sku: string; in_stock: number; alert_at: number }>();
    (await stockLines()).filter((l) => l.product.is_active).forEach((l) => {
      const key = l.option?.id ?? l.product.id;
      const row = totals.get(key) ?? { product: l.product.name, option: l.option?.variant_name || "", sku: l.option?.sku || l.product.sku || "", in_stock: 0, alert_at: l.product.low_stock_threshold };
      row.in_stock += l.quantity;
      totals.set(key, row);
    });
    return { file: "low-stock", rows: [...totals.values()].filter((r) => r.in_stock <= r.alert_at).sort((a, b) => a.in_stock - b.in_stock) };
  };

  const reportMovements = async (days: number) => {
    const since = new Date(Date.now() - days * 86400000).toISOString();
    const [moves, names] = await Promise.all([
      fetchAll<StockMove & { products: any; product_variants: any; stock_locations: any }>((a, b) => supabase.from("stock_movements")
        .select("*, products(name, sku), product_variants(variant_name, sku), stock_locations(name)")
        .gte("created_at", since).order("created_at", { ascending: false }).order("id").range(a, b)),
      loadStaffNames(),
    ]);
    return {
      file: `stock-history-${days}d`,
      rows: moves.map((m) => ({
        date: new Date(m.created_at).toLocaleString("sv-SE", { timeZone: "Africa/Kigali" }), product: m.products?.name || "", option: m.product_variants?.variant_name || "",
        sku: m.product_variants?.sku || m.products?.sku || "", what: moveLabel(m), change: movementDelta(m), before: m.previous_stock, after: m.new_stock,
        location: m.stock_locations?.name || "", by: m.performed_by ? names[m.performed_by] || "Staff" : "", note: moveNote(m) || "",
      })),
    };
  };

  const reportCategorySummary = async () => {
    const [lines, { data: cats }] = await Promise.all([stockLines(), supabase.from("categories").select("id,name")]);
    const names = new Map((cats || []).map((c) => [c.id, c.name]));
    const out = new Map<string, { name: string; products: Set<string>; units: number; retail: number; cost: number }>();
    lines.forEach((l) => {
      const name = names.get(l.product.category_id) || "(uncategorized)";
      const e = out.get(name) ?? { name, products: new Set<string>(), units: 0, retail: 0, cost: 0 };
      e.products.add(l.product.id); e.units += l.quantity; e.retail += l.quantity * l.price; e.cost += l.quantity * l.cost;
      out.set(name, e);
    });
    return {
      file: "stock-by-category",
      rows: [...out.values()].sort((a, b) => a.name.localeCompare(b.name)).map((e) => ({
        name: e.name, product_count: e.products.size, units: e.units, retail_value: e.retail, ...(canManageStock && { cost_value: e.cost }),
      })),
    };
  };

  // INVENTORY (variant-aware)
  const inventoryBar = (
    <ImportExportBar
      canImport={canManageStock}
      label="Stock"
      exportFilename="inventory.csv"
      templateFilename="inventory-template.csv"
      templateHeaders={["product_sku","variant_sku","location_name","quantity"]}
      templateSample={{ product_sku: "SKU-001", variant_sku: "", location_name: "Main Warehouse", quantity: "10" }}
      exportRows={stockRows}
      importNotes="Sets stock at a location. If variant_sku is provided, updates that variant; otherwise updates the product. Logs a movement."
      onImport={async (rows): Promise<ImportResult> => {
        const errors: string[] = []; let ok = 0, failed = 0;
        const [prods, vars, { data: locs }] = await Promise.all([
          fetchAll<{ id: string; sku: string | null }>((a, b) => supabase.from("products").select("id,sku").order("id").range(a, b)),
          loadOptions(),
          supabase.from("stock_locations").select("id,name"),
        ]);
        const pBySku = new Map(prods.filter((p) => p.sku).map((p) => [p.sku!.toLowerCase(), p.id]));
        const vBySku = new Map(vars.filter((v) => v.sku).map((v) => [v.sku!.toLowerCase(), v]));
        const lByName = new Map((locs || []).map((l) => [l.name.toLowerCase(), l.id]));

        for (const r of rows) {
          try {
            const lid = lByName.get((r.location_name || "").toLowerCase());
            if (!lid) throw new Error(`unknown location "${r.location_name}"`);
            const qty = Number(r.quantity);
            if (!String(r.quantity ?? "").trim() || !Number.isInteger(qty) || qty < 0) throw new Error("quantity must be ≥ 0");

            if (r.variant_sku) {
              const v = vBySku.get(String(r.variant_sku).toLowerCase());
              if (!v) throw new Error(`unknown variant SKU "${r.variant_sku}"`);
              const { error } = await changeStock({ productId: v.product_id, variantId: v.id, locationId: lid, counted: qty, cause: "import" });
              if (error) throw new Error(error);
            } else {
              const pid = pBySku.get(String(r.product_sku || "").toLowerCase());
              if (!pid) throw new Error(`unknown product SKU "${r.product_sku}"`);
              const { error } = await changeStock({ productId: pid, locationId: lid, counted: qty, cause: "import" });
              if (error) throw new Error(error);
            }
            ok++;
          } catch (e: any) { failed++; errors.push(`${r.variant_sku || r.product_sku}/${r.location_name}: ${e.message}`); }
        }
        return { ok, failed, errors };
      }}
      onImported={bump}
    >
      <DropdownMenuSeparator />
      <DropdownMenuLabel>Reports</DropdownMenuLabel>
      <DropdownMenuItem onClick={report(reportInventory)}>Stock and value</DropdownMenuItem>
      <DropdownMenuItem onClick={report(reportLowStock)}>Low and sold out</DropdownMenuItem>
      <DropdownMenuItem onClick={report(reportCategorySummary)}>By category</DropdownMenuItem>
      <DropdownMenuItem onClick={report(() => reportMovements(30))}>History, last 30 days</DropdownMenuItem>
      <DropdownMenuItem onClick={report(() => reportMovements(90))}>History, last 90 days</DropdownMenuItem>
    </ImportExportBar>
  );

  return (
    <div className="space-y-6">
      <h1 className="font-serif text-2xl font-semibold">Stock Hub</h1>

      <Tabs value={tab} onValueChange={(v) => setTab(v as TabKey)}>
        <TabsList className="h-auto max-w-full flex-wrap justify-start">
          <TabsTrigger value="inventory">Stock</TabsTrigger>
          {canManageStock && <TabsTrigger value="order">To order</TabsTrigger>}
          {canManageStock && <TabsTrigger value="deliveries">Shipments</TabsTrigger>}
          <TabsTrigger value="counts">Counts</TabsTrigger>
          <TabsTrigger value="history">History</TabsTrigger>
          <TabsTrigger value="products">Products</TabsTrigger>
          <TabsTrigger value="categories">Categories</TabsTrigger>
          {canManageStock && <TabsTrigger value="locations">Locations</TabsTrigger>}
        </TabsList>

        <TabsContent value="inventory" className="space-y-4">
          <StockList menu={inventoryBar} />
        </TabsContent>

        {canManageStock && <TabsContent value="order"><ToOrder /></TabsContent>}
        {canManageStock && <TabsContent value="deliveries"><Shipments /></TabsContent>}

        <TabsContent value="counts"><Counts /></TabsContent>

        <TabsContent value="history" className="space-y-4">
          <StockHistory />
        </TabsContent>

        <TabsContent value="products" className="space-y-4">
          <div className="flex justify-end">{productsBar}</div>
          <div key={`prod-${reloadKey}`}><Products /></div>
        </TabsContent>

        <TabsContent value="categories" className="space-y-4">
          <div className="flex justify-end">{categoriesBar}</div>
          <div key={`cat-${reloadKey}`}><Categories /></div>
        </TabsContent>

        {canManageStock && (
          <TabsContent value="locations" className="space-y-4">
            <div className="flex justify-end">{locationsBar}</div>
            <div key={`loc-${reloadKey}`}><Locations /></div>
          </TabsContent>
        )}
      </Tabs>
    </div>
  );
}

function parseBool(v: string | undefined, def: boolean): boolean {
  if (v === undefined || v === "") return def;
  return ["true", "1", "yes", "y", "t"].includes(String(v).toLowerCase());
}

function todayStr() {
  return new Date().toISOString().slice(0, 10);
}

function await_sample_products(): Record<string, string> {
  return {
    name: "Sample Pillow",
    price: "15000", cost_price: "9000",
    stock_quantity: "20", low_stock_threshold: "5",
    category_name: "Bedding",
    is_active: "true", featured: "false", tax_enabled: "true",
    description: "Soft cotton pillow",
  };
}

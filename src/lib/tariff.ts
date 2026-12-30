import type { CostItem, CostingSettings, TaxGroup } from "@/lib/landedCost";

/**
 * Import duty of what a home textile shop sells, from the EAC Common External Tariff 2022, version of July 2023.
 * Rwanda can have its own rate for a year, so the page says to check it on rwandatrade.rw.
 * A code of four numbers is a whole heading in which these goods all have the same duty.
 */
export interface Goods { id: string; hs: string; label: string; duty: number }
export const TARIFF: { title: string; goods: Goods[] }[] = [
  { title: "Beds", goods: [
    { id: "duvets", hs: "9404.40", label: "Duvets, quilts and filled bedspreads", duty: 25 },
    { id: "pillows", hs: "9404.90", label: "Pillows and filled cushions", duty: 35 },
    { id: "mattresses", hs: "9404.2", label: "Mattresses", duty: 35 },
    { id: "linen-cotton-printed", hs: "6302.21", label: "Bed linen, cotton, printed", duty: 50 },
    { id: "linen-cotton", hs: "6302.31", label: "Bed linen, cotton, not printed", duty: 50 },
    { id: "linen-synthetic-printed", hs: "6302.22", label: "Bed linen, polyester or microfibre, printed", duty: 25 },
    { id: "linen-synthetic", hs: "6302.32", label: "Bed linen, polyester or microfibre, not printed", duty: 25 },
    { id: "linen-knitted", hs: "6302.10", label: "Bed linen, knitted (jersey)", duty: 25 },
    { id: "linen-other-printed", hs: "6302.29", label: "Bed linen, other material, printed", duty: 25 },
    { id: "linen-other", hs: "6302.39", label: "Bed linen, other material, not printed", duty: 25 },
    { id: "blankets", hs: "6301", label: "Blankets", duty: 25 },
    { id: "bedspreads", hs: "6304.19", label: "Bedspreads without filling, not knitted", duty: 25 },
    { id: "nets", hs: "6304.91.10", label: "Mosquito nets, knitted", duty: 0 },
  ] },
  { title: "Fabric, bath, table and windows", goods: [
    { id: "fabric", hs: "5208-5516", label: "Woven fabric by the metre, not kitenge", duty: 25 },
    { id: "towels", hs: "6302.60", label: "Towels, cotton terry", duty: 25 },
    { id: "table-cotton", hs: "6302.51", label: "Table linen, cotton", duty: 50 },
    { id: "table-synthetic", hs: "6302.53", label: "Table linen, polyester", duty: 25 },
    { id: "curtains", hs: "6303", label: "Curtains and blinds of fabric", duty: 25 },
    { id: "carpets", hs: "5701-5704", label: "Carpets and rugs", duty: 25 },
  ] },
  { title: "Home decor", goods: [
    { id: "ceramic", hs: "6913", label: "Ceramic vases and ornaments", duty: 25 },
    { id: "glass", hs: "7013", label: "Glass for the table and decoration", duty: 25 },
    { id: "flowers", hs: "6702", label: "Artificial flowers and plants", duty: 35 },
    { id: "lamps", hs: "9405.2", label: "Table, bedside and floor lamps", duty: 25 },
    { id: "mirrors", hs: "7009.92", label: "Mirrors with a frame", duty: 25 },
    { id: "baskets", hs: "4602", label: "Baskets", duty: 25 },
    { id: "plastic", hs: "3924", label: "Plastic articles for the home", duty: 25 },
    { id: "candles", hs: "3406", label: "Candles", duty: 35 },
    { id: "scent", hs: "3307.49", label: "Room fragrance and diffusers", duty: 25 },
    { id: "wood", hs: "9403.60", label: "Wooden furniture", duty: 35 },
  ] },
];
export const GOODS = TARIFF.flatMap((t) => t.goods);
export const goodsByCode = (hs: string | undefined) => GOODS.find((g) => g.hs === hs?.trim()) ?? null;

const has = (words: string) => new RegExp(`\\b(${words})\\b`, "i");
const NOT_FILLED = has("covers?|cases?|pillowcases?|protectors?|toppers?|sheets?|sets?|inserts?");
/** What a product is by its name. Only where the name is enough: bed linen also needs its material. */
export function guessGoods(name: string): Goods | null {
  const id = has("mattress(es)?").test(name) && !NOT_FILLED.test(name) ? "mattresses"
    : has("duvets?|quilts?|comforters?").test(name) && !NOT_FILLED.test(name) ? "duvets"
    : has("pillows?|cushions?").test(name) && !NOT_FILLED.test(name) ? "pillows"
    : has("fabrics?").test(name) && !has("kitenge|knitted|jersey|softener").test(name) && !NOT_FILLED.test(name) ? "fabric"
    : has("blankets?").test(name) ? "blankets"
    : has("curtains?").test(name) && !has("rods?|rails?|hooks?|rings?|shower").test(name) ? "curtains"
    : null;
  return GOODS.find((g) => g.id === id) ?? null;
}

/** Puts products in a tax group by what they are. Leaves those that a person has put in a group. Null when there is nothing to sort. */
export function sortByGoods(items: (Pick<CostItem, "key" | "name"> & { group: TaxGroup })[], groups: TaxGroup[], lines: NonNullable<CostingSettings["lines"]>): Pick<CostingSettings, "groups" | "lines"> | null {
  const out = [...groups];
  const chosen = { ...lines };
  const where = new Map(items.map((i) => [i.key, i.group.id]));
  let moved = false;
  items.forEach((i) => {
    const goods = guessGoods(i.name);
    if (!goods || lines[i.key]?.group || i.group.hs === goods.hs) return;
    let group = out.find((g) => g.hs === goods.hs);
    if (!group) {
      group = { id: crypto.randomUUID(), name: goods.label, hs: goods.hs, duty: goods.duty, margin: i.group.margin };
      out.push(group);
    }
    chosen[i.key] = { ...chosen[i.key], group: group.id };
    where.set(i.key, group.id);
    moved = true;
  });
  // A group that lost all its products goes away, one that was empty before stays.
  const before = new Set(items.map((i) => i.group.id)), now = new Set(where.values());
  return moved ? { groups: out.filter((g) => now.has(g.id) || !before.has(g.id)), lines: chosen } : null;
}

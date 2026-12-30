import { describe, expect, it } from "vitest";
import type { SupplierOrder } from "@/lib/purchasing";
import type { StockLine } from "@/lib/stock";
import { checkList, COLUMNS, findProduct, ordersOf, invoiceName, isOurList, lineForPhoto, lineProblems, pieceVolume, readTable, tableText, toListLine, type ListLine } from "./supplierList";
import { isChinese } from "./purchasing";
import { csvCells } from "./supplierListFiles";

const stockLine = (id: string, name: string, option: string | null = null, sku: string | null = null) =>
  ({ key: option ? `${id}-${option}` : id, product: { id, name, sku, is_active: true }, option: option ? { id: `${id}-${option}`, product_id: id, variant_name: option, sku: null } : null }) as unknown as StockLine;
const stock = [stockLine("t", "Tencel Sheet Set", "Queen / Beige"), stockLine("t", "Tencel Sheet Set", "King / Beige"), stockLine("b", "Bath Towel", null, "DN-BAT-001")];
const order = (product_id: string, supplier_name: string) => ({ purchase_order_items: [{ product_id, variant_id: null, supplier_name }] }) as unknown as SupplierOrder;
const line = (part: Partial<ListLine> = {}): ListLine =>
  ({ id: Math.random().toString(), supplier: "", code: "", supplierName: "", name: "Cloud Quilt", size: "", color: "", quantity: 2, price: 10, cbm: null, cbmTotal: null, category: "c", match: null, maybe: null, photos: [], ...part });

describe("what the AI read", () => {
  it("keeps only what can be right", () => {
    const list = checkList({ currency: "RMB", items: [
      { row: 3, supplier_name: " 云朵被 ", name: "Cloud Quilt", quantity: "1,200", unit_price: "¥85.5", cbm_piece: 0.03 },
      { name: "Lamp", quantity: 2.5, unit_price: -4 }, { quantity: 4 }, "x", null] });
    expect(list.currency).toBe("CNY");
    expect(list.lines).toHaveLength(2);
    expect(list.lines[0]).toMatchObject({ row: 3, supplierName: "云朵被", quantity: 1200, price: 85.5, cbm: 0.03 });
    expect(list.lines[1]).toMatchObject({ quantity: null, price: null });
    expect(checkList(null)).toEqual({ currency: null, lines: [] });
    expect(checkList({ currency: "EUR", items: "no" })).toEqual({ currency: null, lines: [] });
  });
  it("keeps the volume of a cargo receipt until the pieces are known", () =>
    expect(checkList({ items: [{ name: "Pillow", quantity: null, cartons: 1, cbm_total: 0.95 }] }).lines[0]).toMatchObject({ quantity: null, cbm: null, cbmTotal: 0.95 }));
  it("works out the volume of one piece", () => {
    expect(pieceVolume({ cbm_carton: 0.12, pieces_per_carton: 6 }, 60)).toBe(0.02);
    expect(pieceVolume({ carton_size_cm: [60, 40, 50], pieces_per_carton: 10 }, 60)).toBe(0.012);
    expect(pieceVolume({ cbm_carton: 0.12, cartons: 10 }, 60)).toBe(0.02);
    expect(pieceVolume({ cbm_total: 1.2 }, 60)).toBe(0.02);
    expect(pieceVolume({ cbm_carton: 0.12 }, 60)).toBeNull();
    expect(pieceVolume({ cbm_total: 1.2 }, null)).toBeNull();
  });
});

describe("suppliers", () => {
  it("come from their column, or from the head of a paper", () => {
    const list = readTable([["供应商", "品名", "数量"], ["永发布艺", "面料", "5"], ["", "台灯", "2"]])!;
    expect(list.lines.map((l) => l.supplier)).toEqual(["永发布艺", null]);
    expect(readTable([["Supplier", "Product name", "Name on the supplier's invoice", "Pieces"], ["A", "Lamp", "台灯", "2"]])!.lines[0]).toMatchObject({ supplier: "A", name: "Lamp", supplierName: "台灯" });
    expect(checkList({ supplier: "Shop A", items: [{ name: "Lamp" }, { name: "Rug", supplier: "Shop B" }] }).lines.map((l) => l.supplier)).toEqual(["Shop A", "Shop B"]);
  });
  it("get one order each, and none is fine", () =>
    expect(ordersOf([line({ supplier: "shop  a" }), line({ supplier: "New one" }), line(), line({ supplier: "Shop A " })], [{ name: "Shop A" }])).toEqual([
      { name: "Shop A", isNew: false, lines: 2 }, { name: "New one", isNew: true, lines: 1 }, { name: null, isNew: false, lines: 1 }]));
});

describe("a sheet", () => {
  it("is read by its column names, English or Chinese", () => {
    const list = readTable([["Shanghai Textile"], ["货号", "品名", "规格", "数量", "单价(元)"], ["A1", "云朵被", "200*230", "40", "85"], ["", "", "", "", ""], ["", "合计", "", "40", "3400"]])!;
    expect(list.currency).toBe("CNY");
    expect(list.lines).toEqual([{ row: 3, supplier: null, code: "A1", supplierName: "云朵被", name: null, size: "200*230", color: null, category: null, quantity: 40, price: 85, cbm: null, cbmTotal: null }]);
    expect(readTable([["Hello"], ["a", "b"]])).toBeNull();
  });
  it("knows our own list", () => {
    expect(isOurList([COLUMNS.map((c) => c.title)])).toBe(true);
    expect(isOurList([["品名", "数量"]])).toBe(false);
  });
  it("keeps every named line of our own list, and shares the total volume", () => {
    const row = (part: Record<string, string>) => COLUMNS.map((c) => part[c.key] ?? "");
    const list = readTable([COLUMNS.map((c) => c.title), row({ name: "Duvet", cbmTotal: "0.95" }), row({ name: "Pillow", quantity: "50", cbmTotal: "0.95" })])!;
    expect(list.lines.map((l) => [l.name, l.cbm, l.cbmTotal])).toEqual([["Duvet", null, 0.95], ["Pillow", 0.019, null]]);
    expect(isOurList([COLUMNS.map((c) => c.title).slice(1, -1)])).toBe(true);
  });
  it("keeps the row numbers in the text for the AI", () => expect(tableText([["a", ""], ["", ""], ["b", "2"]])).toBe("1|a\n3|b|2"));
  it("reads CSV", () => expect(csvCells('a;"b;""c"""\r\n1;2')).toEqual([["a", 'b;"c"'], ["1", "2"]]));
});

describe("products the shop has", () => {
  const find = (part: Partial<ListLine>, orders: SupplierOrder[] = []) => findProduct(line({ name: "", ...part }), stock, orders);
  it("are found by the invoice name of an earlier order", () => {
    expect(find({ supplierName: "浴巾" }, [order("b", "浴巾")])).toEqual({ match: "b", maybe: null });
    expect(find({ supplierName: "浴巾", code: "X9" }, [order("b", "X9 浴巾")])).toEqual({ match: "b", maybe: null });
    expect(find({ supplierName: "天丝", size: "King", color: "Beige" }, [order("t", "天丝")]).match).toBe("t-King / Beige");
  });
  it("need the size when there are several", () => expect(find({ supplierName: "天丝" }, [order("t", "天丝")])).toEqual({ match: null, maybe: "t-Queen / Beige" }));
  it("are found by name or code", () => {
    expect(find({ name: "bath towel" }).match).toBe("b");
    expect(find({ code: "dn-bat-001" }).match).toBe("b");
  });
  it("are only a question when the name looks alike", () => {
    expect(find({ name: "Bath Towels Set" })).toEqual({ match: null, maybe: "b" });
    expect(find({ name: "Cloud Quilt" })).toEqual({ match: null, maybe: null });
  });
});

it("fills a line with the category the AI chose", () => {
  const read = { row: 1, supplier: null, code: null, supplierName: "台灯", name: "Table Lamp", size: null, color: null, quantity: 1, price: 2, cbm: null, cbmTotal: null, category: "home decor" };
  expect(toListLine(read, stock, [], [{ id: "h", name: "Home Decor" }])).toMatchObject({ name: "Table Lamp", category: "h", match: null, size: "" });
});
it("keeps the code with the invoice name once", () => {
  expect(invoiceName({ code: "A1", supplierName: "被" })).toBe("A1 被");
  expect(invoiceName({ code: "A1", supplierName: "A1被" })).toBe("A1被");
});

describe("problems", () => {
  const all = (...lines: ListLine[]) => lines.map((l) => lineProblems(l, lines));
  it("none when all is there", () => expect(all(line(), line({ name: "Lamp" }), line({ match: "b", name: "", category: "" }))).toEqual([[], [], []]));
  it("says what is missing", () => expect(all(line({ name: "", category: "", quantity: null, price: null }))[0]).toHaveLength(4));
  it("wants different sizes under one name", () => {
    expect(all(line(), line())[0]).toEqual(["Write the size or colour of each one with this name"]);
    expect(all(line({ size: "King" }), line({ size: "Queen", color: "Red" }))[0]).toHaveLength(1);
    expect(all(line({ size: "King" }), line({ size: "king" }))[0]).toEqual(["This is in the list twice"]);
    expect(all(line({ size: "King" }), line({ size: "Queen" }))).toEqual([[], []]);
  });
});

it("gives a photo to the product in its name", () => {
  const lines = [line({ id: "1", code: "A10", name: "Cloud Quilt" }), line({ id: "2", code: "A1", name: "Lamp", supplierName: "台灯" }), line({ id: "3", name: "Bath Towel", match: "b" })];
  expect(lineForPhoto("A10.jpg", lines)).toBe("1");
  expect(lineForPhoto("a1 (2).png", lines)).toBe("2");
  expect(lineForPhoto("cloud-quilt_2.jpg", lines)).toBe("1");
  expect(lineForPhoto("新款台灯.jpg", lines)).toBe("2");
  expect(lineForPhoto("IMG_2045.jpg", lines)).toBeNull();
  expect(lineForPhoto("bath towel.jpg", lines)).toBeNull();
});

it("knows Chinese names, which are kept out of sight", () => {
  expect(["泡泡小丸子冬被", "A1 被", "Winter Duvet", null].map(isChinese)).toEqual([true, true, false, false]);
});

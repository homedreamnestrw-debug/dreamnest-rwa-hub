import { describe, expect, it } from "vitest";
import { GOODS, goodsByCode, guessGoods, sortByGoods } from "./tariff";

const bed = { id: "bed", name: "Bedding", duty: null, margin: 40 };
describe("tariff", () => {
  it("knows goods by their name, and asks when the name is not enough", () => {
    expect(["Winter Duvet", "Spring and Autumn Quilt", "Hotel Pillow", "Fabric, 250 cm wide", "Linen Curtain"].map((n) => guessGoods(n)?.duty)).toEqual([25, 25, 35, 25, 25]);
    expect(["Duvet Cover", "Pillow case", "Mattress Protector", "Tencel Sheet Set", "Kitenge fabric", "Curtain rod", "Lamp"].map(guessGoods)).toEqual(Array(7).fill(null));
  });
  it("has each code once", () => {
    expect(new Set(GOODS.map((g) => g.hs)).size).toBe(GOODS.length);
    expect(goodsByCode(" 9404.90 ")?.id).toBe("pillows");
    expect(goodsByCode(undefined)).toBeNull();
  });
  it("sorts products into groups, and leaves what a person chose", () => {
    const items = [["d", "Winter Duvet"], ["q", "Quilt"], ["p", "Hotel Pillow"], ["x", "Soft Pillow"]].map(([key, name]) => ({ key, name, group: bed }));
    const out = sortByGoods(items, [bed], { x: { group: "bed" }, d: { cbm: 1 } })!;
    expect(out.groups!.map((g) => [g.hs, g.duty, g.margin])).toEqual([[undefined, null, 40], ["9404.40", 25, 40], ["9404.90", 35, 40]]);
    expect(out.lines!.d).toEqual({ cbm: 1, group: out.lines!.q.group });
    expect(out.lines!.x).toEqual({ group: "bed" });
    // The empty category group goes away when all its products left.
    expect(sortByGoods(items.slice(0, 2), [bed], {})!.groups).toHaveLength(1);
    expect(sortByGoods([{ key: "l", name: "Sheet Set", group: bed }], [bed], {})).toBeNull();
  });
});

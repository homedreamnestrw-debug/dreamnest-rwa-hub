import { describe, expect, it } from "vitest";
import { parseProductDetails, splitLabel, textToList } from "./productDetails";

const GOOGLE = `  Product Title:
Black Crystal Glass Bathroom Accessory Set
Product Description:
Bring a touch of bold, modern glamour to your vanity with this 3-Piece Black Crushed Crystal Bathroom Accessory Set. Designed to catch and reflect light from every angle.
What’s Included:

* Refillable Soap Dispenser: Fitted with a smooth, rust-resistant chrome pump.
* Divided Toothbrush Holder: Features a dual-slot lid.
* Multi-Purpose Vanity Tumbler: Ideal for rinsing.

Key Features:

* Eye-Catching Design: Brilliant black crushed-diamond fill.
* Durable Construction: Made from thick, weighty glass.
* Gift-Ready Appeal: A stylish choice for housewarmings.`;

describe("parseProductDetails", () => {
  it("reads the Google layout", () => {
    const d = parseProductDetails(GOOGLE);
    expect(d.title).toBe("Black Crystal Glass Bathroom Accessory Set");
    expect(d.description).toMatch(/^Bring a touch of bold/);
    expect(d.description).not.toMatch(/Included|Features/);
    expect(d.whats_included).toHaveLength(3);
    expect(d.whats_included[1]).toBe("Divided Toothbrush Holder: Features a dual-slot lid.");
    expect(d.key_features).toHaveLength(3);
    expect(d.key_features[0]).toBe("Eye-Catching Design: Brilliant black crushed-diamond fill.");
  });

  it("handles markdown headings, inline values and an unlabeled title", () => {
    const d = parseProductDetails(`Velvet Throw Pillow
## **Description:** Soft and plush.
**Key Features**
- **Fabric:** Velvet
- Zip closure
  that hides away
In the box:
1. One cover`);
    expect(d.title).toBe("Velvet Throw Pillow");
    expect(d.description).toBe("Soft and plush.");
    expect(d.key_features).toEqual(["Fabric: Velvet", "Zip closure that hides away"]);
    expect(d.whats_included).toEqual(["One cover"]);
  });

  it("puts plain text in the description", () => {
    const d = parseProductDetails("A soft cotton duvet.\n\nMachine washable.");
    expect(d.title).toBe("");
    expect(d.description).toBe("A soft cotton duvet.\n\nMachine washable.");
    expect(d.key_features).toEqual([]);
  });
});

describe("helpers", () => {
  it("splits a bold label", () => {
    expect(splitLabel("Durable Construction: Thick glass")).toEqual({ label: "Durable Construction", text: "Thick glass" });
    expect(splitLabel("Just text")).toEqual({ label: null, text: "Just text" });
  });
  it("turns lines into a list", () => {
    expect(textToList("* one\n\n- two\nthree ")).toEqual(["one", "two", "three"]);
  });
});

import { guessCategory, matchCategoryName } from "./productDetails";

const CATS = [
  { id: "bed", name: "Bedding" },
  { id: "bath", name: "Bath & Body" },
  { id: "decor", name: "Home Decor" },
  { id: "pillows", name: "Pillows" },
  { id: "throws", name: "Throws & Cushions" },
  { id: "storage", name: "Storage & Organization" },
];

describe("guessCategory", () => {
  it("picks bath for the bathroom set", () => {
    expect(guessCategory(parseProductDetails(GOOGLE), CATS)).toBe("bath");
  });
  it("prefers the title over the description", () => {
    const d = { title: "Velvet Throw Cushion", description: "Lovely on bedding or a sofa", key_features: [], whats_included: [] };
    expect(guessCategory(d, CATS)).toBe("throws");
  });
  it("returns null when nothing is clear", () => {
    const d = { title: "Gift card", description: "", key_features: [], whats_included: [] };
    expect(guessCategory(d, CATS)).toBeNull();
  });
  it("matches an AI category name", () => {
    expect(matchCategoryName(" bath &  body ", CATS)).toBe("bath");
    expect(matchCategoryName("Kitchen", CATS)).toBeNull();
  });
});

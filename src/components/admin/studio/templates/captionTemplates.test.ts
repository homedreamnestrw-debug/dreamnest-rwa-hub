import { describe, expect, it } from "vitest";
import {
  CaptionInput,
  CaptionType,
  countHashtags,
  finishAiCaption,
  generateCaption,
  hashtagsFor,
  limitHashtags,
  MAX_CAPTION_LENGTH,
  summarize,
} from "./captionTemplates";

const input: CaptionInput = {
  productName: "Clean Cotton Duvet Cover Set",
  priceText: "RWF 70,000",
  type: "full",
  categoryName: "Bedding",
  description: "Soft 100% cotton that breathes all night. Made for calm, bright bedrooms. " + "More words here. ".repeat(30),
  whatsIncluded: ["Duvet cover: 220 x 240 cm", "Two pillowcases"],
  keyFeatures: ["Breathable: Keeps you cool", "Easy care: Machine washable"],
  address: "Kigali City Tower, KN 81 St, Kigali",
  phone: "+250 788 742 122",
};

describe("full product caption", () => {
  it("has every part the shop asked for", () => {
    const c = generateCaption(input);
    for (const part of [
      "Soft 100% cotton that breathes all night.",
      "What's included:\n• Duvet cover: 220 x 240 cm",
      "Key features:\n✔️ Breathable: Keeps you cool",
      "Kigali City Tower, KN 81 St, Kigali",
      "DM to order, or WhatsApp: +250 788 742 122",
      "full description on our website: www.dreamnestrw.com",
      "Link in bio",
    ]) expect(c).toContain(part);
  });

  it("says where in Kigali City Tower the shop is, only for that building", () => {
    const line = (address: string) => generateCaption({ ...input, address }).split("\n").find((l) => l.startsWith("📍"));
    expect(line("Kigali City Tower, KN 81 St, Kigali, Rwanda")).toBe(
      "📍 Visit us: Kigali City Tower, KN 81 St, Kigali, Rwanda. Ground floor, near The House of Mandi restaurant",
    );
    expect(line("KG 1 Avenue 31, Kigali")).toBe("📍 Visit us: KG 1 Avenue 31, Kigali");
  });

  it("leaves out sections the product does not have", () => {
    const c = generateCaption({ ...input, description: null, whatsIncluded: [], keyFeatures: null });
    expect(c).not.toContain("What's included");
    expect(c).not.toContain("Key features");
    expect(c).not.toMatch(/\n{3,}/);
  });

  it("stays inside Instagram's length with very long product text", () => {
    const long = Array(12).fill("Feature: " + "very long words ".repeat(40));
    const c = generateCaption({ ...input, keyFeatures: long, whatsIncluded: long });
    expect(c.length).toBeLessThanOrEqual(MAX_CAPTION_LENGTH);
  });

  it("puts our own contact lines and hashtags on AI text", () => {
    const c = finishAiCaption("Lovely set\n\n#a #b #c #d #e #f", input);
    expect(c).not.toContain("#a");
    expect(c).toContain("Link in bio");
    expect(countHashtags(c)).toBe(5);
    expect(finishAiCaption("long line\n".repeat(600), input).length).toBeLessThanOrEqual(MAX_CAPTION_LENGTH);
  });
});

describe("short captions", () => {
  const short = (o: Partial<CaptionInput>) => generateCaption({ ...input, type: "general", ...o });
  it("prints exactly the price of the poster", () => {
    expect(short({ priceText: "From RWF 65,000" })).toContain("Clean Cotton Duvet Cover Set — From RWF 65,000");
    expect(short({ priceText: "" })).toContain("Clean Cotton Duvet Cover Set\nwww");
  });
  it("shows the old price only when there is one", () => {
    expect(short({ type: "sale", discountPct: 18, wasText: "RWF 22,000", priceText: "RWF 18,000" })).toContain(
      "18% OFF Clean Cotton Duvet Cover Set\nRWF 22,000 → RWF 18,000",
    );
    expect(short({ type: "sale", discountPct: 20, upTo: true, priceText: "From RWF 8,000" })).toContain(
      "Up to 20% OFF Clean Cotton Duvet Cover Set\nFrom RWF 8,000",
    );
  });
  it("writes every type in the chosen language", () => {
    for (const type of ["general", "launch", "sale", "restock"] as CaptionType[]) {
      const [en, fr, rw] = (["en", "fr", "rw"] as const).map((language) => short({ type, language, discountPct: 10 }).split("\n")[0]);
      expect(new Set([en, fr, rw]).size).toBe(3);
    }
  });
  it("talks about bedding only for bedding", () => {
    expect(short({})).toContain("perfect bedding");
    expect(short({ productName: "Bath Towel", categoryName: "Bath" })).not.toContain("bedding ✨");
  });
});

describe("hashtags", () => {
  it("is exactly 5 different ones for every caption type and kind of product", () => {
    for (const type of ["general", "full", "launch", "sale", "restock"] as CaptionType[])
      for (const productName of ["Duvet set", "Memory foam pillow", "Hair towel", "Cushion", "Storage box", "Toilet kit", "Vase"]) {
        const tags = generateCaption({ ...input, productName, type }).match(/#\w+/g)!;
        expect(new Set(tags).size).toBe(5);
        expect(tags).toHaveLength(5);
      }
  });

  it("only says cotton when the product says 100% cotton", () => {
    expect(hashtagsFor(input)).toContain("#CottonBedding");
    expect(hashtagsFor({ ...input, description: "Cotton feel microfibre" })).not.toContain("#CottonBedding");
  });

  it("cuts extra and repeated hashtags from AI captions", () => {
    expect(limitHashtags("Hi\n\n#A #a #B #C #D #E #F #G")).toBe("Hi\n\n#A #B #C #D #E");
  });
});

it("shortens at a sentence, or at a word when the sentence is too long", () => {
  expect(summarize("One two. Three four five.", 12)).toBe("One two.");
  expect(summarize("alpha beta gamma delta", 14)).toBe("alpha beta…");
});

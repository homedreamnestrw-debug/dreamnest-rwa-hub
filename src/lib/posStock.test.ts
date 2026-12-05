import { describe, expect, it } from "vitest";
import { branchQuantity, primaryPOSLocation } from "./posStock";

describe("POS branch stock", () => {
  it("treats a missing branch stock row as zero", () => {
    expect(branchQuantity(new Map([["other-product", 20]]), "product")).toBe(0);
  });
  it("uses only the selected branch quantity", () => {
    expect(branchQuantity(new Map([["product", 3]]), "product")).toBe(3);
  });
  it("defaults to the primary store, not the first alphabetical name", () => {
    expect(primaryPOSLocation([
      { id: "home", created_at: "2026-04-21T17:44:25Z" },
      { id: "main", created_at: "2026-04-08T21:54:21Z" },
    ], null)).toBe("main");
  });
  it("keeps staff at their assigned branch", () => {
    expect(primaryPOSLocation([{ id: "main", created_at: "2026-04-08" }], "home")).toBe("home");
  });
});
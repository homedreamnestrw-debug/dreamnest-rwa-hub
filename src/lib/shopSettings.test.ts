import { describe, expect, it } from "vitest";
import { readAll } from "./backup";
import { deviceName } from "./devices";
import { changes, problems, toDraft, toSave, websiteDiffers, type Draft } from "./shopSettings";
import { vatPercent } from "./vat";

const row = {
  id: "s1", business_name: "DreamNest", tagline: null, email: "sales@example.com", phone: "+250 788 742 122", whatsapp_number: "+250788000000",
  address: "Kigali City Tower, KN 81 St", city: "Kigali", country: "Rwanda", vat_percentage: 18, delivery_fee: 0, smtp_host: null, smtp_port: null, smtp_user: null,
  receipt_logo_url: null, receipt_header: null, receipt_footer: null, shop_enabled: true, vouchers_enabled: true, referral_points_enabled: true, referral_points_percent: 1,
} as never;
const texts = { contact_address: "Kigali City Tower, KN 81 St, Kigali, Rwanda", contact_phone: "0788 742 122", contact_email: "sales@example.com", hero_title: "Old" };
const start = toDraft(row, texts).draft;
const edit = (values: Partial<Draft["values"]>, t: Record<string, string> = {}): Draft => ({ values: { ...start.values, ...values }, texts: { ...start.texts, ...t } });

describe("shop settings", () => {
  it("shows the WhatsApp number the website really opens, not the unused old box", () => {
    expect(start.values.whatsapp_number).toBe("+250 788 742 122");
    expect(changes(start, start)).toEqual([]);
    expect(problems(start)).toEqual({});
  });
  it("writes only what changed", () => {
    expect(toSave(start, edit({ delivery_fee: "2000" }))).toEqual({ row: { delivery_fee: 2000 }, texts: {} });
    expect(toSave(start, edit({ vat_percentage: "0" })).row).toEqual({ vat_percentage: 0 });
    expect(toSave(start, edit({}, { hero_title: " New " }))).toEqual({ row: {}, texts: { hero_title: "New" } });
  });
  it("writes the shop details to the website too", () => {
    const { row: r, texts: t } = toSave(start, edit({ whatsapp_number: "0799 000 111", city: "Musanze" }));
    expect(r).toEqual({ whatsapp_number: "0799 000 111", city: "Musanze" });
    expect(t).toEqual({ contact_address: "Kigali City Tower, KN 81 St, Musanze, Rwanda", contact_phone: "+250 788 742 122", contact_email: "sales@example.com", contact_whatsapp: "250799000111" });
  });
  it("keeps signing in to the old mailbox when the shop email changes", () => {
    expect(toSave(start, edit({ email: "hello@example.com" })).row).toEqual({ email: "hello@example.com", smtp_user: "sales@example.com" });
    expect(toSave(start, edit({ email: "hello@example.com", smtp_user: "box@example.com" })).row.smtp_user).toBe("box@example.com");
  });
  it("tells when the website still says something else", () => {
    expect(websiteDiffers(start)).toEqual([]);
    expect(websiteDiffers(edit({}, { contact_phone: "+250 788 000 000" }))).toEqual([{ label: "Phone", website: "+250 788 000 000" }]);
  });
  it("stops wrong values", () => {
    expect(Object.keys(problems(edit({ phone: "12", email: "x", vat_percentage: "180", delivery_fee: "", business_name: " ", smtp_port: "" }))).sort())
      .toEqual(["business_name", "delivery_fee", "email", "phone", "vat_percentage"]);
  });
});

describe("VAT", () => {
  it("takes 0 as no VAT", () => expect([0, "0", 18, null, undefined].map((v) => vatPercent({ vat_percentage: v }))).toEqual([0, 0, 18, 18, 18]));
});

describe("backup", () => {
  it("reads past the first page and never stops early without saying so", async () => {
    const all = Array.from({ length: 2345 }, (_, i) => ({ i }));
    const rows = await readAll(async (from, to) => ({ data: all.slice(from, Math.min(to + 1, from + 500)), count: all.length, error: null }));
    expect(rows).toHaveLength(2345);
    await expect(readAll(async (from) => ({ data: from ? [] : [{ i: 1 }], count: 5, error: null }))).rejects.toThrow();
  });
});

describe("devices", () => {
  it("names them", () => {
    expect(deviceName("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) AppleWebKit Version/17.0 Mobile Safari/604.1")).toEqual({ text: "Safari on iPhone", phone: true });
    expect(deviceName("Mozilla/5.0 (Windows NT 10.0) AppleWebKit Chrome/140.0 Safari/537.36 Edg/140.0")).toEqual({ text: "Edge on Windows computer", phone: false });
    expect(deviceName(null).text).toBe("Unknown device");
  });
});

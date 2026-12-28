import { describe, expect, it } from "vitest";
import { USUAL_HOURS } from "./openingHours";
import { backupProblem, changeLabel, changeValue, isRunning, megabytes, usedPercent, type Change, type DriveRun } from "./safety";

const now = Date.parse("2027-01-03T03:00:00Z");
const run = (r: Partial<DriveRun>): DriveRun => ({ status: "ok", automatic: true, detail: null, file_url: null, size_bytes: 1, row_count: 1, created_at: new Date(now - 60_000).toISOString(), finished_at: null, ...r });
const change = (c: Partial<Change>): Change => ({ id: "1", changed_at: "", changed_by_name: null, area: "settings", field: "", old_value: null, new_value: null, ...c });

describe("backups in Google Drive", () => {
  it("waits five minutes for an answer, then calls it a problem", () => {
    const asked = run({ status: "asked" });
    expect(isRunning(asked, now)).toBe(true);
    expect(backupProblem(asked, now)).toBeNull();
    expect(isRunning(asked, now + 5 * 60_000)).toBe(false);
    expect(backupProblem(asked, now + 5 * 60_000)).toMatch(/did not answer/);
  });
  it("shows why a copy failed", () => {
    expect(backupProblem(run({ status: "failed", detail: "Google Drive is not connected." }), now)).toBe("Google Drive is not connected.");
    expect(backupProblem(run({}), now)).toBeNull();
    expect(backupProblem(undefined, now)).toBeNull();
  });
});

describe("history of changes", () => {
  it("names settings as they are on the page", () => {
    expect(changeLabel(change({ field: "vat_percentage" }))).toBe("VAT");
    expect(changeLabel(change({ field: "loyalty_tiers" }))).toBe("loyalty tiers");
    expect(changeLabel(change({ area: "texts", field: "contact_phone" }))).toBe("Phone on the website");
  });
  it("writes values the way people say them", () => {
    expect(changeValue("shop_enabled", "false")).toBe("off");
    expect(changeValue("vat_percentage", "18.00")).toBe("18");
    expect(changeValue("tagline", null)).toBe("empty");
    expect(changeValue("opening_hours", JSON.stringify(USUAL_HOURS))).toBe("Monday to Saturday 9:00 to 19:00, Sunday Closed");
    expect(changeValue("opening_hours", "?")).toBe("?");
  });
});

it("measures usage like Supabase does", () => {
  expect(megabytes(43 * 1048576)).toBe("43 MB");
  expect(megabytes(1024 * 1048576)).toBe("1,024 MB");
  expect(usedPercent({ item: "database", used: 400, allowed: 500 })).toBe(80);
});

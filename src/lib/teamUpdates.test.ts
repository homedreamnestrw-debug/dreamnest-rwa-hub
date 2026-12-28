import { describe, expect, it } from "vitest";
import { AREAS, buildTeamEmail, UPDATE_LIBRARY, updatesFor, type JobKey, type TeamUpdate } from "./teamUpdates";

const email = (updates: TeamUpdate[], job: JobKey, name: string | null = "Aline") =>
  buildTeamEmail({ subject: "News for {name}", message: "First.\n\nSecond.", updates, job, name, siteUrl: "https://shop.test", businessName: "DreamNest" });

describe("team updates", () => {
  it("has unique ids, known areas and complete texts", () => {
    expect(new Set(UPDATE_LIBRARY.map((u) => u.id)).size).toBe(UPDATE_LIBRARY.length);
    for (const u of UPDATE_LIBRARY) {
      expect(AREAS[u.area]).toBeDefined();
      expect(u.title && u.what && u.helps).toBeTruthy();
    }
  });

  it("gives admins everything and the others only their job", () => {
    expect(updatesFor(UPDATE_LIBRARY, "admin")).toHaveLength(UPDATE_LIBRARY.length);
    const areas = (job: JobKey) => new Set(updatesFor(UPDATE_LIBRARY, job).map((u) => u.area));
    for (const area of ["analytics", "dashboard"]) for (const job of ["sales", "stock", "both"] as JobKey[]) expect(areas(job).has(area)).toBe(false);
    expect(areas("sales").has("pos")).toBe(true);
    expect(areas("stock").has("pos")).toBe(false);
    const ids = (job: JobKey) => updatesFor(UPDATE_LIBRARY, job).map((u) => u.id);
    expect(ids("sales")).not.toContain("stock-order");
    expect(new Set(ids("both"))).toEqual(new Set([...ids("sales"), ...ids("stock")]));
  });

  it("links only to pages the person can open", () => {
    const all = UPDATE_LIBRARY;
    expect(email(all, "admin").html).toContain("https://shop.test/admin/staff");
    expect(email(all, "sales").html).not.toContain("/admin/staff");
    expect(email(all, "stock").html).not.toContain("/admin/pos");
  });

  it("escapes text, fills the name and keeps unknown areas", () => {
    const own: TeamUpdate = { id: "x", area: "gone", title: "<b>A & B</b>", what: "What", helps: "", jobs: [] };
    const e = email([own], "admin");
    expect(e.subject).toBe("News for Aline");
    expect(e.html).toContain("&lt;b&gt;A &amp; B&lt;/b&gt;");
    expect(e.html).not.toContain("How it helps");
    expect(e.text).toContain("Hello Aline,");
    expect(email([own], "sales").count).toBe(0);
    expect(email([own], "admin", null).html).toContain("Hello,");
  });
});

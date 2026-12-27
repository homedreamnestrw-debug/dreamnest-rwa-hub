import { describe, expect, it, vi } from "vitest";
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
import { initials, inviteMessage, jobOf, JOBS, JOB_KEYS, sortTeam, type TeamMember } from "./staffTeam";

const person = (p: Partial<TeamMember>): TeamMember => ({
  user_id: p.email ?? "x", email: "x@example.com", full_name: null, phone: null, roles: ["staff"], location_id: null, last_seen: null, state: "active", since: "", ...p,
});

describe("staff team", () => {
  it("names the job from the stored roles, both ways", () => {
    for (const key of JOB_KEYS) expect(jobOf(JOBS[key].roles)).toBe(key);
    expect(jobOf(["staff", "admin"])).toBe("admin");
  });

  it("lists who needs the admin first, then you, admins and the rest", () => {
    const team = [
      person({ email: "paused@x", state: "paused" }), person({ email: "zoe@x" }), person({ email: "ann@x" }),
      person({ email: "boss@x", roles: ["admin"] }), person({ email: "me@x", roles: ["admin"] }),
      person({ email: "new@x", state: "signed_up", user_id: null }), person({ email: "later@x", state: "invited", user_id: null }),
    ];
    expect(sortTeam(team, "me@x").map((m) => m.email)).toEqual(["new@x", "me@x", "boss@x", "ann@x", "zoe@x", "later@x", "paused@x"]);
  });

  it("makes initials from a name or an email", () => {
    expect([initials("Staff A"), initials("sales.one@example.com"), initials("Solo"), initials("")]).toEqual(["SA", "SO", "S", "?"]);
  });

  it("tells the invited person which email to use", () => {
    expect(inviteMessage("a@example.com")).toContain("a@example.com\nhttps://www.dreamnestrw.com/auth/signup");
  });
});

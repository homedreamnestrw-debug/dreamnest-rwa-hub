import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { BACKUP_GROUPS } from "./backup";

// Lovable writes this file from the live database.
const types = readFileSync("src/integrations/supabase/types.ts", "utf8");
const columns = (table: string) => types.match(new RegExp(`\\n      ${table}: \\{\\n        Row: \\{([^}]*)\\}`))?.[1];

it("every list of the backup is read in the order of a column it has", () => {
  const lists = BACKUP_GROUPS.flatMap((g) => g.lists);
  const known = lists.filter((l) => columns(l.table));
  expect(known.length).toBeGreaterThan(40);
  const wrong = known.filter((l) => (l.key ?? "id").split(",").some((k) => !new RegExp(`\\n          ${k}: `).test(columns(l.table)!)));
  expect(wrong.map((l) => l.table)).toEqual([]);
});

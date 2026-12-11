import { readdirSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { EXPECTED_SCHEMA_VERSION } from "./schema-version";

it("matches the newest migration file (update src/lib/schema-version.ts with each migration)", () => {
  const dir = join(import.meta.dirname, "../../supabase/migrations");
  const newest = readdirSync(dir)
    .filter((f) => /^\d{14}_.*\.sql$/.test(f))
    .map((f) => f.slice(0, 14))
    .sort()
    .at(-1);
  expect(EXPECTED_SCHEMA_VERSION).toBe(newest);
});

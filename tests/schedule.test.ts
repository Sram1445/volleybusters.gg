import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { afterAll, expect, test } from "vitest";
import { databaseTarget, makePool } from "../lib/database";
import { importSchedule } from "../lib/import-schedule";
import { parse2026 } from "../lib/prepared";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");
if (process.env.SCHEDULE_ENV !== "test")
  throw new Error("Set SCHEDULE_ENV=test and use a local mdvt_test database.");
databaseTarget(true);
const pool = makePool(true);
const text = await readFile(
  new URL("../data/2026.tsv", import.meta.url),
  "utf8",
);
const rows = parse2026(text);
afterAll(() => pool.end());

test("rejects duplicate source keys and incomplete division input", () => {
  expect(() => parse2026(text + text.split("\n")[1])).toThrow();
  expect(() =>
    parse2026(text.trimEnd().split("\n").slice(0, -1).join("\n")),
  ).toThrow();
});

test("repeat import preserves fixture identities, values, revisions and unknown assignments", async () => {
  const client = await pool.connect();
  try {
    await importSchedule(client, rows);
    const snapshot = () =>
      client
        .query("select * from mdvt.public_division order by division")
        .then((r) => r.rows);
    const before = await snapshot();
    expect(await importSchedule(client, rows)).toEqual({
      inserted: 0,
      unchanged: 121,
    });
    expect(await snapshot()).toEqual(before);
    const { rows: counts } = await client.query(`
      select division, count(*) filter(where round='League')::int league,
        count(*) filter(where round<>'League')::int playoffs
      from mdvt.fixture group by division order by division`);
    expect(counts.map((r) => [r.division, r.league, r.playoffs])).toEqual([
      ["Beginner", 28, 7],
      ["Bronze", 24, 11],
      ["Gold", 10, 4],
      ["Silver", 16, 7],
      ["Women", 10, 4],
    ]);
    const {
      rows: [audit],
    } = await client.query(`
      select count(*) filter(where court=9 and source='approved_reconstruction' and referee_kind='unknown')::int reconstructed,
        count(*) filter(where referee_kind='team')::int named,
        count(*) filter(where round='League' and referee_kind='organizer_tbd')::int tbd,
        count(*) filter(where round<>'League' and team_a is null and team_b is null)::int unplayed_slots,
        (select count(*)::int from mdvt.team) teams from mdvt.fixture`);
    expect(audit).toEqual({
      reconstructed: 8,
      named: 73,
      tbd: 7,
      unplayed_slots: 33,
      teams: 44,
    });
    const changed = rows.map((r) =>
      r.key === "C09-R08" ? { ...r, start: "12:51" } : r,
    );
    await expect(importSchedule(client, changed)).rejects.toThrow(
      "C09-R08 differs in start",
    );
    expect(await snapshot()).toEqual(before);
  } finally {
    client.release();
  }
});

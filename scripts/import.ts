import { readFile } from "node:fs/promises";
import { makePool } from "../lib/database";
import { parse2026 } from "../lib/prepared";
import { importSchedule } from "../lib/import-schedule";
import { edition } from "../lib/schedule";

const rows = parse2026(
  await readFile(new URL("../data/2026.tsv", import.meta.url), "utf8"),
);
const pool = makePool(true);
const client = await pool.connect();
try {
  console.log(await importSchedule(client, rows));
  const pending = await client.query(
    "select name,revision from mdvt.division where edition=$1 and pending_invalidation",
    [edition],
  );
  if (pending.rowCount && process.env.SCHEDULE_APP_ORIGIN) {
    if (!process.env.INVALIDATION_SECRET)
      throw new Error("Set INVALIDATION_SECRET on the app and importer.");
    const response = await fetch(
      new URL("/api/internal/invalidate", process.env.SCHEDULE_APP_ORIGIN),
      {
        method: "POST",
        redirect: "error",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + process.env.INVALIDATION_SECRET,
        },
        body: JSON.stringify({ divisions: pending.rows.map((r) => r.name) }),
      },
    );
    if (!response.ok)
      throw new Error(
        "Import committed. Invalidation failed. Re-run the import to retry.",
      );
    for (const row of pending.rows) {
      await client.query(
        "update mdvt.division set pending_invalidation=false where edition=$1 and name=$2 and revision=$3",
        [edition, row.name, row.revision],
      );
    }
  } else if (pending.rowCount) {
    console.log(
      "Cache invalidation pending. An offline import needs no running app. For a live import configure SCHEDULE_APP_ORIGIN and re-run.",
    );
  }
} finally {
  client.release();
  await pool.end();
}

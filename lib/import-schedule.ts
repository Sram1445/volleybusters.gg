import type { PoolClient } from "pg";
import { columns, type Prepared } from "./prepared";
import { divisions, edition, type Division } from "./schedule";

export async function importSchedule(client: PoolClient, rows: Prepared[]) {
  const changed = new Set<Division>();
  let inserted = 0;
  await client.query("begin");
  try {
    await client.query("select pg_advisory_xact_lock(hashtext($1))", [edition]);
    await client.query(
      "insert into mdvt.edition values ($1,'2026-11-14','America/Chicago') on conflict do nothing",
      [edition],
    );
    for (const division of divisions) {
      await client.query(
        "insert into mdvt.division (edition,name) values ($1,$2) on conflict do nothing",
        [edition, division],
      );
    }
    const stored = await client.query<Prepared>(
      "select * from mdvt.schedule where edition=$1",
      [edition],
    );
    const existing = new Map(stored.rows.map((r) => [r.key, r]));
    const incoming = new Set(rows.map((r) => r.key));
    for (const key of existing.keys()) {
      if (!incoming.has(key))
        throw new Error("Prepared file omits existing fixture " + key);
    }

    // Check every persisted field before accepting an existing key. Never update
    // a scheduled match as a side effect of running the original import again.
    for (const r of rows) {
      const previous = existing.get(r.key);
      if (previous) {
        const differences = columns.filter(
          (field) => previous[field] !== r[field],
        );
        if (differences.length)
          throw new Error(`${r.key} differs in ${differences.join(", ")}`);
        continue;
      }
      await client.query(
        "insert into mdvt.court values ($1,$2) on conflict do nothing",
        [edition, r.court],
      );
      const kind =
        r.referee === "TBD - Organizers"
          ? "organizer_tbd"
          : r.referee
            ? "team"
            : "unknown";
      // Named duties can precede a team's first playing assignment.
      const names = r.round === "League" ? [r.side_a, r.side_b] : [];
      if (kind === "team") names.push(r.referee);
      for (const name of names) {
        await client.query(
          "insert into mdvt.team values ($1,$2,$3) on conflict do nothing",
          [edition, r.division, name],
        );
      }
      await client.query(
        `
        insert into mdvt.fixture (edition,key,division,court,starts_at,ends_at,round,side_a,side_b,referee_kind,referee_team,source,source_row)
        select slug,$2,$3,$4,(event_date+$5::time) at time zone zone,(event_date+$6::time) at time zone zone,
          $7,$8,$9,$10,$11,$12,$13 from mdvt.edition where slug=$1`,
        [
          edition,
          r.key,
          r.division,
          r.court,
          r.start,
          r.end,
          r.round,
          r.side_a,
          r.side_b,
          kind,
          kind === "team" ? r.referee : null,
          r.source,
          r.row,
        ],
      );
      changed.add(r.division);
      inserted++;
    }
    await client.query(
      "update mdvt.division set revision=revision+1, pending_invalidation=true where edition=$1 and name=any($2)",
      [edition, [...changed]],
    );
    await client.query("commit");
    return { inserted, unchanged: rows.length - inserted };
  } catch (error) {
    await client.query("rollback");
    throw error;
  }
}

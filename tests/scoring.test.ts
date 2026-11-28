import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { afterAll, expect, test } from "vitest";
import { makePool } from "../lib/database";
import { standings } from "../lib/standings";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");
if (process.env.SCHEDULE_ENV !== "test")
  throw new Error("Use the isolated mdvt_test database.");
const db = makePool();
afterAll(() => db.end());

test("requires the referee and approved rules, locks one score and replays the winning request", async () => {
  const referee = randomUUID(),
    admin = randomUUID();
  const request = randomUUID(),
    rival = randomUUID();
  const edition = "mdvt-2026",
    key = "C09-R01";
  const submit = async (actor: string, id: string, a: number, b: number) => {
    const { rows } = await db.query(
      "select mdvt.confirm_league_score($1,$2,$3,$4,$5,$6,$7,$8) result",
      [edition, key, actor, id, "Woodbury Dynamos", "Krazy Bulls", a, b],
    );
    return rows[0].result;
  };
  await db.query(
    "insert into mdvt.staff_grant values ($1,$2,'referee'),($1,$3,'admin')",
    [edition, referee, admin],
  );
  const setCap = (enabled: boolean) =>
    db.query(
      "update mdvt.league_rule set cap_confirmed=$1 where edition=$2 and division='Beginner'",
      [enabled, edition],
    );
  try {
    expect((await submit(admin, request, 21, 9)).status).toBe(403);
    expect((await submit(referee, request, 21, 9)).status).toBe(422);
    await setCap(true);
    for (const [a, b] of [
      [21, 20],
      [22, 19],
      [24, 22],
      [23, 23],
      [-1, 21],
    ]) {
      expect((await submit(referee, request, a, b)).status).toBe(422);
    }
    const attempts = [
      { id: request, a: 21, b: 9 },
      { id: rival, a: 22, b: 23 },
    ];
    const outcomes = await Promise.all(
      attempts.map(({ id, a, b }) => submit(referee, id, a, b)),
    );
    expect(outcomes.map((result) => result.status).sort()).toEqual([200, 409]);
    const index = outcomes.findIndex((result) => result.status === 200);
    const winner = attempts[index];
    expect(await submit(referee, winner.id, winner.a, winner.b)).toEqual(
      outcomes[index],
    );
    expect((await submit(referee, winner.id, 21, 5)).status).toBe(409);
    const {
      rows: [projection],
    } = await db.query(
      "select fixtures from mdvt.public_division where edition=$1 and division='Beginner'",
      [edition],
    );
    const table = standings(projection.fixtures);
    expect(table[0]).toMatchObject({
      name: outcomes[index].score.winner,
      wins: 1,
      bonus: index === 0 ? 1 : 0,
    });
    expect(table.filter((row) => row.played)).toHaveLength(2);
    expect(
      projection.fixtures.filter((row: { score?: unknown }) => row.score),
    ).toHaveLength(1);
  } finally {
    await db.query(
      "delete from mdvt.league_result where edition=$1 and confirmed_by=$2",
      [edition, referee],
    );
    await db.query(
      "delete from mdvt.staff_grant where edition=$1 and user_id in ($2,$3)",
      [edition, referee, admin],
    );
    await setCap(false);
  }
});

import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { afterAll, expect, test } from "vitest";
import { makePool } from "../lib/database";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");
if (process.env.SCHEDULE_ENV !== "test")
  throw new Error("Use the isolated mdvt_test database.");
const pool = makePool();
afterAll(() => pool.end());

test("scores and corrects matches, gates publication, and advances only confirmed winners", async () => {
  const client = await pool.connect();
  const admin = randomUUID(),
    referee = randomUUID();
  const edition = "mdvt-2026",
    division = "Gold";
  try {
    await client.query("begin");
    await client.query(
      "insert into mdvt.staff_grant values ($1,$2,'admin'),($1,$3,'referee')",
      [edition, admin, referee],
    );
    await client.query(
      "update mdvt.league_rule set cap_confirmed=true where edition=$1 and division=$2",
      [edition, division],
    );
    const snapshot = async () =>
      (
        await client.query(
          "select * from mdvt.public_division where edition=$1 and division=$2",
          [edition, division],
        )
      ).rows[0];
    const match = async (key: string) =>
      (await snapshot()).fixtures.find(
        (row: { key: string }) => row.key === key,
      );
    async function score(
      key: string,
      actor: string,
      sets: { a: number; b: number }[],
      expected?: number,
      reason?: string,
      request = randomUUID(),
    ) {
      const fixture = await match(key);
      return (
        await client.query(
          "select mdvt.save_match_score($1,$2,$3,$4,$5,$6,$7,$8,$9) result",
          [
            edition,
            key,
            actor,
            request,
            fixture.side_a,
            fixture.side_b,
            JSON.stringify(sets),
            expected,
            reason,
          ],
        )
      ).rows[0].result;
    }
    const seeds = (
      await client.query(
        "select name from mdvt.team where edition=$1 and division=$2 order by name",
        [edition, division],
      )
    ).rows.map((row) => row.name);
    const publish = async (actor: string, revision: number) =>
      (
        await client.query(
          "select mdvt.publish_bracket($1,$2,$3,$4,$5,'{}','{}','{}') result",
          [edition, division, actor, revision, seeds],
        )
      ).rows[0].result;
    expect((await publish(referee, (await snapshot()).revision)).status).toBe(
      403,
    );
    expect((await publish(admin, (await snapshot()).revision)).status).toBe(
      422,
    );
    const initial = (await snapshot()).fixtures.filter(
      (row: { round: string }) => row.round === "League",
    );
    for (const fixture of initial)
      expect((await score(fixture.key, admin, [{ a: 25, b: 12 }])).status).toBe(
        200,
      );
    const first = initial[0].key;
    const before = (await match(first)).score;
    expect(
      (
        await score(
          first,
          referee,
          [{ a: 12, b: 25 }],
          before.revision,
          "Referee correction",
        )
      ).status,
    ).toBe(409);
    expect(
      (await score(first, admin, [{ a: 12, b: 25 }], before.revision)).status,
    ).toBe(422);
    const oldRevision = (await snapshot()).revision;
    const id = randomUUID();
    const corrected = await score(
      first,
      admin,
      [{ a: 12, b: 25 }],
      before.revision,
      "Score sheet",
      id,
    );
    expect(corrected.status).toBe(200);
    expect(
      await score(
        first,
        admin,
        [{ a: 12, b: 25 }],
        before.revision,
        "Score sheet",
        id,
      ),
    ).toEqual(corrected);
    expect(
      (
        await score(
          first,
          admin,
          [{ a: 25, b: 13 }],
          before.revision,
          "Stale edit",
        )
      ).status,
    ).toBe(409);
    expect(
      (
        await client.query(
          "select previous_score->>'a' previous from mdvt.score_operation where request_id=$1",
          [id],
        )
      ).rows[0].previous,
    ).toBe("25");
    expect((await publish(admin, oldRevision)).status).toBe(409);
    expect((await publish(admin, (await snapshot()).revision)).status).toBe(
      200,
    );
    const playIn = await match("C06-R12");
    expect(playIn.ready).toBe(true);
    expect(playIn.side_a).toBe(seeds[3]);
    expect((await match("C06-R13")).side_b).toBe("Winner G011");
    expect(
      (
        await score("C06-R12", admin, [
          { a: 21, b: 15 },
          { a: 18, b: 21 },
        ])
      ).status,
    ).toBe(422);
    const win = await score("C06-R12", referee, [
      { a: 21, b: 15 },
      { a: 18, b: 21 },
      { a: 25, b: 24 },
    ]);
    expect(win.status).toBe(200);
    expect(win.score).toMatchObject({ a: 2, b: 1, winner: seeds[3] });
    expect((await match("C06-R13")).side_b).toBe(seeds[3]);
    expect(
      (
        await score("C06-R13", admin, [
          { a: 25, b: 14 },
          { a: 25, b: 22 },
        ])
      ).status,
    ).toBe(200);
    expect(
      (
        await score(
          "C06-R12",
          admin,
          [
            { a: 15, b: 21 },
            { a: 16, b: 21 },
          ],
          win.revision,
          "Confirmed score correction",
        )
      ).status,
    ).toBe(200);
    expect((await match("C06-R12")).score.winner).toBe(seeds[4]);
    expect((await match("C06-R13")).side_b).toBe(seeds[3]);
    expect(
      (
        await score(
          first,
          admin,
          [{ a: 25, b: 21 }],
          corrected.revision,
          "Later league correction",
        )
      ).status,
    ).toBe(200);
    expect((await match("C06-R12")).side_a).toBe(seeds[3]);
  } finally {
    await client.query("rollback");
    client.release();
  }
});

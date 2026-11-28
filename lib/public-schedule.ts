import { cacheLife, cacheTag } from "next/cache";
import { databaseTarget, makePool } from "./database";
import { edition, type Division, type Snapshot } from "./schedule";

let pool: ReturnType<typeof makePool> | undefined;

export const divisionTag = (division: Division) => `${edition}:${division}`;

async function readDivision(
  namespace: string,
  division: Division,
): Promise<Snapshot> {
  "use cache: remote";
  // The non-secret environment/database identifier participates in the cache key.
  void namespace;
  cacheLife({ stale: 0, revalidate: 9, expire: 10 });
  cacheTag(divisionTag(division));
  return getCommittedDivision(division);
}

export async function getCommittedDivision(
  division: Division,
): Promise<Snapshot> {
  pool ??= makePool();
  const { rows } = await pool.query<Snapshot>(
    "select division,revision,fixtures,published_at::text from mdvt.public_division where edition=$1 and division=$2",
    [edition, division],
  );
  if (!rows[0]) throw new Error("Schedule has not been imported.");
  return rows[0];
}

export function getDivision(division: Division) {
  return readDivision(databaseTarget().namespace, division);
}

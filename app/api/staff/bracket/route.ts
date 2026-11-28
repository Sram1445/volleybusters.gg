import { revalidateTag } from "next/cache";
import {
  getCommittedDivision,
  divisionTag,
} from "../../../../lib/public-schedule";
import { edition, isDivision } from "../../../../lib/schedule";
import { sameOrigin, staffDatabase, staffUser } from "../../../../lib/staff";
import { standings } from "../../../../lib/standings";

const headers = { "Cache-Control": "no-store" };
const isAssignments = (value: unknown) =>
  value &&
  typeof value === "object" &&
  !Array.isArray(value) &&
  Object.entries(value).every(
    ([key, label]) =>
      /^C\d{2}-R\d{2}:[ab]$/.test(key) &&
      typeof label === "string" &&
      label.length <= 200,
  );

export async function POST(request: Request) {
  if (!sameOrigin(request)) return new Response(null, { status: 403, headers });
  try {
    const actor = await staffUser();
    if (!actor)
      return Response.json(
        { error: "Sign in to continue." },
        { status: 401, headers },
      );
    if (actor.role !== "admin")
      return Response.json(
        { error: "An admin account is required." },
        { status: 403, headers },
      );
    const body = await request.json().catch(() => null);
    if (
      !isDivision(body?.division) ||
      !Number.isInteger(body.revision) ||
      body.revision < 0 ||
      !Array.isArray(body.seeds) ||
      !body.seeds.every(
        (name: unknown) => typeof name === "string" && name.length <= 200,
      ) ||
      !isAssignments(body.teams) ||
      !isAssignments(body.feeders) ||
      !body.rules ||
      typeof body.rules !== "object" ||
      Array.isArray(body.rules)
    ) {
      return Response.json(
        { error: "Review the seeds and knockout assignments." },
        { status: 400, headers },
      );
    }
    const snapshot = await getCommittedDivision(body.division);
    if (snapshot.revision !== body.revision) {
      return Response.json(
        { error: "Scores changed. Reload standings before publishing." },
        { status: 409, headers },
      );
    }
    const ranks = standings(snapshot.fixtures);
    if (
      body.seeds.length !== ranks.length ||
      ranks.some(
        (entry, index) =>
          ranks.find((team) => team.name === body.seeds[index])?.rank !==
          entry.rank,
      )
    ) {
      return Response.json(
        {
          error:
            "Keep teams in league rank order. Reordering is allowed only within a tied rank.",
        },
        { status: 422, headers },
      );
    }
    const { rows } = await staffDatabase().query(
      "select mdvt.publish_bracket($1,$2,$3,$4,$5,$6,$7,$8) result",
      [
        edition,
        body.division,
        actor.id,
        body.revision,
        body.seeds,
        JSON.stringify(body.teams),
        JSON.stringify(body.feeders),
        JSON.stringify(body.rules),
      ],
    );
    const result = rows[0].result;
    if (result.status === 200) {
      try {
        revalidateTag(divisionTag(body.division), { expire: 0 });
      } catch {
        /* Pending invalidation and hard expiry allow recovery. */
      }
    }
    return Response.json(result, { status: result.status, headers });
  } catch {
    return Response.json(
      {
        error:
          "Pairings could not be published. Reload the division to check their status.",
      },
      { status: 503, headers },
    );
  }
}

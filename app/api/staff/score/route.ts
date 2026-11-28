import { revalidateTag } from "next/cache";
import { divisionTag } from "../../../../lib/public-schedule";
import {
  endStaffSession,
  saveMatchScore,
  sameOrigin,
  staffUser,
} from "../../../../lib/staff";

const headers = { "Cache-Control": "no-store" };
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export async function POST(request: Request) {
  if (!sameOrigin(request)) return new Response(null, { status: 403, headers });
  try {
    const actor = await staffUser();
    if (!actor)
      return Response.json(
        { error: "Sign in again to confirm the score." },
        { status: 401, headers },
      );
    const body = await request.json().catch(() => null);
    if (
      !body ||
      typeof body.fixture !== "string" ||
      !/^C\d{2}-R\d{2}$/.test(body.fixture) ||
      typeof body.requestId !== "string" ||
      !uuid.test(body.requestId) ||
      typeof body.teamA !== "string" ||
      typeof body.teamB !== "string" ||
      body.teamA.length > 200 ||
      body.teamB.length > 200 ||
      !Array.isArray(body.sets) ||
      body.sets.length < 1 ||
      body.sets.length > 3 ||
      !body.sets.every(
        (set: { a?: number; b?: number } | null) =>
          set &&
          [set.a, set.b].every(
            (p) =>
              typeof p === "number" &&
              Number.isInteger(p) &&
              p >= 0 &&
              p <= 32767,
          ),
      ) ||
      (body.expected !== undefined &&
        (!Number.isInteger(body.expected) ||
          body.expected < 0 ||
          body.expected > 2147483647)) ||
      (body.reason !== undefined &&
        (typeof body.reason !== "string" || body.reason.length > 500))
    ) {
      return Response.json(
        {
          error:
            "Review both teams and enter whole-number scores for all sets.",
        },
        { status: 400, headers },
      );
    }
    const result = await saveMatchScore(actor.id, body);
    if (result.status === 200 && result.division) {
      try {
        revalidateTag(divisionTag(result.division), { expire: 0 });
      } catch {
        /* Hard cache expiry and the durable pending marker permit recovery. */
      }
    }
    if (result.status === 200 && actor.role === "referee")
      await endStaffSession();
    return Response.json(result, { status: result.status, headers });
  } catch {
    return Response.json(
      {
        error: "The score could not be confirmed. Retry the same confirmation.",
      },
      { status: 503, headers },
    );
  }
}

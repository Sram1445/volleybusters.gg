import { revalidateTag } from "next/cache";
import { divisionTag } from "../../../../lib/public-schedule";
import {
  confirmLeagueScore,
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
    if (actor.role !== "referee")
      return Response.json(
        { error: "A referee account is required." },
        { status: 403, headers },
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
      ![body.a, body.b].every(
        (p) => Number.isInteger(p) && p >= 0 && p <= 32767,
      )
    ) {
      return Response.json(
        { error: "Review both teams and enter two whole-number scores." },
        { status: 400, headers },
      );
    }
    const result = await confirmLeagueScore(actor.id, body);
    if (result.status === 200 && result.division) {
      try {
        revalidateTag(divisionTag(result.division), { expire: 0 });
      } catch {
        /* Hard cache expiry and the durable pending marker permit recovery. */
      }
    }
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

import { connection } from "next/server";
import { isDivision } from "../../../../lib/schedule";
import { getDivision } from "../../../../lib/public-schedule";

export async function GET(
  _request: Request,
  context: RouteContext<"/api/schedule/[division]">,
) {
  await connection();
  const { division } = await context.params;
  const headers = { "Cache-Control": "no-store" };
  if (!isDivision(division))
    return Response.json(
      { error: "Unknown division" },
      { status: 404, headers },
    );
  try {
    return Response.json(await getDivision(division), { headers });
  } catch {
    return Response.json(
      { error: "Schedule temporarily unavailable" },
      { status: 503, headers },
    );
  }
}

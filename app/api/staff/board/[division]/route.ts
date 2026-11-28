import { connection } from "next/server";
import { getCommittedDivision } from "../../../../../lib/public-schedule";
import { isDivision } from "../../../../../lib/schedule";
import { staffUser } from "../../../../../lib/staff";

const headers = { "Cache-Control": "no-store" };
export async function GET(
  _request: Request,
  context: RouteContext<"/api/staff/board/[division]">,
) {
  await connection();
  const { division } = await context.params;
  if (!isDivision(division))
    return new Response(null, { status: 404, headers });
  try {
    if (!(await staffUser()))
      return new Response(null, { status: 401, headers });
    return Response.json(await getCommittedDivision(division), { headers });
  } catch {
    return Response.json(
      { error: "Staff schedule unavailable." },
      { status: 503, headers },
    );
  }
}

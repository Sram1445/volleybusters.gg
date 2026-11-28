import { createHash, timingSafeEqual } from "node:crypto";
import { revalidateTag } from "next/cache";
import { divisionTag } from "../../../../lib/public-schedule";
import { isDivision } from "../../../../lib/schedule";

const digest = (s: string) => createHash("sha256").update(s).digest();
export async function POST(request: Request) {
  const token = process.env.INVALIDATION_SECRET;
  if (
    !token ||
    !timingSafeEqual(
      digest(request.headers.get("authorization") ?? ""),
      digest("Bearer " + token),
    )
  ) {
    return new Response(null, { status: 403 });
  }
  const body = await request.json().catch(() => null);
  if (!Array.isArray(body?.divisions) || !body.divisions.every(isDivision))
    return new Response(null, { status: 400 });
  for (const division of body.divisions)
    revalidateTag(divisionTag(division), { expire: 0 });
  return new Response(null, { status: 204 });
}

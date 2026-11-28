import { connection } from "next/server";
import {
  endStaffSession,
  sameOrigin,
  staffUser,
  startStaffSession,
} from "../../../../lib/staff";

const headers = { "Cache-Control": "no-store" };
export async function GET() {
  await connection();
  try {
    return Response.json(
      { role: (await staffUser())?.role ?? null },
      { headers },
    );
  } catch {
    return Response.json(
      { error: "Staff sign-in is unavailable." },
      { status: 503, headers },
    );
  }
}

export async function POST(request: Request) {
  if (!sameOrigin(request)) return new Response(null, { status: 403, headers });
  const body = await request.json().catch(() => null);
  const login = typeof body?.login === "string" ? body.login.trim() : "";
  if (
    !login ||
    login.length > 254 ||
    typeof body?.password !== "string" ||
    !body.password ||
    body.password.length > 1024
  ) {
    return Response.json(
      { error: "Enter your login and password." },
      { status: 400, headers },
    );
  }
  try {
    if (await startStaffSession(login, body.password))
      return new Response(null, { status: 204, headers });
    return Response.json(
      { error: "Sign-in failed. Check your credentials and staff access." },
      { status: 401, headers },
    );
  } catch {
    return Response.json(
      { error: "Staff sign-in is unavailable." },
      { status: 503, headers },
    );
  }
}

export async function DELETE(request: Request) {
  if (!sameOrigin(request)) return new Response(null, { status: 403, headers });
  await endStaffSession();
  return new Response(null, { status: 204, headers });
}

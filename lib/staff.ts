import { cookies } from "next/headers";
import { databaseTarget, makePool } from "./database";
import { edition, type Division, type Fixture } from "./schedule";

const cookieName = "mdvt-staff";
let pool: ReturnType<typeof makePool> | undefined;
function staffDatabase() {
  const url = process.env.STAFF_DATABASE_URL;
  if (!url) throw new Error("Staff database is unconfigured");
  return (pool ??= makePool(false, url));
}

export function sameOrigin(request: Request) {
  const url = new URL(request.url);
  const host = request.headers.get("host");
  const expected =
    process.env.STAFF_APP_ORIGIN ||
    (host
      ? `${process.env.VERCEL ? "https:" : url.protocol}//${host}`
      : url.origin);
  return request.headers.get("origin") === expected;
}

async function auth(path: string, options: RequestInit = {}) {
  databaseTarget();
  const url = new URL(process.env.SUPABASE_URL || "");
  const key = process.env.SUPABASE_PUBLISHABLE_KEY;
  if (!key) throw new Error("Supabase Auth is unconfigured");
  const env = process.env.SCHEDULE_ENV;
  if (env === "preview" || env === "production") {
    const ref =
      env === "preview"
        ? process.env.PREVIEW_PROJECT_REF
        : process.env.PRODUCTION_PROJECT_REF;
    if (url.origin !== "https://" + ref + ".supabase.co")
      throw new Error("Incorrect Supabase Auth project");
  } else if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) {
    throw new Error("Use local Supabase Auth in development and tests");
  }
  return fetch(new URL("/auth/v1/" + path, url), {
    ...options,
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(5000),
    headers: {
      apikey: key,
      "Content-Type": "application/json",
      ...options.headers,
    },
  });
}

export async function startStaffSession(login: string, password: string) {
  const email =
    login.toLowerCase() === "referee" ? process.env.REFEREE_AUTH_EMAIL : login;
  if (!email) return false;
  const response = await auth("token?grant_type=password", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
  if ([400, 401, 403].includes(response.status)) return false;
  if (!response.ok) throw new Error("Auth sign-in failed upstream");
  const { access_token, expires_in, user } = await response.json();
  if (!access_token || !user?.id || !(await roleFor(user.id))) return false;
  (await cookies()).set(cookieName, access_token, {
    httpOnly: true,
    sameSite: "strict",
    path: "/",
    secure:
      process.env.VERCEL_ENV === "preview" ||
      process.env.VERCEL_ENV === "production" ||
      process.env.STAFF_APP_ORIGIN?.startsWith("https://"),
    maxAge: expires_in,
  });
  return true;
}

async function roleFor(id: string) {
  const { rows } = await staffDatabase().query(
    "select mdvt.staff_role($1,$2) role",
    [edition, id],
  );
  return rows[0]?.role as "referee" | "admin" | null;
}

export async function staffUser() {
  const token = (await cookies()).get(cookieName)?.value;
  if (!token) return null;
  const response = await auth("user", {
    headers: { Authorization: "Bearer " + token },
  });
  if ([401, 403].includes(response.status)) return null;
  if (!response.ok) throw new Error("Auth verification failed upstream");
  const { id } = await response.json();
  if (typeof id !== "string") return null;
  const role = await roleFor(id);
  return role ? { id: id as string, role } : null;
}

export async function endStaffSession() {
  const jar = await cookies();
  // Only this browser signs out. The account is shared across courts.
  jar.delete(cookieName);
}

export type Confirmation = {
  status: number;
  division?: Division;
  revision?: number;
  score?: Fixture["score"];
  error?: string;
};

export async function confirmLeagueScore(
  id: string,
  input: {
    fixture: string;
    requestId: string;
    teamA: string;
    teamB: string;
    a: number;
    b: number;
  },
): Promise<Confirmation> {
  const { rows } = await staffDatabase().query(
    "select mdvt.confirm_league_score($1,$2,$3,$4,$5,$6,$7,$8) result",
    [
      edition,
      input.fixture,
      id,
      input.requestId,
      input.teamA,
      input.teamB,
      input.a,
      input.b,
    ],
  );
  return rows[0].result;
}

import { cookies } from "next/headers";
import { databaseTarget, makePool } from "./database";
import {
  edition,
  type Division,
  type Fixture,
  type SetScore,
} from "./schedule";

const cookieName = "mdvt-staff";
const refreshCookie = "mdvt-admin-refresh";
let pool: ReturnType<typeof makePool> | undefined;
export function staffDatabase() {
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

type Session = {
  access_token: string;
  refresh_token?: string;
  expires_in: number;
  user?: { id: string };
};
type Role = "referee" | "admin";

async function saveSession(session: Session, role: Role) {
  const jar = await cookies();
  const options = {
    httpOnly: true,
    sameSite: "strict" as const,
    path: "/",
    secure: Boolean(
      process.env.VERCEL ||
      process.env.STAFF_APP_ORIGIN?.startsWith("https://"),
    ),
  };
  jar.set(cookieName, session.access_token, {
    ...options,
    maxAge: session.expires_in,
  });
  if (role === "admin" && session.refresh_token) {
    jar.set(refreshCookie, session.refresh_token, {
      ...options,
      maxAge: 7 * 24 * 3600,
    });
  } else {
    jar.delete(refreshCookie);
  }
}

export async function startStaffSession(login: string, password: string) {
  const alias = login.toLowerCase();
  const email =
    alias === "referee"
      ? process.env.REFEREE_AUTH_EMAIL
      : alias === "admin"
        ? process.env.ADMIN_AUTH_EMAIL
        : login;
  if (!email) return false;
  const response = await auth("token?grant_type=password", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
  if ([400, 401, 403].includes(response.status)) return false;
  if (!response.ok) throw new Error("Auth sign-in failed upstream");
  const session: Session = await response.json();
  if (!session.access_token || !session.user?.id) return false;
  const role = await roleFor(session.user.id);
  if (!role || ((alias === "referee" || alias === "admin") && role !== alias))
    return false;
  await saveSession(session, role);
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
  const jar = await cookies();
  const token = jar.get(cookieName)?.value;
  if (token) {
    const response = await auth("user", {
      headers: { Authorization: "Bearer " + token },
    });
    if (response.ok) {
      const { id } = await response.json();
      const role = typeof id === "string" ? await roleFor(id) : null;
      return role ? { id: id as string, role } : null;
    }
    if (![401, 403].includes(response.status))
      throw new Error("Auth verification failed upstream");
  }
  const refresh = jar.get(refreshCookie)?.value;
  if (!refresh) return null;
  const response = await auth("token?grant_type=refresh_token", {
    method: "POST",
    body: JSON.stringify({ refresh_token: refresh }),
  });
  if ([400, 401, 403].includes(response.status)) return null;
  if (!response.ok) throw new Error("Auth refresh failed upstream");
  const session: Session = await response.json();
  if (
    !session.access_token ||
    !session.user?.id ||
    (await roleFor(session.user.id)) !== "admin"
  )
    return null;
  await saveSession(session, "admin");
  return { id: session.user.id, role: "admin" as const };
}

export async function endStaffSession() {
  const jar = await cookies();
  const token = jar.get(cookieName)?.value;
  jar.delete(cookieName);
  jar.delete(refreshCookie);
  // Local scope leaves other courts signed in to the shared account.
  if (token) {
    await auth("logout?scope=local", {
      method: "POST",
      headers: { Authorization: "Bearer " + token },
    }).catch(() => null);
  }
}

export type Confirmation = {
  status: number;
  division?: Division;
  revision?: number;
  score?: Fixture["score"];
  error?: string;
};

export async function saveMatchScore(
  id: string,
  input: {
    fixture: string;
    requestId: string;
    teamA: string;
    teamB: string;
    sets: SetScore[];
    expected?: number;
    reason?: string;
  },
): Promise<Confirmation> {
  const { rows } = await staffDatabase().query(
    "select mdvt.save_match_score($1,$2,$3,$4,$5,$6,$7,$8,$9) result",
    [
      edition,
      input.fixture,
      id,
      input.requestId,
      input.teamA,
      input.teamB,
      JSON.stringify(input.sets),
      input.expected,
      input.reason,
    ],
  );
  return rows[0].result;
}

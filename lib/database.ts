import pg from "pg";

export function databaseTarget(write = false, connectionString?: string) {
  const env = process.env.SCHEDULE_ENV;
  const raw =
    connectionString ||
    (write && process.env.IMPORT_DATABASE_URL) ||
    process.env.DATABASE_URL;
  if (!raw || !env)
    throw new Error("Set DATABASE_URL and SCHEDULE_ENV for this environment.");
  const url = new URL(raw);
  const local = ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
  if (process.env.VERCEL_ENV === "preview" && env !== "preview")
    throw new Error("Preview requires its own database.");
  if (process.env.VERCEL_ENV === "production" && env !== "production")
    throw new Error("Incorrect production database environment.");
  if (process.env.CI && env !== "test")
    throw new Error("CI requires an isolated test database.");
  if (env === "test" || env === "development") {
    const name = env === "test" ? "mdvt_test" : "mdvt_dev";
    if (!local || url.pathname !== "/" + name)
      throw new Error(`Use a local ${name} database.`);
  } else if (env === "preview" || env === "production") {
    const ref =
      env === "preview"
        ? process.env.PREVIEW_PROJECT_REF
        : process.env.PRODUCTION_PROJECT_REF;
    if (
      !ref ||
      (ref === process.env.PRODUCTION_PROJECT_REF && env === "preview")
    )
      throw new Error(
        "Configure a distinct Supabase project for this environment.",
      );
    const direct = url.hostname === "db." + ref + ".supabase.co";
    const pooled =
      url.hostname.endsWith(".pooler.supabase.com") &&
      url.username.endsWith("." + ref);
    if (
      (!direct && !pooled) ||
      url.searchParams.get("sslmode") !== "verify-full"
    ) {
      throw new Error(
        "Use the configured Supabase project with sslmode=verify-full.",
      );
    }
  } else throw new Error("Unknown SCHEDULE_ENV.");
  return {
    connectionString: raw,
    namespace: [env, url.host, url.pathname, url.username].join("/"),
  };
}

export function makePool(write = false, connectionString?: string) {
  return new pg.Pool({
    connectionString: databaseTarget(write, connectionString).connectionString,
    max: write ? 1 : 3,
    connectionTimeoutMillis: 5000,
    idleTimeoutMillis: 10000,
  });
}

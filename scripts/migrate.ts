import { readFile, readdir } from "node:fs/promises";
import { createHash } from "node:crypto";
import { makePool } from "../lib/database";

const db = makePool(true);
const client = await db.connect();
try {
  await client.query("begin");
  await client.query(
    "select pg_advisory_xact_lock(hashtext('mdvt migrations'))",
  );
  await client.query("create schema if not exists mdvt_meta");
  await client.query(
    "create table if not exists mdvt_meta.migrations (name text primary key, checksum text not null)",
  );
  const dir = new URL("../supabase/migrations/", import.meta.url);
  for (const name of (await readdir(dir))
    .filter((name) => name.endsWith(".sql"))
    .sort()) {
    const sql = await readFile(new URL(name, dir), "utf8");
    const checksum = createHash("sha256").update(sql).digest("hex");
    const applied = await client.query(
      "select checksum from mdvt_meta.migrations where name=$1",
      [name],
    );
    if (applied.rows[0]?.checksum === checksum) continue;
    if (applied.rowCount)
      throw new Error("Previously applied migration changed: " + name);
    await client.query(sql);
    await client.query("insert into mdvt_meta.migrations values ($1,$2)", [
      name,
      checksum,
    ]);
    console.log("Applied", name);
  }
  await client.query("commit");
} catch (error) {
  await client.query("rollback");
  throw error;
} finally {
  client.release();
  await db.end();
}

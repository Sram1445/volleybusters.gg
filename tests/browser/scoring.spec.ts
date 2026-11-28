import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { makePool } from "../../lib/database";

test("a referee reviews and publishes a score while a player sees it on the next poll", async ({
  page,
  browser,
  request,
}, info) => {
  test.skip(
    info.project.name !== "desktop",
    "One isolated scoring workflow shares this test database",
  );
  const actor = randomUUID();
  const token = randomUUID();
  const admin = randomUUID(),
    adminToken = randomUUID(),
    refreshToken = randomUUID();
  const auth = createServer(async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    if (
      req.url === "/auth/v1/token?grant_type=password" &&
      req.method === "POST"
    ) {
      let raw = "";
      for await (const chunk of req) raw += chunk;
      const { email, password } = JSON.parse(raw);
      if (email === "admin@mdvt.test" && password === "admin-test-password") {
        res.end(
          JSON.stringify({
            access_token: adminToken,
            refresh_token: refreshToken,
            expires_in: 3600,
            user: { id: admin },
          }),
        );
        return;
      }
      if (
        email === "referee@mdvt.test" &&
        password === "referee-test-password"
      ) {
        res.end(
          JSON.stringify({
            access_token: token,
            expires_in: 3600,
            user: { id: actor },
          }),
        );
        return;
      }
    }
    if (req.url === "/auth/v1/token?grant_type=refresh_token") {
      let raw = "";
      for await (const chunk of req) raw += chunk;
      if (JSON.parse(raw).refresh_token === refreshToken) {
        res.end(
          JSON.stringify({
            access_token: adminToken,
            refresh_token: refreshToken,
            expires_in: 3600,
            user: { id: admin },
          }),
        );
        return;
      }
    }
    if (
      req.url === "/auth/v1/user" &&
      req.headers.authorization === "Bearer " + adminToken
    ) {
      res.end(JSON.stringify({ id: admin }));
      return;
    }
    if (
      req.url === "/auth/v1/user" &&
      req.headers.authorization === "Bearer " + token
    ) {
      res.end(JSON.stringify({ id: actor }));
      return;
    }
    res.statusCode = 401;
    res.end("{}");
  });
  await new Promise<void>((resolve, reject) =>
    auth.once("error", reject).listen(3138, "127.0.0.1", resolve),
  );
  const pool = makePool();
  const viewer = await browser.newPage();
  try {
    await pool.query(
      "insert into mdvt.staff_grant values ('mdvt-2026',$1,'referee'),('mdvt-2026',$2,'admin')",
      [actor, admin],
    );
    await pool.query(
      "update mdvt.league_rule set cap_confirmed=true where edition='mdvt-2026' and division='Silver'",
    );
    const unauth = await request.post("/api/staff/score", {
      headers: { Origin: "http://127.0.0.1:3137" },
    });
    expect(unauth.status()).toBe(401);
    const crossOrigin = await request.post("/api/staff/session", {
      headers: { Origin: "https://example.test" },
    });
    expect(crossOrigin.status()).toBe(403);
    await viewer.clock.install();
    await viewer.goto("http://127.0.0.1:3137/?division=Silver&view=standings");
    await expect(
      viewer.getByText("No confirmed league scores yet."),
    ).toBeVisible();

    await page.goto("/staff");
    await page.getByLabel("Username or admin email").fill("referee");
    await page.getByLabel("Password").fill("referee-test-password");
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.getByRole("combobox", { name: "Match" }).selectOption("C01-R01");
    await page.getByRole("spinbutton", { name: "Volleybusters" }).fill("25");
    await page.getByRole("spinbutton", { name: "MN Goats" }).fill("11");
    await page.getByRole("button", { name: "Review score" }).click();
    await expect(
      page.getByRole("heading", { name: "Review final score" }),
    ).toBeVisible();
    if (process.env.CAPTURE_SCORING_REVIEW === "1") {
      await mkdir("docs/review", { recursive: true });
      await page.screenshot({ path: "docs/review/scoring.png" });
    }
    await page.getByRole("button", { name: "Confirm and lock" }).click();
    await expect(page).toHaveURL(/\/staff\/confirmation\/Silver\/C01-R01$/);
    await expect(
      page.getByRole("heading", { name: "Score confirmed" }),
    ).toBeVisible();
    await expect(
      page.getByText("Volleybusters won. The official score is locked."),
    ).toBeVisible();
    await page.reload();
    await expect(
      page.getByRole("heading", { name: "Score confirmed" }),
    ).toBeVisible();
    if (process.env.CAPTURE_SCORING_REVIEW === "1") {
      await page.screenshot({ path: "docs/review/confirmation.png" });
    }
    await page.getByRole("link", { name: "Go back to home" }).click();
    await expect(
      page.getByRole("heading", { name: "Match schedule." }),
    ).toBeVisible();
    await expect(page).toHaveURL("http://127.0.0.1:3137/");
    await page.getByRole("link", { name: "Staff sign-in" }).click();
    await expect(
      page.getByRole("button", { name: "Sign in", exact: true }),
    ).toBeVisible();
    await page.getByLabel("Username or admin email").fill("referee");
    await page.getByLabel("Password").fill("referee-test-password");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.getByText("Signed in as referee")).toBeVisible();
    await viewer.clock.fastForward(10_000);
    await expect(
      viewer.getByRole("row", { name: /1 Volleybusters 1 1 0 25 11 2.273 1/ }),
    ).toBeVisible();
    if (process.env.CAPTURE_SCORING_REVIEW === "1") {
      await viewer.screenshot({ path: "docs/review/standings.png" });
    }
    await viewer.getByRole("link", { name: "Schedule", exact: true }).click();
    await expect(
      viewer.getByText("Final 25–11 · Volleybusters won"),
    ).toBeVisible();
    await viewer.getByRole("link", { name: "MDVT home" }).click();
    await expect(viewer).toHaveURL("http://127.0.0.1:3137/");
    await page.getByRole("button", { name: "Sign out" }).click();
    await page.getByRole("link", { name: "Staff sign-in" }).click();
    await page.getByLabel("Username or admin email").fill("admin@mdvt.test");
    await page.getByLabel("Password").fill("admin-test-password");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.getByText("Signed in as admin")).toBeVisible();
    await page.context().clearCookies({ name: "mdvt-staff" });
    await page.reload();
    await expect(page.getByText("Signed in as admin")).toBeVisible();
    await page
      .getByRole("combobox", { name: "Match", exact: true })
      .selectOption("C01-R01");
    await page.getByRole("spinbutton", { name: "MN Goats" }).fill("13");
    await page
      .getByRole("textbox", { name: "Reason for correction" })
      .fill("Verified score sheet");
    await page.getByRole("button", { name: "Review correction" }).click();
    if (process.env.CAPTURE_SCORING_REVIEW === "1") {
      await page.screenshot({ path: "docs/review/admin-correction.png" });
    }
    await page.getByRole("button", { name: "Save correction" }).click();
    await expect(page.getByText("Correction saved.")).toBeVisible();
    await expect(page.getByText("Signed in as admin")).toBeVisible();
    await expect(page).toHaveURL("http://127.0.0.1:3137/staff");
    await pool.query(
      "update mdvt.league_rule set cap_confirmed=true where edition='mdvt-2026' and division='Gold'",
    );
    const gold = await pool.query(
      "select key,side_a,side_b from mdvt.fixture where edition='mdvt-2026' and division='Gold' and round='League'",
    );
    for (const fixture of gold.rows) {
      const { rows } = await pool.query(
        "select mdvt.save_match_score('mdvt-2026',$1,$2,$3,$4,$5,$6,null,null) result",
        [
          fixture.key,
          admin,
          randomUUID(),
          fixture.side_a,
          fixture.side_b,
          JSON.stringify([{ a: 25, b: 13 }]),
        ],
      );
      expect(rows[0].result.status).toBe(200);
    }
    await page
      .getByRole("combobox", { name: "Division", exact: true })
      .selectOption("Gold");
    await page
      .getByRole("button", { name: "Publish knockout pairings" })
      .click();
    await expect(
      page.getByText("Gold knockout pairings are published."),
    ).toBeVisible();
    await viewer.goto("http://127.0.0.1:3137/?division=Gold&view=knockouts");
    await expect(
      viewer.getByText("Pairings published.", { exact: true }),
    ).toBeVisible();
    await expect(viewer.getByText("G4", { exact: true })).toHaveCount(0);
  } finally {
    await viewer.close();
    await pool.query(
      "delete from mdvt.bracket_publication where published_by=$1",
      [admin],
    );
    await pool.query(
      "delete from mdvt.score_operation where actor in ($1,$2)",
      [actor, admin],
    );
    await pool.query(
      "delete from mdvt.league_result where confirmed_by in ($1,$2)",
      [actor, admin],
    );
    await pool.query("delete from mdvt.staff_grant where user_id in ($1,$2)", [
      actor,
      admin,
    ]);
    await pool.query(
      "update mdvt.league_rule set cap_confirmed=false where edition='mdvt-2026' and division in ('Silver','Gold')",
    );
    await pool.end();
    await new Promise<void>((resolve) => auth.close(() => resolve()));
  }
});

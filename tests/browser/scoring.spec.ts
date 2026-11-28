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
  const auth = createServer(async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    if (
      req.url === "/auth/v1/token?grant_type=password" &&
      req.method === "POST"
    ) {
      let raw = "";
      for await (const chunk of req) raw += chunk;
      const { email, password } = JSON.parse(raw);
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
      "insert into mdvt.staff_grant values ('mdvt-2026',$1,'referee')",
      [actor],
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
    await page
      .getByRole("combobox", { name: "League match" })
      .selectOption("C01-R01");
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
    await expect(new URL(page.url()).pathname).toBe("/");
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
  } finally {
    await viewer.close();
    await pool.query("delete from mdvt.league_result where confirmed_by=$1", [
      actor,
    ]);
    await pool.query("delete from mdvt.staff_grant where user_id=$1", [actor]);
    await pool.query(
      "update mdvt.league_rule set cap_confirmed=false where edition='mdvt-2026' and division='Silver'",
    );
    await pool.end();
    await new Promise<void>((resolve) => auth.close(() => resolve()));
  }
});

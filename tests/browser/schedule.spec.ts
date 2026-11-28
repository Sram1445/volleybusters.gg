import { expect, test } from "@playwright/test";
import { mkdir } from "node:fs/promises";

test("shows the full division standings and bracket independently of the court filter", async ({
  page,
}, info) => {
  await page.goto("/?division=Women&court=1");
  await page.getByRole("link", { name: "League standings" }).click();
  await expect(
    page.getByRole("heading", { name: "League standings" }),
  ).toBeVisible();
  await expect(page.getByRole("rowheader")).toHaveCount(5);
  await expect(page.getByText("No confirmed league scores yet.")).toBeVisible();
  await page.getByRole("link", { name: "Knockout bracket" }).click();
  await expect(
    page.getByRole("heading", { name: "Knockout bracket" }),
  ).toBeVisible();
  const bracket = page.getByRole("region", {
    name: "Knockout bracket",
    exact: true,
  });
  await expect(bracket.getByRole("listitem")).toHaveCount(4);
  await expect(bracket.locator(".bracket-lines path")).toHaveCount(3);
  await page.getByRole("link", { name: "Silver", exact: true }).click();
  await expect(bracket.getByRole("listitem")).toHaveCount(7);
  await expect(bracket.getByText("Winner S022", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Beginner", exact: true }).click();
  await expect(
    bracket
      .getByRole("region", { name: "Additional playoffs" })
      .getByRole("listitem"),
  ).toHaveCount(3);
  await expect(
    bracket.getByText("To be announced", { exact: true }),
  ).toHaveCount(6);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  if (process.env.CAPTURE_SCORING_REVIEW === "1") {
    await page.getByRole("link", { name: "Gold", exact: true }).click();
    await expect(bracket.locator(".bracket-lines path")).toHaveCount(3);
    await mkdir("docs/review", { recursive: true });
    await page.screenshot({
      path: "docs/review/connected-bracket-" + info.project.name + ".png",
    });
  }
});

test("shows chronological division and court fixtures, duties and playoff placeholders", async ({
  page,
}, info) => {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Silver division" }),
  ).toBeVisible();
  const rows = page.locator(".matches tbody tr");
  await expect(rows).toHaveCount(23);
  await expect(rows.first()).toContainText("8:30 AM");
  await expect(rows.first()).toContainText("Jump Up High");
  await expect(page.getByText("Winner S022", { exact: true })).toBeVisible();
  await page
    .getByRole("combobox", { name: "Court", exact: true })
    .selectOption("1");
  await expect(rows).toHaveCount(12);
  await page.getByRole("link", { name: "Women", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "No matches on Court 1" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Show all courts" }).click();
  await expect(rows).toHaveCount(14);
  await page
    .getByRole("combobox", { name: "Court", exact: true })
    .selectOption("9");
  await expect(rows).toHaveCount(4);
  await expect(rows.first()).toContainText("10:30 AM");
  await expect(rows.last()).toContainText("Thunderbirdz");
  await expect(
    page.getByText("Court 9 reconstruction", { exact: true }),
  ).toHaveCount(4);
  await expect(rows.first()).toContainText("Unknown");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  if (process.env.CAPTURE_REVIEW === "1") {
    if (info.project.name === "desktop") await page.goto("/");
    await page.evaluate(() => document.fonts.ready.then(() => true));
    await mkdir("docs/review", { recursive: true });
    await page.screenshot({
      path: "docs/review/" + info.project.name + ".png",
    });
  }
});

test("pauses polling when hidden and keeps the last schedule on a failed refresh", async ({
  page,
}) => {
  let reads = 0;
  await page.clock.install();
  await page.route("**/api/schedule/Silver", async (route) => {
    reads++;
    if (reads === 1) await route.fulfill({ status: 503, body: "Unavailable" });
    else await route.continue();
  });
  await page.goto("/");
  await expect(page.locator(".matches tbody tr")).toHaveCount(23);
  await page
    .getByRole("combobox", { name: "Court", exact: true })
    .selectOption("1");
  await page.clock.fastForward(10_000);
  await expect(page.getByRole("status")).toContainText("last checked");
  await expect(page.locator(".matches tbody tr")).toHaveCount(12);
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", {
      configurable: true,
      value: true,
    });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await page.clock.fastForward(30_000);
  expect(reads).toBe(1);
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", {
      configurable: true,
      value: false,
    });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(page.getByRole("status")).toHaveCount(0);
  expect(reads).toBe(2);
});

test("rejects unknown divisions, public modifications and unauthorized invalidation", async ({
  request,
}) => {
  expect((await request.get("/api/schedule/Other")).status()).toBe(404);
  expect((await request.post("/api/schedule/Gold")).status()).toBe(405);
  expect((await request.post("/api/internal/invalidate")).status()).toBe(403);
  const response = await request.get("/api/schedule/Gold");
  expect(response.headers()["cache-control"]).toContain("no-store");
  expect((await response.json()).fixtures).toHaveLength(14);
});

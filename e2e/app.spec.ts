import { expect, test, type Page } from "@playwright/test";

/** Share of pixels in the spectrogram canvas that are clearly brighter than the background. */
async function litFraction(page: Page): Promise<number> {
  return page.evaluate(() => {
    const canvas = document.getElementById("spectrogram") as HTMLCanvasElement;
    const copy = document.createElement("canvas");
    copy.width = canvas.width;
    copy.height = canvas.height;
    const ctx = copy.getContext("2d")!;
    ctx.drawImage(canvas, 0, 0);
    const { data } = ctx.getImageData(0, 0, copy.width, copy.height);
    let lit = 0;
    for (let i = 0; i < data.length; i += 4) if (data[i]! + data[i + 1]! + data[i + 2]! > 120) lit++;
    return lit / (data.length / 4);
  });
}

async function record(page: Page, milliseconds: number): Promise<void> {
  await page.getByRole("button", { name: "Record" }).click();
  await expect(page.locator("#record")).toHaveText("Stop");
  await expect(page.locator("#view-title")).toContainText("Recording");
  await page.waitForTimeout(milliseconds);
  expect(await litFraction(page)).toBeGreaterThan(0.001);
  await page.locator("#record").click();
  await expect(page.locator("#view-title")).toContainText(" s");
}

test.beforeEach(async ({ page }) => {
  page.on("pageerror", (error) => {
    throw error;
  });
  await page.goto("./");
});

test("is an installable PWA", async ({ page }) => {
  await expect(page).toHaveTitle("Spectrogram");
  const manifestHref = await page.locator('link[rel="manifest"]').getAttribute("href");
  expect(manifestHref).not.toBeNull();
  const manifest = await (await page.request.get(new URL(manifestHref!, page.url()).href)).json();
  expect(manifest.display).toBe("standalone");
  expect(manifest.icons.length).toBeGreaterThanOrEqual(2);
  const appleIcon = await page.locator('link[rel="apple-touch-icon"]').getAttribute("href");
  expect((await page.request.get(new URL(appleIcon!, page.url()).href)).ok()).toBe(true);
  await expect.poll(() => page.evaluate(async () => Boolean(await navigator.serviceWorker.getRegistration()))).toBe(true);
});

test("records with a live spectrogram, saves, and replays", async ({ page }) => {
  await expect(page.locator("#placeholder")).toBeVisible();
  await expect(page.locator("#empty-list")).toBeVisible();

  await record(page, 2000);

  await expect(page.locator(".recording-open")).toHaveCount(1);
  await expect(page.locator(".recording-open.selected")).toHaveCount(1);
  await expect(page.locator("#axis-info")).toContainText("showing 0 Hz to 20 kHz");
  expect(await litFraction(page)).toBeGreaterThan(0.001);

  await page.getByRole("button", { name: "Play" }).click();
  await expect(page.locator("#play")).toHaveText("Stop");
  await expect(page.locator("#play")).toHaveText("Play", { timeout: 10_000 });

  await page.reload();
  await expect(page.locator(".recording-open")).toHaveCount(1);
  await page.locator(".recording-open").click();
  await expect(page.locator("#view-title")).toContainText(" s");
  expect(await litFraction(page)).toBeGreaterThan(0.001);

  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Delete recording" }).click();
  await expect(page.locator(".recording-open")).toHaveCount(0);
  await expect(page.locator("#placeholder")).toBeVisible();
  await expect(page.locator("#error")).toBeHidden();
});

test("switches between linear and log scale and remembers it", async ({ page }) => {
  await record(page, 1000);
  await page.locator("#scale").click();
  await expect(page.locator("#scale")).toHaveText("Log");
  await expect(page.locator("#axis-info")).toContainText("showing 20 Hz to 20 kHz");
  await page.reload();
  await expect(page.locator("#scale")).toHaveText("Log");
  await page.locator("#scale").click();
  await expect(page.locator("#scale")).toHaveText("Linear");
});

test("fits the screen without sideways scrolling", async ({ page }) => {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await page.screenshot({ path: `test-results/home-${test.info().project.name}.png`, fullPage: true });
});

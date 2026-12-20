import { expect, test, type Page } from "@playwright/test";
import { displayMaxFrequency, formatHz } from "../src/render/scale";

/** The browser's audio sample rate: CI machines use 44.1 or 48 kHz. */
async function deviceRate(page: Page): Promise<number> {
  return page.evaluate(() => new AudioContext().sampleRate);
}

/** Waits until a saved recording is drawn: its title is shown and analysis has finished. */
async function expectSavedDrawn(page: Page): Promise<void> {
  await expect(page.locator("#view-title")).toContainText(" s");
  await expect(page.locator("#busy")).toBeHidden();
  await expect.poll(() => litFraction(page)).toBeGreaterThan(0.001);
}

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
  await page.getByRole("button", { name: "Start recording" }).click();
  await expect(page.locator("#status-chip")).toHaveAttribute("data-tone", "recording");
  await page.waitForTimeout(milliseconds);
  await expect.poll(() => litFraction(page)).toBeGreaterThan(0.001);
  await page.getByRole("button", { name: "Stop recording" }).click();
  await expect(page.locator("#toast")).toHaveText("Saved on this phone");
  await expectSavedDrawn(page);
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
  await expect(page.getByRole("button", { name: "Play" })).toBeDisabled();

  await record(page, 2000);

  await expect(page.locator(".row-button")).toHaveCount(1);
  await expect(page.locator('.row-button[aria-current="true"]')).toHaveCount(1);
  await expect(page.locator("#readout")).toContainText("0 to 20 kHz");

  await page.getByRole("button", { name: "Play" }).click();
  await expect(page.locator("#status-chip")).toHaveText("Playing");
  await expect(page.locator("#status-chip")).toHaveText("Ready", { timeout: 10_000 });

  await page.reload();
  await expect(page.locator(".row-button")).toHaveCount(1);
  await page.locator(".row-button").click();
  await expectSavedDrawn(page);

  await page.locator(".delete-button").click();
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Delete recording" }).click();
  await expect(page.locator(".row-button")).toHaveCount(0);
  await expect(page.locator("#placeholder")).toBeVisible();
  await expect(page.locator("#toast")).not.toHaveAttribute("data-tone", "error");
});

test("settings change the analysis and are remembered", async ({ page }) => {
  const rate = await deviceRate(page);
  await record(page, 1500);
  await page.getByRole("button", { name: "Settings" }).click();
  const sheet = page.getByRole("region", { name: "Spectrogram settings" });
  await expect(sheet).toBeVisible();
  await expect(page.locator("#view")).toBeInViewport();
  await expect(sheet.getByRole("button", { name: "Balanced" })).toHaveAttribute("aria-pressed", "true");

  await sheet.getByRole("button", { name: "Sharp pitch" }).click();
  await expect(sheet.getByRole("button", { name: "Sharp pitch" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#readout")).toContainText(`${formatHz(rate / 8192)} steps`);
  await expect(page.locator("#busy")).toBeHidden();

  await sheet.getByLabel("Sample rate").selectOption("2");
  await expect(page.locator("#readout")).toContainText(
    `${formatHz(rate / 2)} · 0 to ${formatHz(displayMaxFrequency(rate / 2))} · ${formatHz(rate / 2 / 8192)} steps`,
  );

  await sheet.getByLabel("Brightness").fill("20");
  await expect(sheet.locator("#brightness-value")).toHaveText("+20 dB");
  await sheet.getByLabel("Contrast").fill("120");
  await expect(sheet.locator("#contrast-value")).toHaveText("50 dB span");
  await page.screenshot({ path: `test-results/settings-${test.info().project.name}.png` });

  await sheet.getByRole("button", { name: "Done" }).click();
  await expect(sheet).toBeHidden();
  await expect.poll(() => litFraction(page)).toBeGreaterThan(0.001);

  await page.reload();
  await page.getByRole("button", { name: "Settings" }).click();
  await expect(page.getByRole("button", { name: "Sharp pitch" })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Reset to defaults" }).click();
  await expect(page.getByRole("button", { name: "Balanced" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#readout")).toContainText(`${formatHz(rate)} · 0 to 20 kHz · ${formatHz(rate / 2048)} steps`);
});

test("changing settings while recording keeps the live view going", async ({ page }) => {
  await page.getByRole("button", { name: "Start recording" }).click();
  await expect(page.locator("#status-chip")).toHaveAttribute("data-tone", "recording");
  const meter = page.locator("#live-meter");
  await expect(meter).toBeVisible();
  await expect(page.locator("#meter-text")).toContainText(/Peak -?\d+ dBFS · RMS -?\d+ dBFS/);
  await expect(page.locator("#meter-dominant")).toContainText("Strongest:");
  await expect(page.getByRole("meter", { name: "Recording level in dBFS" })).toBeVisible();
  await page.getByRole("button", { name: "Settings" }).click();
  await page.getByRole("button", { name: "Sharp timing" }).click();
  await page.getByRole("button", { name: "Done" }).click();
  await page.waitForTimeout(1000);
  await expect.poll(() => litFraction(page)).toBeGreaterThan(0.001);
  await page.getByRole("button", { name: "Stop recording" }).click();
  await expect(page.locator("#toast")).toHaveText("Saved on this phone");
  await expect(meter).toBeHidden();
});

test("zooms the frequency range with buttons, the mouse wheel, dragging and double-tap", async ({ page }) => {
  await record(page, 1200);
  const view = page.locator("#view");
  const readout = page.locator("#readout");

  await page.getByRole("button", { name: "Show 0 to 4 kHz" }).click();
  await expect(readout).toContainText("0 to 4 kHz");
  await expect(page.getByRole("button", { name: "Show 0 to 4 kHz" })).toHaveAttribute("aria-pressed", "true");

  await page.getByRole("button", { name: "Show 0 to 1 kHz" }).click();
  await expect(readout).toContainText("0 to 1 kHz");
  await expect(page.locator("#zoom-hint")).toBeVisible();

  const box = (await view.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height * 0.9, { steps: 5 });
  await page.mouse.up();
  await expect(readout).not.toContainText("0 to 1 kHz");
  await expect(page.getByRole("button", { name: "Show 0 to 1 kHz" })).toHaveAttribute("aria-pressed", "false");

  await page.getByRole("button", { name: "Show the full frequency range" }).click();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height * 0.8);
  await page.mouse.wheel(0, -400);
  await expect(page.getByRole("button", { name: "Show the full frequency range" })).toHaveAttribute("aria-pressed", "false");

  await page.reload();
  await expect(page.getByRole("button", { name: "Show the full frequency range" })).toHaveAttribute("aria-pressed", "false");
  await view.dblclick({ position: { x: box.width / 2, y: box.height / 2 } });
  await expect(page.getByRole("button", { name: "Show the full frequency range" })).toHaveAttribute("aria-pressed", "true");
});

test("shows saved recordings at full time detail and scrolls through them", async ({ page }) => {
  await record(page, 2500);
  const timeReadout = page.locator("#time-readout");
  await expect(timeReadout).toBeVisible();
  await expect(timeReadout).toHaveText(/^0s to [\d.]+s of [\d.]+s/);
  const initial = await timeReadout.textContent();

  const box = (await page.locator("#view").boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.keyboard.down("Control");
  await page.mouse.wheel(0, -600);
  await page.mouse.wheel(0, -600);
  await page.keyboard.up("Control");
  await expect(timeReadout).not.toHaveText(initial!);
  const zoomedIn = await timeReadout.textContent();

  // Drag towards whichever end of the recording still has room to scroll.
  const atStart = zoomedIn!.startsWith("0s ");
  const [from, to] = atStart ? [0.8, 0.2] : [0.2, 0.8];
  await page.mouse.move(box.x + box.width * from, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * to, box.y + box.height / 2, { steps: 5 });
  await page.mouse.up();
  await expect(timeReadout).not.toHaveText(zoomedIn!);
  await expect.poll(() => litFraction(page)).toBeGreaterThan(0.001);

  await page.locator("#view").dblclick({ position: { x: box.width / 2, y: box.height / 2 } });
  await expect(timeReadout).toHaveText(initial!);
});

test("shares a recording's audio and its spectrogram image", async ({ page }) => {
  await record(page, 1200);
  const [audio] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Share audio" }).click()]);
  expect(audio.suggestedFilename()).toMatch(/^Spectrogram \d{4}-\d\d-\d\d \d\d-\d\d-\d\d\.wav$/);
  expect(await audio.failure()).toBeNull();

  const [image] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Share image" }).click()]);
  expect(image.suggestedFilename()).toMatch(/\.png$/);
  expect(await image.failure()).toBeNull();
  await expect(page.locator("#toast")).not.toHaveAttribute("data-tone", "error");
});

test("imports audio files and analyses them", async ({ page }) => {
  await page.locator("#import-file").setInputFiles("e2e/fixtures/tone-1khz.wav");
  await expect(page.locator("#toast")).toHaveText("Imported");
  await expect(page.locator("#view-title")).toHaveText("tone-1khz · 1.5 s");
  await expect(page.locator(".row-button")).toHaveCount(1);
  await expect(page.locator(".row-button")).toContainText("tone-1khz");
  await expectSavedDrawn(page);

  const [audio] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Share audio" }).click()]);
  expect(audio.suggestedFilename()).toBe("tone-1khz.wav");

  await page.locator("#import-file").setInputFiles("e2e/fixtures/not-audio.wav");
  await expect(page.locator("#toast")).toContainText("could not be read as audio");
  await expect(page.locator(".row-button")).toHaveCount(1);
});

test("measures frequency, note and level where you tap", async ({ page }) => {
  await page.locator("#import-file").setInputFiles("e2e/fixtures/tone-1khz.wav");
  await expectSavedDrawn(page);
  await page.getByRole("button", { name: "Show 0 to 4 kHz" }).click();
  const view = page.locator("#view");
  const box = (await view.boundingBox())!;
  // 1 kHz sits a quarter of the way up a 0 to 4 kHz view; at 50 columns a second,
  // 35 px from the left is 0.7 s into the 1.5 s file.
  await view.click({ position: { x: 35, y: box.height * 0.75 } });
  const card = page.locator("#cursor-card");
  await expect(card).toBeVisible();
  await expect(card).toContainText(/(9\d\d|1,0\d\d) Hz/);
  await expect(card).toContainText("B5");
  const level = Number((await page.locator("#cursor-text").textContent())!.match(/(-?\d+) dBFS/)![1]);
  expect(level).toBeGreaterThan(-20);

  await page.getByRole("button", { name: "Remove the measuring cursor" }).click();
  await expect(card).toBeHidden();
});

test("selects a time and frequency box, shows its statistics, loops and exports it", async ({ page }) => {
  await page.locator("#import-file").setInputFiles("e2e/fixtures/tone-1khz.wav");
  await expectSavedDrawn(page);
  await page.getByRole("button", { name: "Show 0 to 4 kHz" }).click();
  await page.getByRole("button", { name: "Select" }).click();
  await expect(page.getByRole("button", { name: "Select" })).toHaveAttribute("aria-pressed", "true");

  // On a phone the action row wraps, so tapping Select can scroll the spectrogram partly off screen.
  await page.locator("#view").scrollIntoViewIfNeeded();
  const box = (await page.locator("#view").boundingBox())!;
  // From 0.2 s to 1.2 s (10 to 60 px at 50 columns a second), and from 500 Hz to 2 kHz.
  await page.mouse.move(box.x + 10, box.y + box.height * (1 - 2000 / 4000));
  await page.mouse.down();
  await page.mouse.move(box.x + 60, box.y + box.height * (1 - 500 / 4000), { steps: 6 });
  await page.mouse.up();

  const panel = page.locator("#selection-panel");
  await expect(panel).toBeVisible();
  await expect(page.locator("#selection-stats")).toContainText(/Peak (9\d\d|1,0\d\d) Hz \(B5/);
  await expect(page.getByRole("button", { name: "Export clip" })).toBeEnabled();

  await page.getByRole("button", { name: "Loop play" }).click();
  await expect(page.getByRole("button", { name: "Stop loop" })).toBeVisible();
  await page.getByRole("button", { name: "Stop loop" }).click();

  const [clip] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Export clip" }).click()]);
  expect(clip.suggestedFilename()).toMatch(/^tone-1khz .*\.wav$/);

  await page.getByRole("button", { name: "Clear" }).click();
  await expect(panel).toBeHidden();
});

test("toggles the piano-note grid and remembers it", async ({ page }) => {
  const notes = page.getByRole("button", { name: "Show piano-note grid" });
  await expect(notes).toHaveAttribute("aria-pressed", "false");
  await notes.click();
  await expect(notes).toHaveAttribute("aria-pressed", "true");
  await page.reload();
  await expect(page.getByRole("button", { name: "Show piano-note grid" })).toHaveAttribute("aria-pressed", "true");
});

test("organises the library: rename, notes, tags, favorites, search and export all", async ({ page }) => {
  await page.locator("#import-file").setInputFiles(["e2e/fixtures/tone-1khz.wav"]);
  await expect(page.locator(".row-button")).toHaveCount(1);
  await record(page, 800);
  await expect(page.locator(".row-button")).toHaveCount(2);
  await expect(page.locator("#storage-usage")).toContainText(/2 recordings · .+ used of/);

  await page.getByRole("button", { name: "Edit details of tone-1khz" }).click();
  const dialog = page.getByRole("dialog", { name: "Recording details" });
  await dialog.getByLabel("Name").fill("Test tone");
  await dialog.getByLabel("Notes").fill("A steady sine for checking the analysis");
  await dialog.getByLabel("Tags (separated by commas)").fill("reference, sine, reference");
  await dialog.getByLabel("Favorite").check();
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.locator(".row-button").filter({ hasText: "Test tone" })).toContainText("#reference #sine");

  await page.getByRole("button", { name: "★ Favorites" }).click();
  await expect(page.locator(".row-button")).toHaveCount(1);
  await page.getByRole("button", { name: "★ Favorites" }).click();
  await page.getByLabel("Search recordings").fill("steady");
  await expect(page.locator(".row-button")).toHaveCount(1);
  await page.getByLabel("Search recordings").fill("nothing like this");
  await expect(page.locator("#empty-list")).toHaveText("No recordings match.");
  await page.getByLabel("Search recordings").fill("");

  await page.getByRole("button", { name: "Export all" }).click();
  await expect(page.getByRole("button", { name: "Share 3 files" })).toBeVisible();
  const downloads: string[] = [];
  page.on("download", (download) => downloads.push(download.suggestedFilename()));
  await page.getByRole("button", { name: "Share 3 files" }).click();
  await expect.poll(() => downloads.length).toBe(3);
  expect(downloads).toContain("Test tone.wav");
  expect(downloads).toContain("Spectrogram library.json");

  await page.reload();
  await expect(page.locator(".star-button[aria-pressed=\"true\"]")).toHaveCount(1);
});

test("adds, labels, plays from and removes markers", async ({ page }) => {
  await page.getByRole("button", { name: "Start recording" }).click();
  await expect(page.locator("#status-chip")).toHaveAttribute("data-tone", "recording");
  await page.waitForTimeout(600);
  await page.getByRole("button", { name: "Add a marker now" }).click();
  await expect(page.locator("#toast")).toContainText("Marked 0:00");
  await page.waitForTimeout(800);
  await page.getByRole("button", { name: "Stop recording" }).click();
  await expectSavedDrawn(page);
  await expect(page.locator("#marker-list li")).toHaveCount(1);

  await page.getByRole("button", { name: "Add a marker", exact: true }).click();
  await expect(page.locator("#marker-list li")).toHaveCount(2);
  await page.getByLabel("Label for Marker 1").fill("knock");
  await page.getByLabel("Label for Marker 1").press("Enter");
  await expect(page.getByRole("button", { name: "Play from knock" })).toBeVisible();
  await expect(page.locator(".row-tags")).toContainText("2 markers");

  await page.getByRole("button", { name: "Play from knock" }).click();
  await expect(page.locator("#status-chip")).toHaveText("Playing");
  await page.getByRole("button", { name: "Stop", exact: true }).click();

  await page.getByRole("button", { name: "Remove knock" }).click();
  await expect(page.locator("#marker-list li")).toHaveCount(1);
});

test("pins a reference spectrum and compares recordings and live sound with it", async ({ page }) => {
  await page.locator("#import-file").setInputFiles("e2e/fixtures/tone-1khz.wav");
  await expectSavedDrawn(page);
  await page.getByRole("button", { name: "Compare" }).click();
  const summary = page.locator("#compare-summary");
  await expect(summary).toContainText("Visible part in cyan");

  await page.getByRole("button", { name: "Pin as reference" }).click();
  await expect(page.locator("#toast")).toContainText('Pinned "tone-1khz');
  await expect(summary).toContainText(/on average in this range/);
  await expect(summary).toContainText("+0.0 dB");

  await page.getByRole("button", { name: "Start recording" }).click();
  await page.waitForTimeout(1500);
  await expect(summary).toContainText("Live sound (cyan) vs");
  await page.getByRole("button", { name: "Stop recording" }).click();
  await expectSavedDrawn(page);

  await page.reload();
  await page.getByRole("button", { name: "Compare" }).click();
  await expect(page.getByLabel("Compare with")).toContainText("tone-1khz");
  await page.getByRole("button", { name: "Remove reference" }).click();
  await expect(page.getByLabel("Compare with")).toContainText("No references yet");
});

test("runs the sound model in this browser @webkit", async ({ page }) => {
  test.setTimeout(120_000);
  // Loads MediaPipe straight from node_modules, so the model is checked in WebKit even though
  // headless WebKit cannot decode the imported file the way the app does.
  await page.route("**/test-mediapipe.mjs", (route) =>
    route.fulfill({ path: "node_modules/@mediapipe/tasks-audio/audio_bundle.mjs", contentType: "text/javascript" }),
  );
  await page.goto("/spectrogram/");
  const result = await page.evaluate(async () => {
    try {
      const { AudioClassifier, FilesetResolver } = await import("/spectrogram/test-mediapipe.mjs" as string);
      const runtime = await FilesetResolver.forAudioTasks("/spectrogram/sound-model/runtime");
      const classifier = await AudioClassifier.createFromOptions(runtime, {
        baseOptions: { modelAssetPath: "/spectrogram/sound-model/yamnet.tflite" },
        maxResults: 1,
      });
      const tone = new Float32Array(16000 * 2).map((_, i) => 0.5 * Math.sin((2 * Math.PI * 1000 * i) / 16000));
      const top = classifier.classify(tone, 16000)[0].classifications[0].categories[0];
      return `${top.categoryName} ${top.score.toFixed(2)}`;
    } catch (error) {
      return `ERROR ${error instanceof Error ? `${error.name}: ${error.message}` : String(error)}`;
    }
  });
  console.log(`[${test.info().project.name}] sound model: ${result}`);
  expect(result).not.toMatch(/^ERROR/);
});

test("identifies sounds in a recording", async ({ page }) => {
  test.setTimeout(120_000);
  await page.locator("#import-file").setInputFiles("e2e/fixtures/tone-1khz.wav");
  await expect(page.locator("#view-title")).toContainText(" s");
  await expect(page.locator("#busy")).toBeHidden();
  await page.getByRole("button", { name: "Identify sounds" }).click();
  const note = page.locator("#sounds-note");
  const failure = page.locator("#toast[data-tone='error']");
  await expect(note.or(failure)).toBeVisible({ timeout: 90_000 });
  console.log(`[${test.info().project.name}] ${(await note.isVisible()) ? await page.locator("#sounds-panel").textContent() : await failure.textContent()}`);
  await expect(note).toContainText(/found/);
  await expect(page.locator("#busy")).toBeHidden();
  await page.getByRole("button", { name: "Hide" }).click();
  await expect(page.locator("#sounds-panel")).toBeHidden();
});

test("names live sound", async ({ page }) => {
  test.setTimeout(120_000);
  await page.getByRole("button", { name: "Start recording" }).click();
  await page.getByRole("button", { name: "Name sounds" }).click();
  await expect(page.locator("#meter-sound")).toContainText("Hearing:", { timeout: 60_000 });
  await page.getByRole("button", { name: "Stop recording" }).click();
  await expectSavedDrawn(page);
});

test("fits the screen without sideways scrolling", async ({ page }) => {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await page.screenshot({ path: `test-results/home-${test.info().project.name}.png`, fullPage: true });
});

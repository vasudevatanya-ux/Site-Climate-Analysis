const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

const OUT_DIR = path.resolve(__dirname, 'recording-video');
const outputName = process.argv[2] || 'site-walkthrough';
const darkMode = process.argv.includes('--dark');
const WIDTH = 1920;
const HEIGHT = 1080;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForAnalysisReady(page) {
  // Analysis is async (openness/solar/wind/etc grid computed off the main thread's effect chain).
  // Waiting for the actual "ready" status (or a terminal empty/error state) instead of a fixed
  // sleep means the recording always shows the finished layer, never a half-computed frame.
  await page
    .locator('text=/cells · 20m grid|attractor point.*20m radius|too small or narrow|unavailable — try again|too large for a live/')
    .first()
    .waitFor({ timeout: 8000 })
    .catch(() => {});
}

async function main() {
  const browser = await chromium.launch();
  const context = await browser.newContext({
    viewport: { width: WIDTH, height: HEIGHT },
    deviceScaleFactor: 2,
    recordVideo: { dir: OUT_DIR, size: { width: WIDTH, height: HEIGHT } },
  });
  const page = await context.newPage();

  page.on('console', (msg) => {
    if (msg.type() === 'error') console.log('BROWSER ERROR:', msg.text());
  });
  page.on('pageerror', (err) => console.log('PAGE ERROR:', err.message));

  console.log('Navigating...');
  await page.goto('http://localhost:3100', { waitUntil: 'networkidle' });

  // Wait for the map (all sites drawn on canvas) to render.
  await page.waitForSelector('.leaflet-container canvas', { timeout: 30000 });
  await page.waitForSelector('aside li button', { timeout: 30000 });
  if (darkMode) {
    await page.getByRole('button', { name: 'Toggle dark mode' }).click();
    await page.waitForTimeout(300);
  }
  console.log('Sites rendered. Holding on full view...');
  await sleep(3000);

  // Pick a random site from the sidebar list, restricted to sites large enough (>= 0.5 ha) that
  // the 20m grid analysis actually produces cells instead of an "empty" / too-small result.
  const siteButtons = page.locator('aside li button');
  const siteTexts = await siteButtons.allInnerTexts();
  const areas = siteTexts.map((text) => {
    const match = text.replace(/\s+/g, ' ').trim().match(/([\d.]+)\s*ha/);
    return match ? parseFloat(match[1]) : 0;
  });
  const eligible = areas.map((a, i) => i).filter((i) => areas[i] >= 0.5);
  const pool = eligible.length > 0 ? eligible : siteTexts.map((_, i) => i);
  const randomIndex = pool[Math.floor(Math.random() * pool.length)];
  const siteLabel = siteTexts[randomIndex].replace(/\s+/g, ' ').trim();
  console.log(`Selecting random site ${randomIndex} of ${siteTexts.length}: ${siteLabel}`);
  await siteButtons.nth(randomIndex).scrollIntoViewIfNeeded();
  await siteButtons.nth(randomIndex).click();

  // Wait for sidebar to switch into the selected-site detail view.
  await page.waitForSelector('text=Visual openness', { timeout: 15000 });
  // Let the flyToBounds zoom animation (0.5s) finish plus a beat to look at the zoomed site.
  await sleep(3000);

  const sections = ['Visual openness', 'Solar exposure', 'Wind exposure', 'Surface temperature', 'Night experience'];
  const views = ['Grid', 'Attractor points', 'Intensity field', 'Boundaries']

  for (const section of sections) {
    const sectionHeading = page.locator('p', { hasText: section }).first();
    await sectionHeading.scrollIntoViewIfNeeded();
    const group = sectionHeading.locator('xpath=following-sibling::div[1]');

    for (const view of views) {
      const button = group.getByRole('button', { name: view, exact: true });
      if ((await button.count()) === 0) continue;
      console.log(`${section} -> ${view}`);
      await button.click();
      await waitForAnalysisReady(page);
      // Hold on the rendered layer long enough to actually see it.
      await sleep(2200);
    }
    // Turn the last mode off before moving to the next parameter for a clean transition.
    const lastButton = group.getByRole('button', { name: 'Boundaries', exact: true });
    if ((await lastButton.count()) > 0) {
      await lastButton.click();
      await sleep(500);
    }
  }

  console.log('Done, closing...');
  await sleep(1000);
  await context.close();
  await browser.close();

  // Playwright names the file by an internal GUID; find the newest .webm and rename it.
  const files = fs
    .readdirSync(OUT_DIR)
    .filter((f) => f.endsWith('.webm'))
    .map((f) => ({ f, t: fs.statSync(path.join(OUT_DIR, f)).mtimeMs }))
    .sort((a, b) => b.t - a.t);
  const latest = files[0]?.f;
  if (latest) {
    const dest = path.join(OUT_DIR, `${outputName}.webm`);
    fs.renameSync(path.join(OUT_DIR, latest), dest);
    console.log('Video saved:', dest);
    console.log('Site shown:', siteLabel);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

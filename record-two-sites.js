const { chromium } = require('playwright')
const path = require('path')
const fs = require('fs')

const OUT_DIR = path.resolve(__dirname, 'recording-video')
const OUT_FILE = 'two-dark-sites-walkthrough.webm'
const WIDTH = 1920
const HEIGHT = 1080
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function moveCursor(page, locator) {
  const box = await locator.boundingBox()
  if (!box) throw new Error('Could not find target for cursor movement')
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  await page.evaluate(({ x, y }) => {
    const cursor = document.getElementById('recording-cursor')
    if (cursor) cursor.style.transform = `translate(${x}px, ${y}px)`
  }, { x, y })
  await page.mouse.move(x, y, { steps: 18 })
  await wait(500)
}

async function chooseSite(page, siteButton) {
  await siteButton.scrollIntoViewIfNeeded()
  await moveCursor(page, siteButton)
  await siteButton.click()
  await page.locator('.leaflet-popup').waitFor({ timeout: 15000 })
  await wait(1200)

  // The information popup temporarily covers the selected polygon. Close it once;
  // subsequent analysis interactions occur from the sidebar, so it does not reopen.
  const close = page.locator('.leaflet-popup-close-button')
  await moveCursor(page, close)
  await close.click()
  await page.locator('.leaflet-popup').waitFor({ state: 'hidden', timeout: 5000 })
  await wait(700)
}

async function runAnalysis(page, section, control) {
  const heading = page.locator('p', { hasText: section }).first()
  await heading.scrollIntoViewIfNeeded()
  const group = heading.locator('xpath=following-sibling::div[1]')
  const button = group.getByRole('button', { name: control, exact: true })
  await moveCursor(page, button)
  await button.click()
  await page.locator('text=/cells .*20m grid|attractor point.*20m radius|too small or narrow|too large for a live/').first().waitFor({ timeout: 20000 }).catch(() => {})
  await wait(2200)
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true })
  const browser = await chromium.launch()
  const context = await browser.newContext({
    viewport: { width: WIDTH, height: HEIGHT },
    deviceScaleFactor: 1,
    recordVideo: { dir: OUT_DIR, size: { width: WIDTH, height: HEIGHT } },
  })
  const page = await context.newPage()
  await page.goto('http://localhost:3100', { waitUntil: 'networkidle' })
  await page.waitForSelector('aside li button', { timeout: 30000 })
  await page.getByRole('button', { name: 'Toggle dark mode' }).click()
  await page.addStyleTag({ content: `
    #recording-cursor { position: fixed; left: 0; top: 0; z-index: 2147483647; width: 20px; height: 28px; pointer-events: none; transition: transform .22s ease-out; }
    #recording-cursor::before { content: ''; display: block; width: 0; height: 0; border-top: 0 solid transparent; border-bottom: 22px solid #fff; border-right: 14px solid transparent; filter: drop-shadow(1px 1px 1px #000); transform: rotate(-20deg); }
  ` })
  await page.evaluate(() => { const el = document.createElement('div'); el.id = 'recording-cursor'; document.body.appendChild(el) })
  await wait(1800)

  const thamesFilter = page.getByRole('switch', { name: 'Toggle sites within 1km of the Thames' })
  await thamesFilter.waitFor({ timeout: 15000 })
  await moveCursor(page, thamesFilter)
  await thamesFilter.click()
  await wait(1000)

  function suitableSites(texts) {
    // A 5–20 ha range keeps sites visually substantial while remaining below the 20m-grid limit.
    return texts.map((text, index) => ({ text, index, area: Number((text.match(/([\d.]+)\s*ha/) || [])[1]) || 0 }))
      .filter((site) => site.area >= 5 && site.area <= 20)
      .sort((a, b) => b.area - a.area)
  }

  let siteButtons = page.locator('aside li button')
  const nearTexts = await siteButtons.allInnerTexts()
  const nearCandidates = suitableSites(nearTexts)
  if (!nearCandidates.length) throw new Error('No suitable Thames-adjacent site found')
  const nearSite = nearCandidates[0]

  await chooseSite(page, siteButtons.nth(nearSite.index))
  await runAnalysis(page, 'Solar exposure', 'Grid')
  await runAnalysis(page, 'Solar exposure', 'Attractor points')
  await runAnalysis(page, 'Solar exposure', 'Intensity field')
  await runAnalysis(page, 'Solar exposure', 'Boundaries')
  await runAnalysis(page, 'Wind exposure', 'Grid')
  await runAnalysis(page, 'Wind exposure', 'Attractor points')

  const back = page.getByRole('button', { name: /Back to list/ })
  await moveCursor(page, back)
  await back.click()
  await wait(1000)

  // Return to the complete list, then choose a similarly substantial site that is not in the Thames set.
  await moveCursor(page, thamesFilter)
  await thamesFilter.click()
  await wait(1000)
  siteButtons = page.locator('aside li button')
  const outsideCandidates = suitableSites(await siteButtons.allInnerTexts()).filter((site) => !nearTexts.includes(site.text))
  if (!outsideCandidates.length) throw new Error('No suitable site outside the Thames range found')
  const outsideSite = outsideCandidates[0]
  await chooseSite(page, siteButtons.nth(outsideSite.index))
  await runAnalysis(page, 'Solar exposure', 'Grid')
  await runAnalysis(page, 'Solar exposure', 'Attractor points')
  await runAnalysis(page, 'Solar exposure', 'Intensity field')
  await runAnalysis(page, 'Solar exposure', 'Boundaries')
  await runAnalysis(page, 'Wind exposure', 'Grid')
  await runAnalysis(page, 'Wind exposure', 'Attractor points')
  await wait(1200)

  await context.close()
  await browser.close()
  const latest = fs.readdirSync(OUT_DIR).filter((file) => file.endsWith('.webm')).map((file) => ({ file, time: fs.statSync(path.join(OUT_DIR, file)).mtimeMs })).sort((a, b) => b.time - a.time)[0]
  if (!latest) throw new Error('No recording was created')
  const destination = path.join(OUT_DIR, OUT_FILE)
  if (latest.file !== OUT_FILE) fs.renameSync(path.join(OUT_DIR, latest.file), destination)
  console.log(`Video saved: ${destination}`)
  console.log(`Sites shown: ${nearSite.text.replace(/\s+/g, ' ').trim()} (within 1km) | ${outsideSite.text.replace(/\s+/g, ' ').trim()} (outside 1km)`)
}

main().catch((error) => { console.error(error); process.exit(1) })

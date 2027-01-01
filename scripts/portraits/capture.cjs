/**
 * Photographs every animal for client/public/portraits. Needs Playwright and a development server:
 *   node scripts/portraits/capture.cjs OUT [http://127.0.0.1:3000] && python3 scripts/portraits/cut.py OUT client/public/portraits
 * Each batch is exposed twice, on white and on black, so cut.py can lift the head off its backdrop.
 * A third argument picks animals, eight to a batch: deer,stork/goose,robin
 * Run it again whenever a species' face, fur or markings change.
 */
const { chromium } = require('playwright');
const fs = require('node:fs');
const [, , out, base = 'http://127.0.0.1:3000', only] = process.argv;
const COUNT = 214, BATCH = 8, WORKERS = 3;

(async () => {
  fs.mkdirSync(out, { recursive: true });
  const queue = only ? only.split('/') : Array.from({ length: Math.ceil(COUNT / BATCH) }, (_, i) => i * BATCH);
  const work = async () => {
    const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
    for (let from = queue.shift(); from !== undefined; from = queue.shift()) {
      const chosen = typeof from === 'string' && from.split(',');
      const count = chosen ? chosen.length : Math.min(BATCH, COUNT - from), name = chosen ? chosen[0] : from;
      for (const shirt of ['ffffff', '000000']) {
        const page = await browser.newPage({ viewport: { width: 1920, height: 300 }, deviceScaleFactor: 3 });
        page.setDefaultTimeout(120_000);
        await page.goto(`${base}/portrait-lab?quality=high&${chosen ? `keys=${from}` : `from=${from}&count=${count}`}&shirt=${shirt}`);
        await page.waitForFunction(n => (window.__portraits?.length ?? 0) >= n, count);
        await page.waitForTimeout(2500);
        await page.screenshot({ path: `${out}/${name}-${shirt}.png` });
        if (shirt === 'ffffff') fs.writeFileSync(`${out}/${name}.json`, JSON.stringify(await page.evaluate(() => window.__portraits)));
        await page.close();
      }
    }
    await browser.close();
  };
  await Promise.all(Array.from({ length: WORKERS }, work));
})().catch(error => { console.error(error); process.exit(1); });

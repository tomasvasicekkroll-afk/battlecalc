// Runs listhammer-scrape.js in headless Chromium for all 40k factions and writes the raw export
// (the input of build_raw.py). Usage: node run-scrape.cjs <out.json> <gt|rtt> [maxFactions]
// Needs the playwright package and a Chromium (npx playwright install chromium).
const { chromium } = require('playwright');
const fs = require('fs');
const [out, mode, maxF] = process.argv.slice(2);
const scrape = require('path').join(__dirname, 'listhammer-scrape.js');
(async () => {
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1400, height: 1000 } });
  await p.route(/googlesyndication|cloudflareinsights|fontawesome|cdnfonts|doubleclick|google-analytics|googletagmanager/, r => r.abort());
  await p.goto('https://listhammer.info/factions/adepta-sororitas', { waitUntil: 'networkidle', timeout: 90000 });
  await p.waitForTimeout(2000);
  const src = fs.readFileSync(scrape, 'utf8');
  const init = await p.evaluate(({ src, rtt }) => { window.__DAYS = 62; window.__RTT = rtt; return eval(src); }, { src, rtt: mode === 'rtt' });
  console.log('init', JSON.stringify(init));
  let facs = await p.evaluate(() => __LH.factions());
  const stop = facs.findIndex(f => /world eaters/i.test(f.name));
  facs = facs.slice(0, stop >= 0 ? stop + 1 : 28).slice(0, +maxF || 99);
  console.log(facs.length, 'factions:', facs.map(f => f.name).join(', '));
  for (const f of facs) {
    const t0 = Date.now();
    let r;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        r = await p.evaluate(async ({ href, name }) => { const r = await __LH.runFaction(href); r.name = name; __OUT[href] = r; return { err: r.error, seen: r.listsSeen, used: r.listsUsed, players: r.stats && r.stats.players }; }, f);
        if (!r.err) break;
      } catch (e) { r = { err: String(e).slice(0, 200) }; }
    }
    console.log(f.name, JSON.stringify(r), Math.round((Date.now() - t0) / 1000) + 's');
    const data = await p.evaluate(() => __LH.exportRaw(Object.keys(__OUT)));
    fs.writeFileSync(out, JSON.stringify(data));
  }
  await b.close();
  console.log('DONE');
})().catch(e => { console.error('FATAL', e); process.exit(1); });

// Social footage: portrait 1080×1920 (hall full-bleed · phone layout with chat · dashboard)
// plus one landscape full-bleed hall for X. Output: raw/*.mp4
const fs = require("fs");
const C = require("./cap");

const BASE = "https://govai.yueyao.design";
fs.mkdirSync("raw", { recursive: true });

const CINE_CSS = `
  .gov-header,.blue-bar,.stress-banner,.closed-banner,.dock,.void-hint,.void-ui,.void-doss{display:none!important}
  .hall-main{width:100%!important;margin:0!important;gap:0!important;flex-direction:row!important}
  .void-wrap{border:0!important;border-radius:0!important;aspect-ratio:auto!important;flex:1!important;width:100%!important}
  html,body{background:#06070a!important}
`;
const PHONE_CSS = `
  .void-hint,.void-ui,.void-doss,.stress-banner{display:none!important}
  .hall-main{margin:8px auto 10px!important;width:calc(100% - 16px)!important;gap:8px!important}
  .void-wrap{aspect-ratio:1/1!important;border-radius:10px!important}
  .dock{flex:1!important;height:auto!important;min-height:0!important}
  html,body{background:#06070a!important}
`;

// Hold the replay JSON until the recorder is rolling, so the first walk is on tape.
async function hallReplay(browser, { out, css, size }) {
  const page = await C.newPage(browser, size);
  let release;
  const gate = new Promise((r) => (release = r));
  await page.route("**/replays/paper-avalanche.json", async (route) => {
    await gate;
    await route.continue();
  });
  await page.goto(BASE + "/hall?mode=replay&id=paper-avalanche", { waitUntil: "load" });
  await page.addStyleTag({ content: css });
  const rec = await C.startRecording(page, out);
  await C.sleep(600);
  release();
  await page.waitForSelector("canvas", { timeout: 30000 });
  for (let i = 0; i < 12; i++) {
    if (await C.clickText(page, "button", /AUTO: OFF/)) break;
    await C.sleep(400);
  }
  await page
    .waitForFunction(() => document.body.textContent.includes("Replay finished."), null, { timeout: 240000 })
    .catch(() => C.log("replay did not finish within 240s"));
  await C.sleep(3000);
  await rec.stop();
  await page.context().close();
}

async function pilotPortrait(browser) {
  const page = await C.newPage(browser, { w: 540, h: 960, dpr: 2 });
  await page.goto(BASE + "/pilot", { waitUntil: "load" });
  await C.sleep(2500);
  const rec = await C.startRecording(page, "raw/pilot-v.mp4");
  await C.sleep(1500);
  const y = await page.evaluate(() => {
    const el = document.querySelector(".pl-net");
    return el ? el.getBoundingClientRect().top + window.scrollY - 70 : 3000;
  });
  await C.scrollTo(page, y, 3200);
  await C.sleep(1200);
  for (const name of ["RECORDS", "INTAKE"]) {
    await page.evaluate((n) => {
      const node = [...document.querySelectorAll(".pl-node")].find((x) => x.textContent.includes(n));
      if (node) node.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    }, name);
    await C.sleep(3200);
  }
  const y2 = await page.evaluate(() => {
    const el = document.querySelector(".pl-ctl");
    return el ? el.getBoundingClientRect().top + window.scrollY - 40 : 0;
  });
  await C.scrollTo(page, y2, 2500);
  await C.sleep(800);
  await C.clickText(page, ".pl-ctl button", /^P2$/);
  await C.sleep(3000);
  await rec.stop();
  await page.context().close();
}

(async () => {
  await C.withBrowser(async (browser) => {
    const jobs = [
      ["cine-v", () => hallReplay(browser, { out: "raw/cine-v.mp4", css: CINE_CSS, size: { w: 1080, h: 1920, dpr: 1 } })],
      ["phone-v", () => hallReplay(browser, { out: "raw/phone-v.mp4", css: PHONE_CSS, size: { w: 540, h: 960, dpr: 2 } })],
      ["pilot-v", () => pilotPortrait(browser)],
      ["cine-h", () => hallReplay(browser, { out: "raw/cine-h.mp4", css: CINE_CSS, size: { w: 1920, h: 1080, dpr: 1 } })],
    ];
    for (const [name, fn] of jobs) {
      C.log("▶", name);
      try {
        await fn();
      } catch (e) {
        C.log("✗", name, e.message.split("\n")[0]);
      }
    }
  });
  C.log("ALL DONE");
})();

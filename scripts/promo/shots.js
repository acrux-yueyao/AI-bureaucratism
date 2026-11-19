// Record the raw footage for the promo: portal, archive, dashboard, study page,
// and the hall replay twice (with UI / full-bleed cinematic). Output: raw/*.mp4
const fs = require("fs");
const C = require("./cap");

const BASE = "https://govai.yueyao.design";
const OUT = "raw";
fs.mkdirSync(OUT, { recursive: true });

const CINE_CSS = `
  .gov-header,.blue-bar,.stress-banner,.closed-banner,.dock,.void-hint,.void-ui,.void-doss{display:none!important}
  .hall-main{width:100%!important;margin:0!important;gap:0!important}
  .void-wrap{border:0!important;border-radius:0!important}
  html,body{background:#06070a!important}
`;

async function shotPortal(browser) {
  const page = await C.newPage(browser);
  await page.goto(BASE + "/", { waitUntil: "load" });
  await C.sleep(1800);
  const rec = await C.startRecording(page, `${OUT}/portal.mp4`);
  await C.sleep(2500);
  await C.scrollTo(page, 650, 4000);
  await C.sleep(1500);
  await C.scrollTo(page, 1350, 4000);
  await C.sleep(1800);
  await rec.stop();
  await page.context().close();
}

async function shotCases(browser) {
  const page = await C.newPage(browser);
  await page.goto(BASE + "/cases", { waitUntil: "load" });
  await page.waitForFunction(() => document.body.innerText.includes("18 sessions"), null, { timeout: 30000 }).catch(() => {});
  await C.sleep(1200);
  const rec = await C.startRecording(page, `${OUT}/cases.mp4`);
  await C.sleep(1800);
  await C.scrollTo(page, 520, 3000);
  await C.sleep(900);
  await C.clickText(page, "button.chip", /^P2$/);
  await C.sleep(2200);
  await C.clickText(page, "button.chip", /^All$/);
  await C.sleep(900);
  await C.scrollTo(page, 1500, 3500);
  await C.sleep(1500);
  await rec.stop();
  await page.context().close();
}

async function shotPilot(browser) {
  const page = await C.newPage(browser);
  await page.goto(BASE + "/pilot", { waitUntil: "load" });
  await C.sleep(2200);
  const rec = await C.startRecording(page, `${OUT}/pilot.mp4`);
  await C.sleep(2200);
  await C.scrollTo(page, 860, 3500);
  await C.sleep(900);
  await C.clickText(page, ".pl-ctl button", /^P2$/);
  await C.sleep(2400);
  await page.evaluate(() => {
    const t = document.querySelectorAll(".pl-trace")[6];
    if (t) t.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
  await C.sleep(3200);
  await C.clickText(page, ".pl-ctl button", /^ALL$/);
  await C.sleep(900);
  const y = await page.evaluate(() => {
    const el = document.querySelector(".pl-net");
    return el ? el.getBoundingClientRect().top + window.scrollY - 140 : 2400;
  });
  await C.scrollTo(page, y, 3800);
  await C.sleep(1200);
  for (const name of ["RECORDS", "INTAKE"]) {
    await page.evaluate((n) => {
      const node = [...document.querySelectorAll(".pl-node")].find((x) => x.textContent.includes(n));
      if (node) node.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    }, name);
    await C.sleep(3200);
  }
  await rec.stop();
  await page.context().close();
}

async function shotStudy(browser) {
  const page = await C.newPage(browser);
  await page.goto(BASE + "/study", { waitUntil: "load" });
  await C.sleep(3500);
  const rec = await C.startRecording(page, `${OUT}/study.mp4`);
  await C.sleep(3500);
  await C.scrollTo(page, 900, 4000);
  await C.sleep(1200);
  const yH = await page.evaluate(() => {
    const el = document.getElementById("sec-humans");
    return el ? el.getBoundingClientRect().top + window.scrollY + 420 : 9000;
  });
  await C.scrollTo(page, yH, 5000);
  await C.sleep(2500);
  const yB = await page.evaluate(() => {
    const el = document.querySelector("#sec-backstage .agnet");
    return el ? el.getBoundingClientRect().top + window.scrollY - 160 : yH + 2000;
  });
  await C.scrollTo(page, yB, 4500);
  await C.sleep(1200);
  await page.evaluate(() => {
    const node = [...document.querySelectorAll("#sec-backstage .pl-node")].find((x) => x.textContent.includes("INTAKE"));
    if (node) node.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
  await C.sleep(3500);
  await rec.stop();
  await page.context().close();
}

// Hold the replay JSON until the recorder is rolling, so the very first walk
// from the entrance is on tape.
async function shotHall(browser, cine) {
  const page = await C.newPage(browser);
  let release;
  const gate = new Promise((r) => (release = r));
  await page.route("**/replays/paper-avalanche.json", async (route) => {
    await gate;
    await route.continue();
  });
  await page.goto(BASE + "/hall?mode=replay&id=paper-avalanche", { waitUntil: "load" });
  await page.addStyleTag({ content: cine ? CINE_CSS : "html,body{background:#06070a!important}" });
  const rec = await C.startRecording(page, `${OUT}/${cine ? "hall-cine" : "hall-wide"}.mp4`);
  await C.sleep(600);
  release();
  await page.waitForSelector("canvas", { timeout: 30000 });
  for (let i = 0; i < 12; i++) {
    if (await C.clickText(page, "button", /AUTO: OFF/)) break;
    await C.sleep(400);
  }
  await page
    .waitForFunction(() => document.body.textContent.includes("Replay finished."), null, { timeout: 240000 })
    .catch(() => C.log("replay did not report finish within 240s"));
  await C.sleep(4000);
  await rec.stop();
  await page.context().close();
}

(async () => {
  await C.withBrowser(async (browser) => {
    const jobs = [
      ["portal", () => shotPortal(browser)],
      ["cases", () => shotCases(browser)],
      ["pilot", () => shotPilot(browser)],
      ["study", () => shotStudy(browser)],
      ["hall-wide", () => shotHall(browser, false)],
      ["hall-cine", () => shotHall(browser, true)],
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

// Title cards in the site's own dark HUD language → cards/cN.png (1920×1080)
const fs = require("fs");
const C = require("./cap");

const CARDS = [
  {
    id: "c0",
    lab: "GOV.AI — UNIFIED GOVERNMENT SERVICES",
    big: "A government service hall where every officer is an AI agent.",
    small: "Speculative design research · 2026",
  },
  {
    id: "c1",
    lab: "ACT II · METHOD",
    big: "Thirteen officers. Each was given a role and its limits, nothing about how to behave.",
  },
  {
    id: "c2",
    lab: "REPLAY · THE PAPER AVALANCHE",
    big: "A routine ID replacement. While the visitor waits, the desks start writing to each other.",
  },
  {
    id: "c3",
    lab: "HUMAN PILOT · 18 SESSIONS",
    num: "108",
    sub: "internal memos between desks",
    small: "Visitors saw none of them.",
  },
  {
    id: "c4",
    lab: "SIX PEOPLE TRIED THE HALL",
    num: "0 / 6",
    sub: "asked for a manager",
    small: "Each of them blamed something different.",
  },
  {
    id: "c5",
    lab: "RESEARCH PAGE · DATA DASHBOARD · CASE ARCHIVE",
    url: "govai.yueyao.design",
  },
];

const html = (c) => `<!doctype html><html><head><meta charset="utf-8">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Archivo:wght@800&family=Fraunces:ital,opsz,wght@1,9..144,400&display=swap" rel="stylesheet">
<style>
html,body{margin:0;width:1920px;height:1080px;background:#090c11;color:#e8eef8;font-family:ui-monospace,Menlo,monospace;overflow:hidden;position:relative}
.bg{position:absolute;inset:0;background-image:linear-gradient(rgba(143,176,220,.055) 1px,transparent 1px),linear-gradient(90deg,rgba(143,176,220,.055) 1px,transparent 1px);background-size:96px 96px}
.vig{position:absolute;inset:0;background:radial-gradient(ellipse at 50% 50%,transparent 45%,rgba(0,0,0,.55) 100%)}
.wrap{position:absolute;left:200px;right:200px;top:0;bottom:0;display:flex;flex-direction:column;justify-content:center}
.lab{font-size:21px;letter-spacing:6px;color:#8291a6;margin-bottom:40px}
.lab b{color:#d98a72;font-weight:500;margin-right:18px}
.big{font-family:Fraunces,Georgia,serif;font-style:italic;font-weight:400;font-size:74px;line-height:1.2;color:#ded7c6;max-width:1380px;letter-spacing:-.4px}
.num{font-family:Archivo,sans-serif;font-weight:800;font-size:250px;line-height:.92;letter-spacing:-9px;color:#e8eef8}
.sub{font-size:30px;letter-spacing:3px;color:#c9d2e0;margin-top:30px}
.small{font-size:22px;letter-spacing:2.5px;color:#78849a;margin-top:44px}
.url{font-family:Archivo,sans-serif;font-weight:800;font-size:118px;letter-spacing:-3px;color:#e8eef8;line-height:1}
.tl,.br{position:absolute;width:46px;height:46px;border-color:#d98a72;border-style:solid}
.tl{left:120px;top:110px;border-width:2px 0 0 2px}
.br{right:120px;bottom:110px;border-width:0 2px 2px 0}
.foot{position:absolute;left:200px;bottom:118px;font-size:16px;letter-spacing:4px;color:#3d4757}
</style></head><body>
<div class="bg"></div><div class="vig"></div><i class="tl"></i><i class="br"></i>
<div class="wrap">
  <div class="lab"><b>[ ${c.id.toUpperCase()} ]</b>${c.lab}</div>
  ${c.big ? `<div class="big">${c.big}</div>` : ""}
  ${c.num ? `<div class="num">${c.num}</div>` : ""}
  ${c.url ? `<div class="url">${c.url}</div>` : ""}
  ${c.sub ? `<div class="sub">${c.sub}</div>` : ""}
  ${c.small ? `<div class="small">${c.small}</div>` : ""}
</div>
<div class="foot">GOV.AI · A STUDY OF AN AI BUREAUCRACY</div>
</body></html>`;

(async () => {
  fs.mkdirSync("cards", { recursive: true });
  await C.withBrowser(async (browser) => {
    const page = await C.newPage(browser);
    for (const c of CARDS) {
      await page.setContent(html(c), { waitUntil: "load" });
      await page.evaluate(() => document.fonts.ready);
      await C.sleep(400);
      await page.screenshot({ path: `cards/${c.id}.png`, type: "png" });
      C.log("card", c.id);
    }
  });
})();

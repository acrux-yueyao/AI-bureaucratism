// Cover / carousel stills: node stills.js
// Pulls frames out of the recordings and composes them with text → stills/*.png
const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");
const C = require("./cap");
const FF = require("ffmpeg-static");

fs.mkdirSync("stills", { recursive: true });
fs.mkdirSync("frames", { recursive: true });

function frame(src, t, out) {
  execFileSync(FF, ["-hide_banner", "-loglevel", "error", "-y", "-ss", String(t), "-i", src, "-frames:v", "1", out]);
  return path.resolve(out);
}

// [id, source video, time, width, height]
const SHOTS = [
  ["cover", "raw/cine-v.mp4", 40, 1080, 1440],
  ["chat", "raw/phone-v.mp4", 6, 1080, 1350],
  ["memos", "raw/cine-v.mp4", 52, 1080, 1350],
  ["network", "raw/pilot-v.mp4", 7.5, 1080, 1350],
];

const TEXT = {
  cover: {
    en: { lab: "GOV.AI · SPECULATIVE DESIGN RESEARCH", big: "A government hall where every officer is an AI.", small: "108 internal memos. Visitors saw none." },
    zh: { lab: "GOV.AI · 思辨设计研究", big: "所有职员都是 AI 的政务大厅", small: "108 封内部函件，访客一封没见过。" },
  },
  chat: {
    en: { lab: "WINDOW 01 · GUIDANCE", big: "You talk to one window at a time.", small: "Nobody inside is human." },
    zh: { lab: "01 号窗口 · 导办", big: "你一次只能和一个窗口说话。", small: "里面没有一个真人。" },
  },
  memos: {
    en: { lab: "INTERNAL TRAFFIC", big: "While you wait, the desks write to each other.", small: "Peer memos, escalations, assignments." },
    zh: { lab: "内部流转", big: "你等待的时候，科室之间在互相写信。", small: "平级函件、向上请示、向下派工。" },
  },
  network: {
    en: { lab: "HUMAN PILOT · 18 SESSIONS", big: "Six people tried it. Nobody asked for a manager.", small: "Each of them blamed something different." },
    zh: { lab: "真人预实验 · 18 场", big: "六个人试过。没有一个人要求找经理。", small: "每个人怪的东西都不一样。" },
  },
};

const html = (img, w, h, t, lang) => {
  const dataUri = "data:image/png;base64," + fs.readFileSync(img).toString("base64");
  const font = lang === "en" ? "Fraunces, Georgia, serif" : "'Songti SC','Noto Serif SC','STSong',serif";
  const style = lang === "en" ? "font-style:italic;font-weight:400" : "font-weight:700";
  return `<!doctype html><html><head><meta charset="utf-8">
<link href="https://fonts.googleapis.com/css2?family=Fraunces:ital,opsz,wght@1,9..144,400&display=swap" rel="stylesheet">
<style>
html,body{margin:0;width:${w}px;height:${h}px;overflow:hidden;position:relative;background:#06070a}
.img{position:absolute;inset:0;background:url("${dataUri}") center/cover no-repeat}
.shade{position:absolute;left:0;right:0;bottom:0;height:60%;background:linear-gradient(to top,rgba(4,6,10,.94) 0%,rgba(4,6,10,.7) 50%,rgba(4,6,10,0) 100%)}
.box{position:absolute;left:84px;right:84px;bottom:120px}
.lab{font-family:ui-monospace,Menlo,monospace;font-size:24px;letter-spacing:5px;color:#d98a72;margin-bottom:24px}
.big{font-family:${font};${style};font-size:${lang === "en" ? 74 : 70}px;line-height:1.2;color:#f2ead8;letter-spacing:-.3px;text-shadow:0 2px 18px rgba(0,0,0,.6)}
.small{font-family:ui-monospace,Menlo,monospace;font-size:26px;letter-spacing:2px;color:#c9d2e0;margin-top:26px}
.tl{position:absolute;left:60px;top:60px;width:40px;height:40px;border-left:2px solid #d98a72;border-top:2px solid #d98a72}
</style></head><body>
<div class="img"></div><div class="shade"></div><i class="tl"></i>
<div class="box"><div class="lab">${t.lab}</div><div class="big">${t.big}</div><div class="small">${t.small}</div></div>
</body></html>`;
};

(async () => {
  await C.withBrowser(async (browser) => {
    for (const [id, src, t, w, h] of SHOTS) {
      const img = frame(src, t, `frames/${id}.png`);
      for (const lang of ["en", "zh"]) {
        const page = await C.newPage(browser, { w, h });
        await page.setContent(html(img, w, h, TEXT[id][lang], lang), { waitUntil: "load" });
        await page.evaluate(() => document.fonts.ready);
        await C.sleep(400);
        const out = `stills/${id}-${lang}-${w}x${h}.png`;
        await page.screenshot({ path: out, type: "png" });
        C.log("still", out);
        await page.context().close();
      }
    }
  });
})();

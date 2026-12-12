// Transparent text overlays for the social cuts → ov/<id>-<lang>-<v|h>.png
const fs = require("fs");
const C = require("./cap");

const T = {
  o1: { en: "Every officer in this hall is an AI.", zh: "这座政务大厅里，每一位职员都是 AI。", lab: "GOV.AI" },
  o2: { en: "You talk to one window at a time. Nobody inside is human.", zh: "你一次只能和一个窗口说话。里面没有一个真人。", lab: "WINDOW 01 · GUIDANCE" },
  o3: { en: "While you wait, the desks write to each other. 108 memos. Visitors saw none.", zh: "你等待的时候，科室之间在互相写信。108 封，访客一封都看不到。", lab: "INTERNAL TRAFFIC" },
  o4: { en: "Six people tried it. Nobody asked for a manager.", zh: "六个人试过。没有一个人要求找经理。", lab: "HUMAN PILOT · 18 SESSIONS" },
  o5: { en: "govai.yueyao.design", zh: "govai.yueyao.design", lab: "", sub: { en: "link in bio", zh: "链接在主页" } },
};

const html = (c, lang, vertical) => {
  const big = lang === "en" ? c.en : c.zh;
  const W = vertical ? 1080 : 1920;
  const H = vertical ? 1920 : 1080;
  const size = c.sub ? (vertical ? 86 : 96) : vertical ? 72 : 64;
  const font =
    lang === "en"
      ? "Fraunces, Georgia, serif"
      : "'Songti SC', 'Noto Serif SC', 'STSong', serif";
  const style = lang === "en" ? "font-style:italic;font-weight:400" : "font-style:normal;font-weight:700";
  return `<!doctype html><html><head><meta charset="utf-8">
<link href="https://fonts.googleapis.com/css2?family=Fraunces:ital,opsz,wght@1,9..144,400&family=Archivo:wght@800&display=swap" rel="stylesheet">
<style>
html,body{margin:0;width:${W}px;height:${H}px;background:transparent;overflow:hidden;position:relative}
.shade{position:absolute;left:0;right:0;bottom:0;height:${vertical ? 62 : 58}%;background:linear-gradient(to top,rgba(4,6,10,.92) 0%,rgba(4,6,10,.75) 45%,rgba(4,6,10,0) 100%)}
.box{position:absolute;left:${vertical ? 84 : 120}px;right:${vertical ? 84 : 120}px;bottom:${vertical ? 390 : 150}px}
.lab{font-family:ui-monospace,Menlo,monospace;font-size:${vertical ? 26 : 24}px;letter-spacing:6px;color:#d98a72;margin-bottom:${vertical ? 26 : 20}px}
.big{font-family:${font};${style};font-size:${size}px;line-height:1.22;color:#f2ead8;letter-spacing:-.3px;text-shadow:0 2px 18px rgba(0,0,0,.6)}
.url{font-family:Archivo,sans-serif;font-weight:800;font-size:${vertical ? 92 : 110}px;letter-spacing:-3px;color:#fff;line-height:1}
.sub{font-family:ui-monospace,Menlo,monospace;font-size:${vertical ? 30 : 28}px;letter-spacing:5px;color:#c9d2e0;margin-top:26px}
</style></head><body>
<div class="shade"></div>
<div class="box">
  ${c.lab ? `<div class="lab">${c.lab}</div>` : ""}
  ${c.sub ? `<div class="url">${big}</div><div class="sub">${lang === "en" ? c.sub.en : c.sub.zh}</div>` : `<div class="big">${big}</div>`}
</div>
</body></html>`;
};

(async () => {
  fs.mkdirSync("ov", { recursive: true });
  await C.withBrowser(async (browser) => {
    for (const vertical of [true, false]) {
      const page = await C.newPage(browser, vertical ? { w: 1080, h: 1920 } : { w: 1920, h: 1080 });
      for (const [id, c] of Object.entries(T)) {
        for (const lang of ["en", "zh"]) {
          await page.setContent(html(c, lang, vertical), { waitUntil: "load" });
          await page.evaluate(() => document.fonts.ready);
          await C.sleep(250);
          const out = `ov/${id}-${lang}-${vertical ? "v" : "h"}.png`;
          await page.screenshot({ path: out, type: "png", omitBackground: true });
        }
      }
      await page.context().close();
    }
  });
  C.log("overlays:", fs.readdirSync("ov").length);
})();

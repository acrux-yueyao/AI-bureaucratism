// Records /console as one continuous 1080×1920 take and grabs a 3:4 cover mid-storm.
// Run from a scratch dir next to ../social/cap.js deps (see README):
//   BASE=http://localhost:3000 node record.js paper-avalanche 2 8000
//   → raw/console-<id>-x<speed>.mp4, stills/console-cover-<id>.png
const fs = require("fs");
const { execFileSync } = require("child_process");
const C = require("./cap");

const BASE = process.env.BASE || "http://localhost:3000";
const id = process.argv[2] || "paper-avalanche";
const speed = process.argv[3] || "2";
const intro = process.argv[4] || "8000";
const HOLD = Number(process.env.HOLD || 4500);
fs.mkdirSync("raw", { recursive: true });
fs.mkdirSync("stills", { recursive: true });
fs.mkdirSync("out", { recursive: true });

(async () => {
  await C.withBrowser(async (browser) => {
    const page = await C.newPage(browser, { w: 1080, h: 1920, dpr: 1 });
    const url = `${BASE}/console?id=${id}&speed=${speed}&intro=${intro}&auto=0`;
    C.log("open", url);
    await page.goto(url, { waitUntil: "load" });
    await page.waitForFunction(() => window.__aib && window.__aib.ready, null, { timeout: 90000 });
    await C.sleep(1200); // fonts + first three.js frame
    const raw = `raw/console-${id}-x${speed}.mp4`;
    const rec = await C.startRecording(page, raw);
    await C.sleep(400);
    await page.evaluate(() => window.__aib.go());
    C.log("rolling; intro", intro, "ms");

    // cover: first moment with ≥ 8 memos on the board
    let cover = false;
    const t0 = Date.now();
    while (Date.now() - t0 < 300000) {
      const s = await page.evaluate(() => ({ memos: window.__aib.memos, done: window.__aib.done, act: window.__aib.act }));
      if (!cover && s.memos >= 8) {
        await page.screenshot({ path: `stills/console-cover-${id}.png`, clip: { x: 0, y: 0, width: 1080, height: 1440 } });
        await page.screenshot({ path: `stills/console-full-${id}.png` });
        cover = true;
        C.log("cover captured at", s.memos, "memos");
      }
      if (s.done) break;
      await C.sleep(500);
    }
    await C.sleep(HOLD);
    const st = await rec.stop();
    await page.context().close();

    // finish: fade in/out, silent stereo track, faststart
    const out = `out/govai-console-${id}-x${speed}.mp4`;
    const dur = st.seconds;
    execFileSync(C.FF, [
      "-y", "-loglevel", "error",
      "-i", raw,
      "-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo",
      "-shortest",
      "-vf", `fade=t=in:st=0:d=0.5,fade=t=out:st=${Math.max(0, dur - 0.8).toFixed(2)}:d=0.8`,
      "-c:v", "libx264", "-preset", "slow", "-crf", "18", "-pix_fmt", "yuv420p",
      "-c:a", "aac", "-b:a", "96k",
      "-movflags", "+faststart",
      out,
    ]);
    C.log("done", out, dur + "s");
  });
})();

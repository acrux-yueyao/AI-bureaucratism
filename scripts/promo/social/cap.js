// Headless-Chrome recorder (CDP screencast → ffmpeg H.264 CFR 30fps), any viewport/DPR.
const { chromium } = require("playwright-core");
const { spawn } = require("child_process");
const FF = require("ffmpeg-static");

const FPS = 30;
const log = (...a) => process.stderr.write(`[${new Date().toISOString().slice(11, 19)}] ${a.join(" ")}\n`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function withBrowser(fn) {
  const browser = await chromium.launch({
    channel: "chrome",
    headless: true,
    args: ["--ignore-gpu-blocklist", "--hide-scrollbars", "--autoplay-policy=no-user-gesture-required"],
  });
  try {
    return await fn(browser);
  } finally {
    await browser.close();
  }
}

// css viewport w×h at device scale dpr → frames of (w·dpr)×(h·dpr)
async function newPage(browser, { w = 1920, h = 1080, dpr = 1 } = {}) {
  const ctx = await browser.newContext({
    viewport: { width: w, height: h },
    deviceScaleFactor: dpr,
    locale: "en-US",
    isMobile: dpr > 1,
    hasTouch: dpr > 1,
  });
  const page = await ctx.newPage();
  page.__size = { w: w * dpr, h: h * dpr };
  page.on("response", (r) => {
    if (r.status() >= 400) log("http", r.status(), r.url().slice(0, 100));
  });
  return page;
}

async function startRecording(page, out) {
  const { w, h } = page.__size;
  const cdp = await page.context().newCDPSession(page);
  let last = null;
  let frames = 0;
  let written = 0;
  const ff = spawn(FF, [
    "-y", "-loglevel", "error",
    "-f", "image2pipe", "-vcodec", "mjpeg", "-framerate", String(FPS), "-i", "-",
    "-an", "-c:v", "libx264", "-preset", "veryfast", "-crf", "17", "-pix_fmt", "yuv420p",
    "-vf", `scale=${w}:${h}`, "-r", String(FPS), "-movflags", "+faststart", out,
  ]);
  ff.stderr.on("data", (d) => process.stderr.write("[ffmpeg] " + d));
  cdp.on("Page.screencastFrame", ({ data, sessionId }) => {
    last = Buffer.from(data, "base64");
    frames++;
    cdp.send("Page.screencastFrameAck", { sessionId }).catch(() => {});
  });
  await cdp.send("Page.startScreencast", { format: "jpeg", quality: 92, maxWidth: w, maxHeight: h, everyNthFrame: 1 });
  const t0 = Date.now();
  while (!last && Date.now() - t0 < 10000) await sleep(50);
  if (!last) throw new Error("no screencast frames");
  let stopped = false;
  const timer = setInterval(() => {
    if (last && !stopped) {
      ff.stdin.write(last);
      written++;
    }
  }, 1000 / FPS);
  return {
    async stop() {
      stopped = true;
      clearInterval(timer);
      await cdp.send("Page.stopScreencast").catch(() => {});
      ff.stdin.end();
      await new Promise((res) => ff.on("close", res));
      const s = { frames, written, seconds: +(written / FPS).toFixed(1) };
      log("saved", out, JSON.stringify(s));
      return s;
    },
  };
}

async function scrollTo(page, y, ms) {
  await page.evaluate(
    ({ y, ms }) =>
      new Promise((res) => {
        const y0 = window.scrollY;
        const t0 = performance.now();
        const ease = (t) => (t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t);
        const step = () => {
          const t = Math.min(1, (performance.now() - t0) / ms);
          window.scrollTo(0, y0 + (y - y0) * ease(t));
          if (t < 1) requestAnimationFrame(step);
          else res();
        };
        requestAnimationFrame(step);
      }),
    { y, ms }
  );
}

async function clickText(page, sel, re) {
  return page.evaluate(
    ({ sel, re }) => {
      const r = new RegExp(re);
      const el = [...document.querySelectorAll(sel)].find((e) => r.test(e.textContent || ""));
      if (!el) return false;
      el.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      return true;
    },
    { sel, re: re.source }
  );
}

module.exports = { withBrowser, newPage, startRecording, sleep, scrollTo, clickText, log, FF, FPS };

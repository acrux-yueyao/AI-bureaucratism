// Headless-Chrome screen recorder: CDP screencast → JPEG frames → ffmpeg (H.264, CFR 30fps).
// Playwright's own recordVideo hangs with the system Chrome channel here, so we
// pull frames ourselves and pace them at a constant rate.
const { chromium } = require("playwright-core");
const { spawn } = require("child_process");
const FF = require("ffmpeg-static");

const FPS = 30;
const W = 1920;
const H = 1080;

const log = (...a) => process.stderr.write(`[${new Date().toISOString().slice(11, 19)}] ${a.join(" ")}\n`);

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

async function newPage(browser) {
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1, locale: "en-US" });
  const page = await ctx.newPage();
  page.on("response", (r) => {
    if (r.status() >= 400) log("http", r.status(), r.url().slice(0, 100));
  });
  return page;
}

async function startRecording(page, out) {
  const cdp = await page.context().newCDPSession(page);
  let last = null;
  let frames = 0;
  let written = 0;
  const ff = spawn(FF, [
    "-y", "-loglevel", "error",
    "-f", "image2pipe", "-vcodec", "mjpeg", "-framerate", String(FPS), "-i", "-",
    "-an", "-c:v", "libx264", "-preset", "veryfast", "-crf", "17", "-pix_fmt", "yuv420p",
    "-r", String(FPS), "-movflags", "+faststart", out,
  ]);
  ff.stderr.on("data", (d) => process.stderr.write("[ffmpeg] " + d));
  cdp.on("Page.screencastFrame", ({ data, sessionId }) => {
    last = Buffer.from(data, "base64");
    frames++;
    cdp.send("Page.screencastFrameAck", { sessionId }).catch(() => {});
  });
  await cdp.send("Page.startScreencast", { format: "jpeg", quality: 92, maxWidth: W, maxHeight: H, everyNthFrame: 1 });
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

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// smooth scroll of the window over `ms` milliseconds (eased)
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

// click the first element whose text matches, bypassing Playwright's hit-target checks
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

async function waitForText(page, text, timeout) {
  await page.waitForFunction((t) => document.body.innerText.includes(t), text, { timeout });
}

module.exports = { withBrowser, newPage, startRecording, sleep, scrollTo, clickText, waitForText, log, FF, FPS, W, H };

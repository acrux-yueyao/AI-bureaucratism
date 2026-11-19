// Contact sheet for picking cut points: node sheet.js raw/hall-wide.mp4 [everyNsec] [cols]
// → sheets/<name>.png with a frame every N seconds, numbered by seconds.
const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");
const FF = require("ffmpeg-static");

const [src, everyArg, colsArg] = process.argv.slice(2);
const every = Number(everyArg || 4);
const cols = Number(colsArg || 6);
fs.mkdirSync("sheets", { recursive: true });

let probe = "";
try {
  execFileSync(FF, ["-hide_banner", "-i", src], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
} catch (e) {
  probe = String(e.stderr || ""); // ffmpeg exits 1 when no output is given; the probe text is in stderr
}
const m = /Duration: (\d+):(\d+):([\d.]+)/.exec(probe);
const dur = m ? +m[1] * 3600 + +m[2] * 60 + +m[3] : 0;
const n = Math.ceil(dur / every);
const rows = Math.ceil(n / cols);
const font = "/System/Library/Fonts/Supplemental/Courier New Bold.ttf";
const label = fs.existsSync(font)
  ? `,drawtext=fontfile='${font}':text='%{eif\\:t\\:d}s':x=12:y=12:fontsize=34:fontcolor=white:box=1:boxcolor=black@0.6:boxborderw=8`
  : "";
const out = path.join("sheets", path.basename(src, ".mp4") + ".png");
execFileSync(FF, [
  "-hide_banner", "-loglevel", "error", "-y", "-i", src,
  "-vf", `fps=1/${every}${label},scale=480:-1,tile=${cols}x${rows}:padding=4:color=0x202020`,
  "-frames:v", "1", out,
]);
console.log(`${src}: ${dur.toFixed(1)}s → ${out} (${n} frames, every ${every}s, ${cols} per row)`);

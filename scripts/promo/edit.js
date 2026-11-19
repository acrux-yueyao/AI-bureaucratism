// Assemble the promo from plan.json:
//   [{ "card": "c0", "dur": 3.5 }, { "src": "raw/hall-wide.mp4", "ss": 12, "t": 9, "speed": 1 }, ...]
// Each item → seg/NN.mp4 (1920×1080, 30 fps, H.264). Segments are joined with
// 0.5 s crossfades (xfade), then a silent stereo track is added so every player
// treats it as a normal video. Output: out/<name>.mp4
const { execFileSync } = require("child_process");
const fs = require("fs");
const FF = require("ffmpeg-static");

const name = process.argv[2] || "promo";
const plan = JSON.parse(fs.readFileSync("plan.json", "utf8"));
fs.mkdirSync("seg", { recursive: true });
fs.mkdirSync("out", { recursive: true });
const run = (args) => execFileSync(FF, ["-hide_banner", "-loglevel", "error", "-y", ...args], { stdio: ["ignore", "inherit", "inherit"] });
const ENC = ["-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p", "-r", "30", "-an"];

const segs = [];
plan.forEach((it, i) => {
  const out = `seg/${String(i).padStart(2, "0")}.mp4`;
  let dur;
  if (it.card) {
    dur = it.dur ?? 3.5;
    run(["-loop", "1", "-framerate", "30", "-i", `cards/${it.card}.png`, "-t", String(dur), "-vf", "scale=1920:1080,format=yuv420p", ...ENC, out]);
  } else {
    const speed = it.speed ?? 1;
    dur = +(it.t / speed).toFixed(3);
    const vf = [`setpts=PTS/${speed}`, "scale=1920:1080", "fps=30"].join(",");
    run(["-ss", String(it.ss), "-t", String(it.t), "-i", it.src, "-vf", vf, "-t", String(dur), ...ENC, out]);
  }
  segs.push({ out, dur });
  console.log(`seg ${i}: ${it.card ?? it.src} ${dur}s`);
});

// crossfade chain
const X = 0.5;
const inputs = segs.flatMap((s) => ["-i", s.out]);
let filter = "";
let prev = "[0:v]";
let offset = 0;
for (let i = 1; i < segs.length; i++) {
  offset += segs[i - 1].dur - X;
  const label = i === segs.length - 1 ? "[v]" : `[x${i}]`;
  filter += `${prev}[${i}:v]xfade=transition=fade:duration=${X}:offset=${offset.toFixed(3)}${label};`;
  prev = label;
}
filter = filter.replace(/;$/, "");
const total = segs.reduce((a, s) => a + s.dur, 0) - X * (segs.length - 1);
const silent = ["-f", "lavfi", "-i", "anullsrc=channel_layout=stereo:sample_rate=48000"];
run([
  ...inputs, ...silent,
  "-filter_complex", filter,
  "-map", "[v]", "-map", `${segs.length}:a`,
  "-c:v", "libx264", "-preset", "slow", "-crf", "18", "-pix_fmt", "yuv420p", "-r", "30",
  "-c:a", "aac", "-b:a", "96k", "-shortest", "-t", total.toFixed(3),
  "-movflags", "+faststart", `out/${name}.mp4`,
]);
console.log(`→ out/${name}.mp4  ${total.toFixed(1)}s, ${segs.length} segments`);

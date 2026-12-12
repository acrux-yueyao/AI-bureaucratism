// Social cut with text overlays: node editv.js <plan.json> <outname>
// plan: { "w":1080, "h":1920, "x":0.4, "items":[ { "src":"raw/cine-v.mp4", "ss":1, "t":4.5, "speed":1, "ov":"ov/o1-en-v.png" }, ... ] }
// Each item → seg/NN.mp4 at w×h, 30 fps, overlay faded in/out; joined with xfade; silent AAC track added.
const { execFileSync } = require("child_process");
const fs = require("fs");
const FF = require("ffmpeg-static");

const [planFile, name] = process.argv.slice(2);
const plan = JSON.parse(fs.readFileSync(planFile, "utf8"));
const { w, h } = plan;
const X = plan.x ?? 0.4;
const segDir = `seg-${name}`;
fs.mkdirSync(segDir, { recursive: true });
fs.mkdirSync("out", { recursive: true });
const run = (args) => execFileSync(FF, ["-hide_banner", "-loglevel", "error", "-y", ...args], { stdio: ["ignore", "inherit", "inherit"] });
const ENC = ["-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p", "-r", "30", "-an"];

const segs = [];
plan.items.forEach((it, i) => {
  const out = `${segDir}/${String(i).padStart(2, "0")}.mp4`;
  const speed = it.speed ?? 1;
  const dur = +(it.t / speed).toFixed(3);
  const base = `[0:v]setpts=PTS/${speed},scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h},fps=30[v0]`;
  if (it.ov) {
    const fin = it.fin ?? 0.35;
    const fout = Math.max(0, Math.min(dur - 0.6, it.hold != null ? fin + it.hold : dur));
    const fc = `${base};[1:v]format=rgba,fade=t=in:st=${fin}:d=0.45:alpha=1,fade=t=out:st=${fout.toFixed(3)}:d=0.45:alpha=1[o];[v0][o]overlay=0:0:shortest=1[v]`;
    run(["-ss", String(it.ss), "-t", String(it.t), "-i", it.src, "-loop", "1", "-framerate", "30", "-t", String(dur), "-i", it.ov, "-filter_complex", fc, "-map", "[v]", "-t", String(dur), ...ENC, out]);
  } else {
    run(["-ss", String(it.ss), "-t", String(it.t), "-i", it.src, "-filter_complex", `${base.replace("[v0]", "[v]")}`, "-map", "[v]", "-t", String(dur), ...ENC, out]);
  }
  segs.push({ out, dur });
  console.log(`seg ${i}: ${it.src} ss=${it.ss} t=${it.t} → ${dur}s${it.ov ? " + " + it.ov : ""}`);
});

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
run([
  ...inputs, "-f", "lavfi", "-i", "anullsrc=channel_layout=stereo:sample_rate=48000",
  "-filter_complex", filter, "-map", "[v]", "-map", `${segs.length}:a`,
  "-c:v", "libx264", "-preset", "slow", "-crf", "18", "-pix_fmt", "yuv420p", "-r", "30",
  "-c:a", "aac", "-b:a", "96k", "-shortest", "-t", total.toFixed(3), "-movflags", "+faststart", `out/${name}.mp4`,
]);
console.log(`→ out/${name}.mp4  ${total.toFixed(1)}s  ${w}×${h}`);

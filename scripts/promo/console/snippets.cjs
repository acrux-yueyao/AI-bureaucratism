// Extracts the real source excerpts shown on /console from lib/*.ts, so the
// code on screen is the code that runs. Re-run after editing those files:
//   node scripts/promo/console/snippets.cjs
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "../../..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8").split("\n");

// [file, [[from, to], ...]] — 1-based inclusive line ranges; ranges are joined with "// …".
const PLAN = {
  identity: {
    file: "lib/agents.ts",
    label: "subject layer · 13 agents · identity only",
    ranges: [
      [3, 7],
      [123, 137],
    ],
  },
  call: {
    file: "lib/engine.ts",
    label: "one visitor at a window = one streamed model call",
    ranges: [[76, 89]],
  },
  memo: {
    file: "lib/engine.ts",
    label: "routeMemo · how the desks talk to each other",
    ranges: [
      [114, 128],
      [149, 158],
    ],
  },
  tools: {
    file: "lib/tools.ts",
    label: "the channels · each description says what, never when",
    ranges: [
      [78, 80],
      [97, 99],
      [110, 112],
    ],
  },
  rules: {
    file: "lib/agents.ts",
    label: "standing rules of the organization",
    ranges: [
      [336, 337],
      [369, 370],
    ],
  },
};

function dedent(lines) {
  const ind = Math.min(
    ...lines.filter((l) => l.trim()).map((l) => l.match(/^\s*/)[0].length)
  );
  return lines.map((l) => l.slice(ind));
}

const out = {};
for (const [key, p] of Object.entries(PLAN)) {
  const src = read(p.file);
  const chunks = p.ranges.map(([a, b]) => dedent(src.slice(a - 1, b)));
  const lines = [];
  chunks.forEach((c, i) => {
    if (i > 0) lines.push("// …");
    lines.push(...c);
  });
  out[key] = { file: p.file, label: p.label, lines };
}

const dest = path.join(ROOT, "app/console/snippets.json");
fs.mkdirSync(path.dirname(dest), { recursive: true });
fs.writeFileSync(dest, JSON.stringify(out, null, 2) + "\n");
for (const [k, v] of Object.entries(out)) console.log(k, v.file, v.lines.length, "lines");

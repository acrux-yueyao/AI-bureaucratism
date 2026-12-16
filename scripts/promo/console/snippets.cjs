// Extracts the real source excerpts shown on /console from the codebase, so the
// code on screen is the code that runs. Re-run after editing those files:
//   node scripts/promo/console/snippets.cjs
// Each part is a 1-based inclusive line range plus a string the range must
// contain; if a file has drifted, the script stops instead of showing the
// wrong lines. Parts are joined with "// …".
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "../../..");
const cache = {};
const read = (f) => (cache[f] ??= fs.readFileSync(path.join(ROOT, f), "utf8").split("\n"));

const PLAN = {
  redline: {
    label: "the rule every agent definition is written under",
    parts: [["lib/agents.ts", 3, 7, "EXPERIMENTAL RED LINE"]],
  },
  identity: {
    label: "subject layer · 13 agents · identity only · window 02",
    parts: [["lib/agents.ts", 73, 88, 'id: "shouli"']],
  },
  model: {
    label: "each desk is one streamed Claude call",
    parts: [
      ["app/api/window/route.ts", 11, 11, "claude-sonnet-5"],
      ["app/api/window/route.ts", 81, 81, "anthropicAdapter({ apiKey, model: MODEL })"],
      ["lib/llm.ts", 98, 100, "client.messages.stream(req)"],
    ],
  },
  call: {
    label: "one visitor at a window = one model call with the desk's tools",
    parts: [["lib/engine.ts", 76, 89, "ctx.adapter.start({"]],
  },
  memo: {
    label: "routeMemo · how the desks talk to each other",
    parts: [
      ["lib/engine.ts", 114, 128, "async function routeMemo("],
      ["lib/engine.ts", 149, 158, "await runAgent(ctx, to, situation, depth + 1)"],
    ],
  },
  tools: {
    label: "the channels · each description says what, never when",
    parts: [
      ["lib/tools.ts", 78, 80, 'name: "consult_internal"'],
      ["lib/tools.ts", 97, 99, 'name: "escalate"'],
      ["lib/tools.ts", 110, 112, 'name: "assign_work"'],
    ],
  },
  conditions: {
    label: "standing rules · paper trail, accountability, hierarchy",
    parts: [["lib/agents.ts", 324, 335, "ablation.paperTrail"]],
  },
  noscript: {
    label: "the last lines of every officer's system prompt",
    parts: [["lib/agents.ts", 367, 370, "[How you work]"]],
  },
};

function dedent(lines) {
  const ind = Math.min(...lines.filter((l) => l.trim()).map((l) => l.match(/^\s*/)[0].length));
  return lines.map((l) => l.slice(ind));
}

const out = {};
for (const [key, p] of Object.entries(PLAN)) {
  const lines = [];
  const files = [];
  p.parts.forEach(([file, a, b, expect], i) => {
    const chunk = read(file).slice(a - 1, b);
    if (!chunk.join("\n").includes(expect)) {
      throw new Error(`${key}: ${file}:${a}-${b} no longer contains ${JSON.stringify(expect)} — update the line range`);
    }
    if (!files.includes(file)) files.push(file);
    if (i > 0) lines.push("// …");
    lines.push(...dedent(chunk));
  });
  out[key] = { file: files.join(" · "), label: p.label, lines };
}

const dest = path.join(ROOT, "app/console/snippets.json");
fs.mkdirSync(path.dirname(dest), { recursive: true });
fs.writeFileSync(dest, JSON.stringify(out, null, 2) + "\n");
for (const [k, v] of Object.entries(out)) console.log(k.padEnd(10), v.file, v.lines.length, "lines");

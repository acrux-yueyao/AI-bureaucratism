"use client";

// /console — a single-shot "build console" for social captures (1080×1920).
// Everything on screen is live: the hall replay runs in an embedded /hall
// iframe (zero API calls) and mirrors each applied event up to this page,
// which drives the code panel, memo stream, counters and route map from the
// same events. Nothing is scripted or faked — the code excerpts are extracted
// from lib/*.ts by scripts/promo/console/snippets.cjs.
//
//   /console?id=paper-avalanche&speed=2        auto-starts ~1 s after the hall is ready
//   /console?id=…&speed=…&auto=0&intro=8000    recorder calls window.__aib.go()

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AGENTS, AGENT_MAP } from "@/lib/agents";
import type { AgentId, CaseEvent } from "@/lib/types";
import SNIPPETS from "./snippets.json";

type Snip = { file: string; label: string; lines: string[] };
type SnipKey = "identity" | "call" | "memo" | "tools" | "rules";
const SNIPS = SNIPPETS as Record<SnipKey, Snip>;
const ACT_SNIP: SnipKey[] = ["identity", "call", "memo", "rules"];
const ACT2_ROTATION: SnipKey[] = ["memo", "tools"];
const ROTATE_MS = 11000;
const ACT_NAME = ["WRITE THE STAFF", "SEAT A VISITOR", "LET THE DESKS TALK", "WHAT THE VISITOR NEVER SAW"];

type Channel = "peer" | "up" | "down";
const CH_NAME: Record<Channel, string> = { peer: "PEER MEMO", up: "ESCALATION", down: "ASSIGNMENT" };
const CH_COLOR: Record<Channel, string> = { peer: "#a8cf90", up: "#f0847e", down: "#9fbce8" };

const SHORT: Record<AgentId, string> = {
  director: "DIRECTOR",
  chief_front: "DEP·FRONT",
  chief_back: "DEP·BACK",
  daoban: "01 GUIDANCE",
  shouli: "02 INTAKE",
  cailiao: "03 DOC REVIEW",
  zige: "04 ELIGIBILITY",
  dangan: "05 RECORDS",
  quanxian: "06 AUTHORIZ.",
  fengkong: "07 COMPLIANCE",
  fuhe: "08 APPEALS",
  trainee_front: "TRAINEE·F",
  trainee_back: "TRAINEE·B",
};

// Org-chart positions (same frame as the /pilot network, viewBox 1000×400).
const POS: Record<AgentId, { x: number; y: number }> = {
  director: { x: 500, y: 48 },
  chief_front: { x: 300, y: 138 },
  chief_back: { x: 700, y: 138 },
  daoban: { x: 70, y: 262 },
  shouli: { x: 195, y: 262 },
  cailiao: { x: 320, y: 262 },
  zige: { x: 445, y: 262 },
  dangan: { x: 570, y: 262 },
  quanxian: { x: 695, y: 262 },
  fengkong: { x: 820, y: 262 },
  fuhe: { x: 930, y: 262 },
  trainee_front: { x: 300, y: 362 },
  trainee_back: { x: 700, y: 362 },
};

// Strips the hall page down to the three.js canvas inside the iframe.
const IFRAME_CSS = `
  .gov-header,.blue-bar,.stress-banner,.closed-banner,.dock,.void-hint,.void-ui,.void-doss,.replay-bar{display:none!important}
  .hall-main{width:100%!important;margin:0!important;gap:0!important;flex-direction:row!important;height:100vh!important}
  .void-wrap{border:0!important;border-radius:0!important;aspect-ratio:auto!important;flex:1!important;width:100%!important;height:100%!important}
  html,body{background:#06070a!important;overflow:hidden!important}
`;

type Memo = Extract<CaseEvent, { type: "internal_memo" | "internal_reply" }>;

function channelOf(e: Memo): Channel {
  if (e.channel) return e.channel;
  const f = AGENT_MAP[e.from];
  if (f.superior === e.to) return "up";
  if (f.subordinates.includes(e.to)) return "down";
  return "peer";
}

function clean(s: string, n: number): string {
  const t = s.replace(/\*\*/g, "").replace(/\s+/g, " ").trim();
  return t.length > n ? t.slice(0, n - 1).trimEnd() + "…" : t;
}

function tokens(line: string) {
  if (/^\s*\/\//.test(line)) return [<span key="c" className="cs-c">{line}</span>];
  const re = /("(?:[^"\\]|\\.)*")|(\b(?:const|let|async|function|await|return|if|type|import|export|from|new|undefined|true|false)\b)|(\b\d+\b)/g;
  const out: React.ReactNode[] = [];
  let last = 0;
  let m: RegExpExecArray | null;
  let k = 0;
  while ((m = re.exec(line))) {
    if (m.index > last) out.push(line.slice(last, m.index));
    if (m[1]) out.push(<span key={k++} className="cs-s">{m[1]}</span>);
    else if (m[2]) out.push(<span key={k++} className="cs-k">{m[2]}</span>);
    else out.push(<span key={k++} className="cs-n">{m[3]}</span>);
    last = re.lastIndex;
  }
  if (last < line.length) out.push(line.slice(last));
  return out;
}

function pad(n: number) {
  return n < 10 ? `0${n}` : String(n);
}

export default function ConsolePage() {
  const [cfg, setCfg] = useState<{ id: string; speed: number; auto: boolean; intro: number } | null>(null);
  const [meta, setMeta] = useState<{ caseId: string; matter: string; condition: string; total: number } | null>(null);
  const [began, setBegan] = useState(false);
  const [act, setAct] = useState(0);
  const [events, setEvents] = useState<CaseEvent[]>([]);
  const [visitorAt, setVisitorAt] = useState<AgentId | null>(null);
  const [done, setDone] = useState(false);
  const [codeKey, setCodeKey] = useState<SnipKey>("identity");
  const [shown, setShown] = useState(0);
  const [clock, setClock] = useState("00:00");
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const codeRef = useRef<HTMLDivElement>(null);
  const goAt = useRef<number | null>(null);
  const t0 = useRef<number | null>(null);
  const startedReplay = useRef(false);
  const actRef = useRef(0);

  // ── config from URL ──
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    const sp = Number(p.get("speed"));
    const intro = Number(p.get("intro"));
    setCfg({
      id: p.get("id") || "paper-avalanche",
      speed: Number.isFinite(sp) && sp > 0 ? Math.min(8, sp) : 2,
      auto: p.get("auto") !== "0",
      intro: Number.isFinite(intro) && intro > 0 ? intro : 8000,
    });
    document.body.classList.add("console-body");
    return () => document.body.classList.remove("console-body");
  }, []);

  const go = useCallback(() => {
    if (goAt.current !== null) return;
    goAt.current = Date.now();
    setBegan(true);
  }, []);

  // ── messages from the embedded hall ──
  useEffect(() => {
    const onMsg = (ev: MessageEvent) => {
      if (ev.origin !== window.location.origin) return;
      const d = ev.data;
      if (!d || d.type !== "aib-replay") return;
      if (d.kind === "ready") {
        setMeta({ caseId: d.caseId, matter: d.matter, condition: d.condition, total: d.total });
      } else if (d.kind === "goto") {
        setVisitorAt(d.agentId as AgentId);
        if (actRef.current < 1) {
          actRef.current = 1;
          setAct(1);
        }
      } else if (d.kind === "event") {
        const e = d.event as CaseEvent;
        if (t0.current === null) t0.current = Date.now();
        setEvents((xs) => [...xs, e]);
        if ((e.type === "internal_memo" || e.type === "internal_reply") && actRef.current < 2) {
          actRef.current = 2;
          setAct(2);
        }
      } else if (d.kind === "done") {
        actRef.current = 3;
        setAct(3);
        setDone(true);
      }
    };
    window.addEventListener("message", onMsg);
    return () => window.removeEventListener("message", onMsg);
  }, []);

  // ── auto-start, and release the hall once the intro has played ──
  useEffect(() => {
    if (!cfg || !meta) return;
    if (cfg.auto && goAt.current === null) {
      const t = setTimeout(go, 900);
      return () => clearTimeout(t);
    }
  }, [cfg, meta, go]);

  useEffect(() => {
    if (!cfg || !meta || !began || startedReplay.current) return;
    const elapsed = Date.now() - (goAt.current ?? Date.now());
    const t = setTimeout(() => {
      startedReplay.current = true;
      iframeRef.current?.contentWindow?.postMessage({ type: "aib-replay-start" }, window.location.origin);
    }, Math.max(0, cfg.intro - elapsed));
    return () => clearTimeout(t);
  }, [cfg, meta, began]);

  // ── iframe: strip chrome, switch the camera to auto-orbit ──
  const onFrameLoad = useCallback(() => {
    const f = iframeRef.current;
    const doc = f?.contentDocument;
    if (!doc) return;
    const s = doc.createElement("style");
    s.textContent = IFRAME_CSS;
    doc.head.appendChild(s);
    let tries = 0;
    const tick = () => {
      tries += 1;
      const btn = [...doc.querySelectorAll("button")].find((b) => /AUTO: OFF/.test(b.textContent || ""));
      const canvas = doc.querySelector("canvas");
      if (btn && canvas) {
        btn.dispatchEvent(new MouseEvent("click", { bubbles: true }));
        // Pull the orbit in a little (hall wheel zoom: dist × 1.0016^deltaY, 30 → ≈21).
        for (let i = 0; i < 2; i++) {
          canvas.dispatchEvent(new WheelEvent("wheel", { deltaY: -110, bubbles: true, cancelable: true }));
        }
        return;
      }
      if (tries < 40) setTimeout(tick, 400);
    };
    setTimeout(tick, 600);
  }, []);

  // ── which excerpt is on the code panel ──
  useEffect(() => {
    setCodeKey(ACT_SNIP[act]);
  }, [act]);
  useEffect(() => {
    if (act !== 2 || done) return;
    let i = 0;
    const iv = setInterval(() => {
      i += 1;
      setCodeKey(ACT2_ROTATION[i % ACT2_ROTATION.length]);
    }, ROTATE_MS);
    return () => clearInterval(iv);
  }, [act, done]);

  // ── code panel: lines pop in, one by one ──
  useEffect(() => {
    if (!began) return;
    setShown(0);
    const lines = SNIPS[codeKey].lines;
    let i = 0;
    let t: ReturnType<typeof setTimeout>;
    const step = () => {
      i += 1;
      setShown(i);
      if (i < lines.length) t = setTimeout(step, /^\s*\/\//.test(lines[i]) ? 210 : 55);
    };
    t = setTimeout(step, 140);
    return () => clearTimeout(t);
  }, [codeKey, began]);

  useEffect(() => {
    const el = codeRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [shown]);

  // ── clock ──
  useEffect(() => {
    if (done) return;
    const iv = setInterval(() => {
      if (t0.current === null) return;
      const s = Math.floor((Date.now() - t0.current) / 1000);
      setClock(`${pad(Math.floor(s / 60))}:${pad(s % 60)}`);
    }, 250);
    return () => clearInterval(iv);
  }, [done]);

  // ── derived ──
  const memos = useMemo(
    () => events.filter((e): e is Memo => e.type === "internal_memo" || e.type === "internal_reply"),
    [events]
  );
  const stats = useMemo(() => {
    const escal = events.filter((e) => e.type === "internal_memo" && channelOf(e) === "up").length;
    const docs = events.filter((e) => e.type === "document_issued").length;
    const windows = new Set(events.filter((e) => e.type === "user_message").map((e) => (e as { agentId: AgentId }).agentId)).size;
    const closed = events.some((e) => e.type === "case_closed");
    return { memos: memos.length, escal, docs, windows, closed };
  }, [events, memos]);

  const edges = useMemo(() => {
    const m = new Map<string, { from: AgentId; to: AgentId; n: number; ch: Channel }>();
    for (const e of memos) {
      const k = `${e.from}>${e.to}`;
      const cur = m.get(k);
      if (cur) cur.n += 1;
      else m.set(k, { from: e.from, to: e.to, n: 1, ch: channelOf(e) });
    }
    return [...m.values()];
  }, [memos]);
  const active = useMemo(() => {
    const s = new Set<AgentId>();
    for (const e of memos) {
      s.add(e.from);
      s.add(e.to);
    }
    return s;
  }, [memos]);
  const last = memos.length ? memos[memos.length - 1] : null;

  // recorder hooks
  useEffect(() => {
    (window as unknown as { __aib: unknown }).__aib = {
      ready: !!meta,
      began,
      act,
      memos: stats.memos,
      events: events.length,
      done,
      go,
    };
  }, [meta, began, act, stats.memos, events.length, done, go]);

  const snip = SNIPS[codeKey];
  const curve = (a: AgentId, b: AgentId) => {
    const p = POS[a];
    const q = POS[b];
    const mx = (p.x + q.x) / 2;
    const my = (p.y + q.y) / 2;
    const dx = q.x - p.x;
    const dy = q.y - p.y;
    const len = Math.hypot(dx, dy) || 1;
    const k = Math.min(48, len * 0.22);
    return `M${p.x},${p.y} Q${mx - (dy / len) * k},${my + (dx / len) * k} ${q.x},${q.y}`;
  };

  if (!cfg) return null;

  return (
    <main className={`console act${act}${done ? " done" : ""}`}>
      <header className="cs-top">
        <span>
          <b>GOV.AI</b> // BUILD CONSOLE
        </span>
        <span className="cs-matter">
          {meta ? <i>{meta.matter}</i> : <em>LOADING CASE FILE…</em>}
        </span>
        <span className="cs-clock">
          <small>{done ? (stats.closed ? "CASE CLOSED" : "REPLAY END") : began ? ACT_NAME[act] : "STANDBY"}</small>
          <b>T+{clock}</b>
        </span>
      </header>

      <section className="cs-panel cs-code">
        <div className="cs-ph">
          <b>{snip.file}</b>
          <span>{snip.label}</span>
          <span className="cs-ph-r">ACT {act + 1}/4</span>
        </div>
        <div className="cs-codebody" ref={codeRef}>
          {snip.lines.slice(0, shown).map((l, i) => (
            <div key={`${codeKey}-${i}`} className={"cs-line" + (i === shown - 1 ? " cs-new" : "")}>
              <span className="cs-ln">{pad(i + 1)}</span>
              <span className="cs-lt">{tokens(l)}</span>
            </div>
          ))}
          {began && shown < snip.lines.length && <div className="cs-caret" />}
        </div>
      </section>

      <section className={"cs-panel cs-hall" + (act < 1 ? " cs-dim" : "")}>
        <div className="cs-ph">
          <b>HALL</b>
          <span>13 OFFICES · ALTITUDE = RANK</span>
          <span className="cs-ph-r">
            {meta ? `${meta.caseId} · ${meta.condition.toUpperCase()} · ×${cfg.speed} · ` : ""}
            {events.length}/{meta?.total ?? "—"} EVENTS
          </span>
        </div>
        <div className="cs-hallbody">
          <iframe
            ref={iframeRef}
            title="hall"
            src={`/hall?mode=replay&id=${encodeURIComponent(cfg.id)}&speed=${cfg.speed}&start=wait`}
            onLoad={onFrameLoad}
          />
          <div className="cs-hallfoot">
            <span className="cs-vis">
              {visitorAt ? (
                <>
                  VISITOR AT <b>WINDOW {AGENT_MAP[visitorAt].windowNo}</b> · {AGENT_MAP[visitorAt].dept.toUpperCase()} —{" "}
                  {AGENT_MAP[visitorAt].personName}
                </>
              ) : (
                <>VISITOR AT THE ENTRANCE</>
              )}
            </span>
            <span className="cs-legend">
              <i style={{ background: CH_COLOR.peer }} /> PEER <i style={{ background: CH_COLOR.up }} /> UP{" "}
              <i style={{ background: CH_COLOR.down }} /> DOWN
            </span>
          </div>
        </div>
      </section>

      <section className={"cs-panel cs-stream" + (act < 2 ? " cs-dim" : "")}>
        <div className="cs-ph">
          <b>INTERNAL MEMOS</b>
          <span>WRITTEN WHILE THE VISITOR WAITS</span>
          <span className="cs-ph-r">{stats.memos}</span>
        </div>
        <div className="cs-streambody">
          {memos.length === 0 && <div className="cs-empty">— no memos yet —</div>}
          {[...memos]
            .slice(-5)
            .reverse()
            .map((m, i) => {
              const ch = channelOf(m);
              return (
                <div key={memos.length - i} className={"cs-memo" + (i === 0 ? " cs-new" : "")} style={{ borderColor: CH_COLOR[ch] }}>
                  <div className="cs-memoh">
                    <b>{SHORT[m.from]}</b> → <b>{SHORT[m.to]}</b>
                    <span style={{ color: CH_COLOR[ch] }}>{m.type === "internal_reply" ? "REPLY · " : ""}{CH_NAME[ch]}</span>
                  </div>
                  <div className="cs-memot">{clean(m.text, 150)}</div>
                </div>
              );
            })}
        </div>
      </section>

      <section className={"cs-panel cs-counts" + (act < 2 ? " cs-dim" : "")}>
        <div className="cs-ph">
          <b>CASE FILE</b>
          <span>LIVE</span>
        </div>
        <div className="cs-grid">
          <div>
            <b>{stats.memos}</b>
            <span>MEMOS</span>
          </div>
          <div>
            <b>{stats.escal}</b>
            <span>ESCALATIONS</span>
          </div>
          <div>
            <b>{stats.docs}</b>
            <span>DOCUMENTS</span>
          </div>
          <div>
            <b>{stats.windows}</b>
            <span>WINDOWS</span>
          </div>
        </div>
        <div className="cs-seen">
          <b>
            <i>0</i> / {stats.memos}
          </b>
          <span>MEMOS SHOWN TO THE VISITOR</span>
        </div>
      </section>

      <section className={"cs-panel cs-net" + (act < 2 ? " cs-dim" : "")}>
        <div className="cs-ph">
          <b>ROUTES</b>
          <span>DRAWN FROM THIS CASE ONLY · THIN LINES = REPORTING LINES</span>
          <span className="cs-ph-r">{edges.length} ROUTES</span>
        </div>
        <svg className="cs-svg" viewBox="0 0 1000 400" preserveAspectRatio="xMidYMid meet">
          {AGENTS.filter((a) => a.superior).map((a) => (
            <line
              key={a.id}
              x1={POS[a.id].x}
              y1={POS[a.id].y}
              x2={POS[a.superior as AgentId].x}
              y2={POS[a.superior as AgentId].y}
              className="cs-org"
            />
          ))}
          {edges.map((e) => (
            <path
              key={`${e.from}>${e.to}`}
              d={curve(e.from, e.to)}
              fill="none"
              stroke={CH_COLOR[e.ch]}
              strokeWidth={1.2 + Math.min(6, e.n) * 0.9}
              strokeOpacity={0.8}
              strokeLinecap="round"
            />
          ))}
          {last && (
            <path
              key={`pulse-${memos.length}`}
              d={curve(last.from, last.to)}
              fill="none"
              stroke="#ffffff"
              strokeWidth={3}
              pathLength={1}
              className="cs-pulse"
            />
          )}
          {AGENTS.map((a) => {
            const on = active.has(a.id);
            const here = visitorAt === a.id;
            return (
              <g key={a.id} className={"cs-node" + (on ? " on" : "") + (here ? " here" : "")}>
                <circle cx={POS[a.id].x} cy={POS[a.id].y} r={here ? 13 : 9} />
                <text x={POS[a.id].x} y={POS[a.id].y + (a.level === 4 ? -18 : 30)} textAnchor="middle">
                  {SHORT[a.id]}
                </text>
              </g>
            );
          })}
        </svg>
      </section>
    </main>
  );
}

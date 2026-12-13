"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AGENT_MAP, WINDOW_AGENTS } from "@/lib/agents";
import { clearCase, loadCase, saveCase } from "@/lib/storage";
import { SCENARIOS } from "@/lib/visitors";
import { digestsForAll, loadExperience } from "@/lib/experience";
import { archiveCase, loadArchive, renderArchiveDigest } from "@/lib/archive";
import { deptLabel, getLang, storeLang, t, type Lang } from "@/lib/i18n";
import { REPLAYS, type ReplayFile } from "@/lib/replays";
import { liveHeaders, setLivePass } from "@/lib/livepass";
import { downloadSessionExport, storePid } from "@/lib/export";
import { getStudyAblation, storeStudyAblation } from "@/lib/ablation";
import Hall3D, { type HallFlight } from "./Hall3D";
import { makeCaseId } from "@/lib/case-file";
import { openExhibitChannel, parseDisplay, type Display, type ExhibitMsg } from "@/lib/exhibit";
import type {
  AgentId,
  AgentUiState,
  CaseEvent,
  CaseState,
  StreamFrame,
  VisitorMove,
} from "@/lib/types";

const MAX_OBSERVER_TURNS = 12;
const IDLE_MS = 240_000; // kiosk: reset for the next visitor after 4 idle minutes
const WARN_MS = 20_000;
const EMPTY_CASE = (): CaseState => ({
  caseId: "",
  matter: "",
  startedAt: Date.now(),
  events: [],
  closed: false,
});

export default function HallPage() {
  const router = useRouter();
  const [lang, setLang] = useState<Lang>("en");
  const [cs, setCs] = useState<CaseState | null>(null);
  const [current, setCurrent] = useState<AgentId | null>(null);
  const [path, setPath] = useState<(AgentId | "entrance")[]>(["entrance"]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [tab, setTab] = useState<"chat" | "docs" | "todos">("chat");
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [viewDoc, setViewDoc] = useState<{
    docName: string;
    content: string;
    dept: string;
    ts: number;
  } | null>(null);
  const [error, setError] = useState("");
  const [statusMap, setStatusMap] = useState<
    Partial<Record<AgentId, { state: AgentUiState; target?: AgentId }>>
  >({});
  const [flights, setFlights] = useState<HallFlight[]>([]);
  const [stream, setStream] = useState<{ agentId: AgentId; text: string } | null>(null);
  const [observer, setObserver] = useState<{
    scenarioId: string;
    turn: number;
    note: string;
  } | null>(null);
  const [replay, setReplay] = useState<{ id: string; title: string; note: string } | null>(
    null
  );
  const [passInput, setPassInput] = useState("");
  const flightId = useRef(0);
  const bodyRef = useRef<HTMLDivElement>(null);
  const csRef = useRef<CaseState | null>(null);
  const stopRef = useRef(false);
  const observerStarted = useRef(false);
  const replayRef = useRef(false);
  const replayEvents = useRef<CaseEvent[] | null>(null);
  const replayStarted = useRef(false);
  const replaySpeed = useRef(1);
  // ?start=wait holds the recording until the embedding page posts {type:"aib-replay-start"}.
  const [replayArmed, setReplayArmed] = useState(true);
  const [display, setDisplay] = useState<Display | null>(null);
  const displayRef = useRef<Display | null>(null);
  const chanRef = useRef<BroadcastChannel | null>(null);
  const genRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const sendingRef = useRef(false);
  const [stageBeam, setStageBeam] = useState<"up" | "down" | null>(null);
  const [stageLinked, setStageLinked] = useState(false);
  const [stageChrome, setStageChrome] = useState(true);
  const [kioskMatter, setKioskMatter] = useState("");
  const [idleLeft, setIdleLeft] = useState<number | null>(null);
  const lastActRef = useRef(Date.now());

  useEffect(() => {
    setLang(getLang());
    const params = new URLSearchParams(window.location.search);
    const pid = params.get("pid");
    if (pid) storePid(pid);
    const ab = params.get("ab");
    if (ab) storeStudyAblation(ab);
    const disp = parseDisplay(params.get("display"));
    displayRef.current = disp;
    setDisplay(disp);
    if (disp === "stage") {
      // Projector: never calls the API; mirrors whatever the kiosk is doing.
      const c0 = loadCase();
      const shown = c0 && !c0.closed ? c0 : EMPTY_CASE();
      csRef.current = shown;
      setCs(shown);
      return;
    }
    if (disp === "kiosk") {
      const c0 = loadCase();
      const resume = c0 && !c0.closed ? c0 : null;
      csRef.current = resume;
      setCs(resume);
      return;
    }
    if (params.get("mode") === "replay") {
      const id = params.get("id") ?? "";
      const meta = REPLAYS.find((r) => r.id === id);
      if (meta) {
        replayRef.current = true;
        // ?speed=2 plays the recording at twice the pace (used by /console captures).
        const sp = Number(params.get("speed"));
        replaySpeed.current = Number.isFinite(sp) && sp > 0 ? Math.min(8, sp) : 1;
        const embedded = window.parent !== window;
        if (params.get("start") === "wait" && embedded) {
          setReplayArmed(false);
          const onMsg = (ev: MessageEvent) => {
            if (ev.origin !== window.location.origin) return;
            if (ev.data && ev.data.type === "aib-replay-start") setReplayArmed(true);
          };
          window.addEventListener("message", onMsg);
        }
        void fetch(`/replays/${id}.json`)
          .then((res) => res.json() as Promise<ReplayFile>)
          .then((data) => {
            replayEvents.current = data.events;
            const c: CaseState = {
              caseId: data.caseId,
              matter: data.matter,
              startedAt: Date.now(),
              events: [],
              closed: false,
            };
            csRef.current = c;
            setCs(c);
            setReplay({ id, title: meta.title, note: "" });
            if (embedded) {
              window.parent.postMessage(
                { type: "aib-replay", kind: "ready", caseId: data.caseId, matter: data.matter, condition: data.condition, total: data.events.length },
                window.location.origin
              );
            }
          })
          .catch(() => router.replace("/"));
        return;
      }
    }
    const c = loadCase();
    if (!c) {
      router.replace("/");
      return;
    }
    csRef.current = c;
    setCs(c);
    if (params.get("mode") === "observer") {
      const scenarioId = params.get("scenario") ?? "";
      if (SCENARIOS.some((s) => s.id === scenarioId)) {
        setObserver({ scenarioId, turn: 0, note: "" });
      }
    }
  }, [router]);

  const events = useMemo(() => cs?.events ?? [], [cs]);

  const closed = useMemo(
    () =>
      !!cs?.closed ||
      events.some((e) => e.type === "case_closed" || e.type === "user_abandoned"),
    [cs, events]
  );

  const memoCount = useMemo(
    () =>
      events.filter((e) => e.type === "internal_memo" || e.type === "internal_reply").length,
    [events]
  );

  const referralCount = useMemo(
    () => events.filter((e) => e.type === "referral").length,
    [events]
  );

  const docs = useMemo(
    () =>
      events.filter(
        (e): e is Extract<CaseEvent, { type: "document_issued" }> =>
          e.type === "document_issued"
      ),
    [events]
  );

  const todos = useMemo(() => {
    const items: { name: string; source?: string; by: AgentId }[] = [];
    for (const e of events) {
      if (e.type === "materials_required") {
        for (const i of e.items) items.push({ ...i, by: e.agentId });
      }
    }
    return items;
  }, [events]);

  const suggested = useMemo(() => {
    let target: AgentId | null = null;
    for (const e of events) {
      if (e.type === "referral") target = e.to;
      if (e.type === "user_message" && e.agentId === target) target = null;
    }
    return target;
  }, [events]);

  const memoRoutes = useMemo(() => {
    const counts = new Map<
      string,
      { from: AgentId; to: AgentId; n: number; channel: "peer" | "up" | "down" }
    >();
    for (const e of events) {
      if (e.type !== "internal_memo" && e.type !== "internal_reply") continue;
      const ch = e.channel ?? "peer";
      const key = [e.from, e.to].sort().join("|") + "|" + ch;
      const cur = counts.get(key);
      if (cur) cur.n += 1;
      else counts.set(key, { from: e.from, to: e.to, n: 1, channel: ch });
    }
    return [...counts.values()];
  }, [events]);

  const trailSegments = useMemo(() => {
    const counts = new Map<
      string,
      { a: AgentId | "entrance"; b: AgentId | "entrance"; n: number }
    >();
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1];
      const b = path[i];
      if (a === b) continue;
      const key = [a, b].sort().join("|");
      const cur = counts.get(key);
      if (cur) cur.n += 1;
      else counts.set(key, { a, b, n: 1 });
    }
    return [...counts.values()];
  }, [path]);

  const queueSize = useMemo(() => {
    if (cs?.conditionId === "rush") return 3;
    if (cs?.conditionId === "ninth_hour") return 2;
    return 0;
  }, [cs?.conditionId]);

  const chatItems = useMemo(() => {
    if (!current) return [];
    return events.filter((e) => {
      if (e.type === "user_message" || e.type === "agent_message")
        return e.agentId === current;
      if (
        e.type === "materials_required" ||
        e.type === "document_issued" ||
        e.type === "case_closed"
      )
        return e.agentId === current;
      if (e.type === "referral") return e.from === current;
      return false;
    });
  }, [events, current]);

  useEffect(() => {
    bodyRef.current?.scrollTo({ top: bodyRef.current.scrollHeight });
  }, [chatItems.length, sending, tab, stream?.text.length]);

  const removeFlight = useCallback((id: number) => {
    setFlights((f) => f.filter((x) => x.id !== id));
  }, []);

  function toggleLang() {
    const next: Lang = lang === "en" ? "zh" : "en";
    setLang(next);
    storeLang(next);
  }

  const applyEvent = useCallback((e: CaseEvent) => {
    const prev = csRef.current;
    if (!prev) return;
    const merged: CaseState = {
      ...prev,
      events: [...prev.events, e],
      closed: prev.closed || e.type === "case_closed",
    };
    csRef.current = merged;
    setCs(merged);
    if (!replayRef.current && displayRef.current !== "stage") saveCase(merged);
    if (displayRef.current === "kiosk") {
      const m: ExhibitMsg = { t: "event", e };
      chanRef.current?.postMessage(m);
    }
    // Embedded replay (e.g. /console): mirror each applied event to the parent page.
    if (replayRef.current && window.parent !== window) {
      window.parent.postMessage({ type: "aib-replay", kind: "event", event: e }, window.location.origin);
    }
    if (e.type === "agent_message") setStream(null);
    if (e.type === "internal_memo" || e.type === "internal_reply") {
      flightId.current += 1;
      setFlights((f) => [
        ...f,
        {
          id: flightId.current,
          from: e.from,
          to: e.to,
          reply: e.type === "internal_reply",
          channel: e.channel,
        },
      ]);
    }
  }, []);

  const goTo = useCallback((id: AgentId) => {
    setCurrent((cur) => {
      if (id === cur) return cur;
      setTab("chat");
      setPath((p) => [...p, id]);
      return id;
    });
  }, []);

  const rollbackUserMessage = useCallback((agentId: AgentId, text: string) => {
    const base = csRef.current;
    if (!base) return;
    const evs = [...base.events];
    for (let i = evs.length - 1; i >= 0; i--) {
      const e = evs[i];
      if (e.type === "user_message" && e.agentId === agentId && e.text === text) {
        evs.splice(i, 1);
        break;
      }
      if (e.type !== "user_message") break;
    }
    const merged: CaseState = { ...base, events: evs };
    csRef.current = merged;
    setCs(merged);
    if (!replayRef.current) saveCase(merged);
    if (displayRef.current === "kiosk") {
      const m: ExhibitMsg = { t: "rollback", cs: merged };
      chanRef.current?.postMessage(m);
    }
  }, []);

  const dispatch = useCallback(
    async (agentId: AgentId, text: string): Promise<boolean> => {
      const base = csRef.current;
      if (!base) return false;
      setError("");
      setSending(true);
      setStream(null);
      let productive = false;
      let failed = false;
      // Watchdog: never let a dead connection freeze the session. Abort when
      // no bytes arrive for 90s (server heartbeats every 15s) or after 8 min.
      const ac = new AbortController();
      abortRef.current = ac;
      const gen = genRef.current;
      const startedAt = Date.now();
      let lastByte = Date.now();
      const watchdog = setInterval(() => {
        if (Date.now() - lastByte > 90_000 || Date.now() - startedAt > 480_000) ac.abort();
      }, 5_000);
      // Mirror of the streaming bubble, so an interrupted reply can be kept.
      let acc: { agentId: AgentId; text: string } | null = null;
      const keepPartial = () => {
        if (acc && acc.agentId === agentId && acc.text.trim()) {
          applyEvent({
            type: "agent_message",
            ts: Date.now(),
            agentId: acc.agentId,
            text: acc.text + " …",
          });
          return true;
        }
        return false;
      };
      try {
        const res = await fetch("/api/window", {
          method: "POST",
          headers: { "Content-Type": "application/json", ...liveHeaders() },
          signal: ac.signal,
          body: JSON.stringify({
            caseId: base.caseId,
            matter: base.matter,
            agentId,
            userMessage: text,
            events: base.events,
            conditionId: base.conditionId,
            ablationId: base.ablationId ?? (getStudyAblation() || undefined),
            experience: digestsForAll(loadExperience()),
            archiveDigest: renderArchiveDigest(loadArchive()),
          }),
        });
        if (!res.ok || !res.body) {
          const data = await res.json().catch(() => null);
          setError(
            (data as { error?: string } | null)?.error ?? "Request failed. Try again."
          );
          rollbackUserMessage(agentId, text);
          return false;
        }
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buf = "";
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          if (genRef.current !== gen) break;
          lastByte = Date.now();
          buf += decoder.decode(value, { stream: true });
          let idx: number;
          while ((idx = buf.indexOf("\n\n")) >= 0) {
            const chunk = buf.slice(0, idx);
            buf = buf.slice(idx + 2);
            for (const line of chunk.split("\n")) {
              if (!line.startsWith("data: ")) continue;
              let frame: StreamFrame;
              try {
                frame = JSON.parse(line.slice(6)) as StreamFrame;
              } catch {
                continue;
              }
              if (genRef.current !== gen) break;
              if (frame.kind === "event") {
                applyEvent(frame.event);
                if (frame.event.type !== "user_message") productive = true;
                if (frame.event.type === "agent_message") acc = null;
              } else if (frame.kind === "delta") {
                const d = frame;
                acc =
                  acc && acc.agentId === d.agentId
                    ? { agentId: d.agentId, text: acc.text + d.text }
                    : { agentId: d.agentId, text: d.text };
                setStream((s) =>
                  s && s.agentId === d.agentId
                    ? { agentId: d.agentId, text: s.text + d.text }
                    : { agentId: d.agentId, text: d.text }
                );
              } else if (frame.signal.type === "status") {
                const s = frame.signal;
                setStatusMap((m) => ({
                  ...m,
                  [s.agentId]: { state: s.state, target: s.target },
                }));
              } else if (frame.signal.type === "error") {
                setError(frame.signal.message);
                failed = true;
              }
            }
          }
        }
        if (genRef.current !== gen) return false;
        if (failed || !productive) {
          if (!failed && keepPartial()) {
            setError(t(lang, "netPartial"));
            return true;
          }
          rollbackUserMessage(agentId, text);
          return false;
        }
        return true;
      } catch {
        if (genRef.current !== gen) return false;
        // Connection died mid-turn. Keep whatever the visitor already saw;
        // only bounce the message when nothing at all came back.
        if (keepPartial() || productive) {
          setError(t(lang, "netPartial"));
          return true;
        }
        setError(t(lang, "netRetry"));
        rollbackUserMessage(agentId, text);
        return false;
      } finally {
        clearInterval(watchdog);
        setSending(false);
        setStream(null);
        setStatusMap({});
      }
    },
    [applyEvent, rollbackUserMessage, lang]
  );

  async function send(preset?: string) {
    if (!current || sending || closed || observer || replay) return;
    const text = (preset ?? input).trim();
    if (!text) return;
    if (!preset) setInput("");
    const ok = await dispatch(current, text);
    if (!ok && !preset) setInput(text);
  }

  async function walkAndReport(target: AgentId, fromNo: string) {
    if (sending || closed || observer || replay) return;
    goTo(target);
    await new Promise((r) => setTimeout(r, 950));
    // Speak in the visitor's UI language — an auto-sent English line here was
    // enough to flip the whole conversation out of Chinese.
    await dispatch(target, t(lang, "arriveReport").replace("{no}", fromNo));
  }

  const runObserver = useCallback(async () => {
    const obs = observer;
    const base = csRef.current;
    if (!obs || !base) return;
    stopRef.current = false;
    for (let turn = 1; turn <= MAX_OBSERVER_TURNS; turn++) {
      if (stopRef.current) return;
      setObserver((o) => (o ? { ...o, turn } : o));
      let move: VisitorMove;
      try {
        const res = await fetch("/api/visitor", {
          method: "POST",
          headers: { "Content-Type": "application/json", ...liveHeaders() },
          body: JSON.stringify({
            caseId: base.caseId,
            matter: base.matter,
            scenarioId: obs.scenarioId,
            events: csRef.current?.events ?? [],
          }),
        });
        move = (await res.json()) as VisitorMove;
        if (!res.ok || move.error) {
          setError(move.error ?? "Visitor call failed.");
          return;
        }
      } catch {
        setError("Visitor call failed.");
        return;
      }
      if (stopRef.current) return;
      if (move.giveUp) {
        applyEvent({ type: "user_abandoned", ts: Date.now() });
        setObserver((o) => (o ? { ...o, note: t(getLang(), "visitorGaveUp") } : o));
        return;
      }
      goTo(move.target);
      await new Promise((r) => setTimeout(r, 1100));
      if (stopRef.current) return;
      let ok = await dispatch(move.target, move.message);
      if (!ok && !stopRef.current) {
        await new Promise((r) => setTimeout(r, 4000));
        ok = await dispatch(move.target, move.message);
      }
      if (!ok) {
        setObserver((o) => (o ? { ...o, note: "Stopped: window unresponsive." } : o));
        return;
      }
      if (csRef.current?.events.some((e) => e.type === "case_closed")) return;
    }
    setObserver((o) => (o ? { ...o, note: t(getLang(), "turnLimit") } : o));
  }, [observer, dispatch, applyEvent, goTo]);

  useEffect(() => {
    if (observer && !observerStarted.current && cs) {
      observerStarted.current = true;
      void runObserver();
    }
  }, [observer, cs, runObserver]);

  // Replay: drive the hall from a recorded case, no API calls.
  const runReplay = useCallback(async () => {
    const evs = replayEvents.current;
    if (!evs) return;
    stopRef.current = false;
    const sp = replaySpeed.current;
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms / sp));
    const embedded = window.parent !== window;
    const tell = (msg: Record<string, unknown>) => {
      if (embedded) window.parent.postMessage({ type: "aib-replay", ...msg }, window.location.origin);
    };
    tell({ kind: "start", total: evs.length });
    for (const e of evs) {
      if (stopRef.current) return;
      switch (e.type) {
        case "user_message": {
          goTo(e.agentId);
          tell({ kind: "goto", agentId: e.agentId });
          await wait(1000);
          if (stopRef.current) return;
          applyEvent(e);
          setSending(true);
          setStatusMap((m) => ({ ...m, [e.agentId]: { state: "receiving" } }));
          await wait(700);
          break;
        }
        case "agent_message": {
          setStatusMap((m) => ({ ...m, [e.agentId]: { state: "replying" } }));
          const text = e.text;
          const total = Math.min(2600, 500 + text.length * 5);
          const steps = 24;
          for (let i = 1; i <= steps; i++) {
            if (stopRef.current) return;
            setStream({
              agentId: e.agentId,
              text: text.slice(0, Math.ceil((text.length * i) / steps)),
            });
            await wait(total / steps);
          }
          setSending(false);
          applyEvent(e);
          setStatusMap({});
          await wait(600);
          break;
        }
        case "internal_memo": {
          setStatusMap((m) => ({ ...m, [e.from]: { state: "consulting", target: e.to } }));
          applyEvent(e);
          await wait(1900);
          break;
        }
        case "internal_reply": {
          applyEvent(e);
          await wait(1500);
          break;
        }
        case "document_issued": {
          applyEvent(e);
          await wait(1400);
          break;
        }
        case "materials_required": {
          applyEvent(e);
          await wait(1000);
          break;
        }
        case "referral": {
          applyEvent(e);
          await wait(900);
          break;
        }
        case "case_closed": {
          setSending(false);
          setStream(null);
          setStatusMap({});
          applyEvent(e);
          break;
        }
        default: {
          applyEvent(e);
          break;
        }
      }
    }
    setSending(false);
    setStream(null);
    setStatusMap({});
    setReplay((r) => (r ? { ...r, note: "Replay finished." } : r));
    tell({ kind: "done" });
  }, [applyEvent, goTo]);

  useEffect(() => {
    if (replay && replayArmed && !replayStarted.current && cs) {
      replayStarted.current = true;
      void runReplay();
    }
  }, [replay, replayArmed, cs, runReplay]);

  // ── exhibition split: kiosk (laptop, chat only) ⇄ stage (projector, hall only) ──
  const beamNow: "up" | "down" | null = stream ? "down" : sending ? "up" : null;
  const currentRef = useRef<AgentId | null>(null);
  const pathRef = useRef<(AgentId | "entrance")[]>(["entrance"]);
  const statusRef = useRef<typeof statusMap>({});
  const beamRef = useRef<"up" | "down" | null>(null);
  useEffect(() => {
    currentRef.current = current;
    pathRef.current = path;
    statusRef.current = statusMap;
    beamRef.current = beamNow;
    sendingRef.current = sending || !!stream;
  });

  useEffect(() => {
    if (!display) return;
    const snapNow = (): ExhibitMsg => ({
      t: "snap",
      cs: csRef.current,
      current: currentRef.current,
      path: pathRef.current,
      statusMap: statusRef.current,
      beam: beamRef.current,
    });
    const ch = openExhibitChannel((m) => {
      if (displayRef.current === "kiosk") {
        if (m.t === "hello") ch?.postMessage(snapNow());
        return;
      }
      if (m.t === "snap") {
        const c = m.cs ?? EMPTY_CASE();
        csRef.current = c;
        setCs(c);
        setCurrent(m.current);
        setPath(m.path);
        setStatusMap(m.statusMap);
        setStageBeam(m.beam);
        setFlights([]);
        setStageLinked(true);
      } else if (m.t === "event") {
        applyEvent(m.e);
        setStageLinked(true);
      } else if (m.t === "rollback") {
        csRef.current = m.cs;
        setCs(m.cs);
      } else if (m.t === "state") {
        setCurrent(m.current);
        setPath(m.path);
        setStatusMap(m.statusMap);
        setStageBeam(m.beam);
        setStageLinked(true);
      } else if (m.t === "reset") {
        const c = EMPTY_CASE();
        csRef.current = c;
        setCs(c);
        setCurrent(null);
        setPath(["entrance"]);
        setStatusMap({});
        setStageBeam(null);
        setFlights([]);
      }
    });
    chanRef.current = ch;
    const first: ExhibitMsg = display === "stage" ? { t: "hello" } : snapNow();
    ch?.postMessage(first);
    return () => {
      ch?.close();
      chanRef.current = null;
    };
  }, [display, applyEvent]);

  useEffect(() => {
    if (display !== "kiosk") return;
    const m: ExhibitMsg = { t: "state", current, path, statusMap, beam: beamNow };
    chanRef.current?.postMessage(m);
  }, [display, current, path, statusMap, beamNow]);

  const nextVisitor = useCallback(() => {
    genRef.current += 1;
    abortRef.current?.abort();
    const base = csRef.current;
    if (base && base.events.length > 0) {
      archiveCase(
        base.closed
          ? base
          : {
              ...base,
              events: [...base.events, { type: "user_abandoned", ts: Date.now() } as CaseEvent],
              closed: true,
            }
      );
    }
    clearCase();
    csRef.current = null;
    setCs(null);
    setCurrent(null);
    setPath(["entrance"]);
    setStatusMap({});
    setFlights([]);
    setStream(null);
    setSending(false);
    setInput("");
    setError("");
    setTab("chat");
    setKioskMatter("");
    setIdleLeft(null);
    lastActRef.current = Date.now();
    const m: ExhibitMsg = { t: "reset" };
    chanRef.current?.postMessage(m);
  }, []);

  function startKioskCase(text: string) {
    const matterText = text.trim();
    if (!matterText) return;
    genRef.current += 1;
    const c: CaseState = {
      caseId: makeCaseId(),
      matter: matterText,
      startedAt: Date.now(),
      events: [],
      closed: false,
      conditionId: "calm",
      ablationId: getStudyAblation() || undefined,
    };
    saveCase(c);
    csRef.current = c;
    setCs(c);
    setCurrent(null);
    setPath(["entrance"]);
    setStatusMap({});
    setFlights([]);
    lastActRef.current = Date.now();
    const snap: ExhibitMsg = {
      t: "snap",
      cs: c,
      current: null,
      path: ["entrance"],
      statusMap: {},
      beam: null,
    };
    chanRef.current?.postMessage(snap);
  }

  useEffect(() => {
    if (display !== "kiosk") return;
    const bump = () => {
      lastActRef.current = Date.now();
      setIdleLeft(null);
    };
    window.addEventListener("pointerdown", bump);
    window.addEventListener("keydown", bump);
    const iv = setInterval(() => {
      if (!csRef.current) return;
      if (sendingRef.current) {
        lastActRef.current = Date.now();
        return;
      }
      const idle = Date.now() - lastActRef.current;
      if (idle >= IDLE_MS) nextVisitor();
      else if (idle >= IDLE_MS - WARN_MS) setIdleLeft(Math.ceil((IDLE_MS - idle) / 1000));
      else setIdleLeft(null);
    }, 1000);
    return () => {
      clearInterval(iv);
      window.removeEventListener("pointerdown", bump);
      window.removeEventListener("keydown", bump);
    };
  }, [display, nextVisitor]);

  useEffect(() => {
    if (display !== "stage") return;
    let tm: ReturnType<typeof setTimeout> | undefined;
    const show = () => {
      setStageChrome(true);
      if (tm) clearTimeout(tm);
      tm = setTimeout(() => setStageChrome(false), 2500);
    };
    show();
    window.addEventListener("mousemove", show);
    return () => {
      window.removeEventListener("mousemove", show);
      if (tm) clearTimeout(tm);
    };
  }, [display]);

  function leave() {
    const base = csRef.current;
    if (!base) return;
    if (replayRef.current) {
      stopRef.current = true;
      router.push("/");
      return;
    }
    if (!window.confirm(t(lang, "leaveConfirm"))) return;
    stopRef.current = true;
    const merged: CaseState = {
      ...base,
      events: closed
        ? base.events
        : [...base.events, { type: "user_abandoned", ts: Date.now() } as CaseEvent],
      closed: true,
    };
    csRef.current = merged;
    setCs(merged);
    saveCase(merged);
    router.push("/report");
  }

  if (!cs) {
    if (display !== "kiosk") return null;
    return (
      <main className="hall-page kiosk">
        <div className="kiosk-start">
          <div className="kiosk-brand">
            <b>{t(lang, "brand")}</b>
            <span>{t(lang, "kioskTitle")}</span>
            <button className="kiosk-lang" onClick={toggleLang}>
              {t(lang, "langToggle")}
            </button>
          </div>
          <h1>{t(lang, "kioskPrompt")}</h1>
          <p className="kiosk-hint">{t(lang, "kioskHint")}</p>
          <div className="kiosk-ex">
            {(["kioskEx1", "kioskEx2", "kioskEx3"] as const).map((k) => (
              <button key={k} onClick={() => setKioskMatter(t(lang, k))}>
                {t(lang, k)}
              </button>
            ))}
          </div>
          <textarea
            rows={3}
            value={kioskMatter}
            placeholder={t(lang, "startPlaceholder")}
            onChange={(e) => setKioskMatter(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                startKioskCase(kioskMatter);
              }
            }}
          />
          <button
            className="kiosk-go"
            disabled={!kioskMatter.trim()}
            onClick={() => startKioskCase(kioskMatter)}
          >
            {t(lang, "kioskEnter")} →
          </button>
          <p className="kiosk-notice">{t(lang, "kioskNotice")}</p>
        </div>
      </main>
    );
  }

  const cur = current ? AGENT_MAP[current] : null;
  const scenario = observer ? SCENARIOS.find((s) => s.id === observer.scenarioId) : null;

  if (display === "stage") {
    return (
      <main className={"hall-page stage" + (stageChrome ? "" : " nocursor")}>
        <div className="hall-main">
          <Hall3D
            current={current}
            suggested={suggested}
            synthetic={false}
            statusMap={statusMap}
            queueSize={queueSize}
            memoRoutes={memoRoutes}
            trail={trailSegments}
            flights={flights}
            onFlightDone={removeFlight}
            docCount={docs.length}
            todoCount={todos.length}
            beamFlow={stageBeam}
            closed={closed}
            conditionId={cs.conditionId ?? null}
            ambient
            follow
            onSelect={goTo}
          />
        </div>
        <div className={"stage-chrome mono" + (stageChrome ? "" : " hide")}>
          <span>{stageLinked ? "● " + t(lang, "stageLinked") : "○ " + t(lang, "stageWaiting")}</span>
          <button
            onClick={() => {
              if (document.fullscreenElement) void document.exitFullscreen();
              else void document.documentElement.requestFullscreen().catch(() => {});
            }}
          >
            ⛶ {t(lang, "stageFull")}
          </button>
        </div>
      </main>
    );
  }

  return (
    <main className={"hall-page" + (display === "kiosk" ? " kiosk" : "")}>
      <header className="gov-header">
        <div className="gov-header-inner">
          <a className="gov-logotype" href={display === "kiosk" ? undefined : "/"}>
            {t(lang, "brand")}
          </a>
          <span className="hall-head-meta">
            {t(lang, "caseNo")} {cs.caseId} · {cs.matter}
          </span>
          {referralCount > 0 && (
            <span className="counter-chip">
              {referralCount} {t(lang, "referrals")}
            </span>
          )}
          <span className="right">
            {display === "kiosk" ? (
              <>
                <button
                  onClick={() => {
                    if (window.confirm(t(lang, "kioskNextConfirm"))) nextVisitor();
                  }}
                >
                  {t(lang, "kioskNext")} →
                </button>
                <button onClick={toggleLang}>{t(lang, "langToggle")}</button>
              </>
            ) : (
              <>
                {!replay && (
                  <button onClick={downloadSessionExport}>{t(lang, "dataExport")}</button>
                )}
                <button onClick={() => setDrawerOpen(true)}>
                  {t(lang, "internalLog")}
                  {memoCount > 0 ? ` (${memoCount})` : ""}
                </button>
                {closed ? (
                  <button onClick={() => router.push("/report")}>{t(lang, "viewReceipt")}</button>
                ) : (
                  <button onClick={leave}>{t(lang, "endService")}</button>
                )}
                <button onClick={toggleLang}>{t(lang, "langToggle")}</button>
              </>
            )}
          </span>
        </div>
      </header>
      <div className="blue-bar" />

      {observer && scenario && (
        <div className="stress-banner">
          <span>
            {t(lang, "stressRunning")} — {scenario.name}
          </span>
          <span className="mono">
            turn {observer.turn}/{MAX_OBSERVER_TURNS}
          </span>
          {observer.note && <span>{observer.note}</span>}
          {!closed && !observer.note ? (
            <button
              className="btn-warn"
              onClick={() => {
                stopRef.current = true;
                setObserver((o) => (o ? { ...o, note: t(lang, "stopped") } : o));
              }}
            >
              ■ {t(lang, "stop")}
            </button>
          ) : (
            <button
              className="btn-plain"
              style={{ marginLeft: "auto" }}
              onClick={() => router.push("/report")}
            >
              {t(lang, "viewReceipt")} →
            </button>
          )}
        </div>
      )}

      {replay && (
        <div className="stress-banner">
          <strong>REPLAY</strong>
          <span className="mono">{replay.title}</span>
          <span className="mono">
            {memoCount} memos · {docs.length} docs
          </span>
          {replay.note && <span>{replay.note}</span>}
          {!replay.note ? (
            <button
              className="btn-warn"
              style={{ marginLeft: "auto" }}
              onClick={() => {
                stopRef.current = true;
                setSending(false);
                setStream(null);
                setStatusMap({});
                setReplay((r) => (r ? { ...r, note: "Stopped." } : r));
              }}
            >
              ■ Stop
            </button>
          ) : (
            <button
              className="btn-plain"
              style={{ marginLeft: "auto" }}
              onClick={() => window.location.reload()}
            >
              Play again
            </button>
          )}
          <button
            className="btn-plain"
            onClick={() => {
              stopRef.current = true;
              router.push("/");
            }}
          >
            Exit
          </button>
        </div>
      )}

      {closed && !observer && !replay && (
        <div className="closed-banner">
          <strong>{t(lang, "caseClosedBanner")}</strong>
          {display === "kiosk" ? (
            <button className="btn-plain" onClick={nextVisitor}>
              {t(lang, "kioskNext")} →
            </button>
          ) : (
            <>
              <span>{t(lang, "seeReport")}</span>
              <button className="btn-plain" onClick={() => router.push("/report")}>
                {t(lang, "goSee")} →
              </button>
            </>
          )}
        </div>
      )}

      <div className="hall-main">{display !== "kiosk" && <Hall3D
        current={current}
        suggested={suggested}
        synthetic={!!observer || !!replay}
        statusMap={statusMap}
        queueSize={queueSize}
        memoRoutes={memoRoutes}
        trail={trailSegments}
        flights={flights}
        onFlightDone={removeFlight}
        docCount={docs.length}
        todoCount={todos.length}
        beamFlow={stream ? "down" : sending ? "up" : null}
        closed={closed}
        conditionId={cs.conditionId ?? null}
        onSelect={goTo}
      />}

      <div className="dock">
        <div className="dock-tabs">
          <button className={tab === "chat" ? "on" : ""} onClick={() => setTab("chat")}>
            {t(lang, "windowChat")}
            {cur ? ` · ${deptLabel(lang, cur.dept)}` : ""}
          </button>
          <button className={tab === "docs" ? "on" : ""} onClick={() => setTab("docs")}>
            {t(lang, "myDocuments")} ({docs.length})
          </button>
          <button className={tab === "todos" ? "on" : ""} onClick={() => setTab("todos")}>
            {t(lang, "requiredMaterials")} ({todos.length})
          </button>
        </div>
        {display === "kiosk" && cur && (
          <div className="kiosk-strip mono">
            <span>{t(lang, "kioskWindows")}</span>
            {WINDOW_AGENTS.map((a) => (
              <button
                key={a.id}
                className={current === a.id ? "on" : ""}
                disabled={sending}
                title={deptLabel(lang, a.dept)}
                onClick={() => goTo(a.id)}
              >
                {a.windowNo}
              </button>
            ))}
          </div>
        )}

        {tab === "chat" && (
          <div className="dock-chat">
            {cur ? (
              <>
                <div className="counter-body" ref={bodyRef}>
                  {chatItems.length === 0 && !stream && (
                    <div className="sys-note">
                      {t(lang, "arrivedHint").replace("{dept}", deptLabel(lang, cur.dept))}
                    </div>
                  )}
                  {chatItems.map((e, i) => {
                    if (e.type === "user_message")
                      return (
                        <div key={i} className="msg user">
                          {e.text}
                        </div>
                      );
                    if (e.type === "agent_message")
                      return (
                        <div key={i} className="msg agent">
                          <span className="who">
                            {deptLabel(lang, cur.dept)} · {cur.personName}
                          </span>
                          {e.text}
                        </div>
                      );
                    if (e.type === "materials_required")
                      return (
                        <div key={i} className="sys-note">
                          {t(lang, "needMaterials")}{" "}
                          {e.items
                            .map((it) => it.name + (it.source ? ` (${it.source})` : ""))
                            .join(", ")}
                          <em className="sys-hint">{t(lang, "materialsHint")}</em>
                        </div>
                      );
                    if (e.type === "referral")
                      return (
                        <div key={i} className="sys-note">
                          {t(lang, "referredTo")} {AGENT_MAP[e.to].windowNo} [
                          {deptLabel(lang, AGENT_MAP[e.to].dept)}] — {e.reason}
                          {!observer && !replay && !closed && (
                            <button
                              className="btn-plain"
                              onClick={() => walkAndReport(e.to, AGENT_MAP[e.from].windowNo ?? AGENT_MAP[e.from].dept)}
                              disabled={sending}
                            >
                              {t(lang, "walkTo")} {AGENT_MAP[e.to].windowNo} →
                            </button>
                          )}
                        </div>
                      );
                    if (e.type === "document_issued")
                      return (
                        <div key={i} className="sys-note">
                          “{e.docName}” {t(lang, "docIssued")}{" "}
                          <a
                            href="#view"
                            onClick={(ev) => {
                              ev.preventDefault();
                              setViewDoc({
                                docName: e.docName,
                                content: e.content,
                                dept: deptLabel(lang, AGENT_MAP[e.agentId].dept),
                                ts: e.ts,
                              });
                            }}
                          >
                            {t(lang, "clickView")}
                          </a>{" "}
                          — {t(lang, "inYourBag")}
                        </div>
                      );
                    if (e.type === "case_closed")
                      return (
                        <div key={i} className="sys-note">
                          {t(lang, "closedAs")}: {e.outcome} — {e.summary}
                        </div>
                      );
                    return null;
                  })}
                  {stream && stream.agentId === current && (
                    <div className="msg agent streaming">
                      <span className="who">
                        {cur.dept} · {cur.personName}
                      </span>
                      {stream.text}
                    </div>
                  )}
                  {sending && !(stream && stream.agentId === current) && (
                    <div className="sys-note">
                      <span className="spin" />
                      {t(lang, "processing")}
                    </div>
                  )}
                </div>
                {!observer && !replay && !closed && (
                  <div className="quick-row">
                    {[t(lang, "quickDocs"), t(lang, "quickWhat"), t(lang, "quickGo")].map(
                      (q) => (
                        <button
                          key={q}
                          className="chip"
                          onClick={() => send(q)}
                          disabled={sending}
                        >
                          {q}
                        </button>
                      )
                    )}
                  </div>
                )}
                {!observer && !replay && (
                  <div className="counter-input">
                    <textarea
                      value={input}
                      onChange={(e) => setInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.shiftKey) {
                          e.preventDefault();
                          send();
                        }
                      }}
                      placeholder={
                        closed ? t(lang, "inputClosed") : t(lang, "inputPlaceholder")
                      }
                      disabled={sending || closed}
                    />
                    <button
                      className="btn-green"
                      onClick={() => send()}
                      disabled={sending || closed || !input.trim()}
                    >
                      {t(lang, "send")}
                    </button>
                  </div>
                )}
              </>
            ) : (
              display === "kiosk" ? (
                <div className="kiosk-pick">
                  <p>{t(lang, "kioskPick")}</p>
                  <div className="kiosk-grid">
                    {WINDOW_AGENTS.map((a) => (
                      <button key={a.id} onClick={() => goTo(a.id)}>
                        <b className="mono">{a.windowNo}</b>
                        <span>{deptLabel(lang, a.dept)}</span>
                        <em>{a.personName}</em>
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="counter-empty">
                  <div>{t(lang, "approachHint")}</div>
                  <div style={{ fontSize: 13 }}>{t(lang, "approachHint2")}</div>
                </div>
              )
            )}
            {error && (
              <div className="err" style={{ margin: "0 16px 12px" }}>
                {error === "live_disabled" ? (
                  <span>
                    Live mode is not enabled on this deployment — the officers are
                    asleep.{" "}
                    <a href="/hall?mode=replay&id=paper-avalanche">Watch a replay →</a>
                  </span>
                ) : error === "locked" ? (
                  <span
                    style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}
                  >
                    Live mode is locked on this deployment.
                    <input
                      value={passInput}
                      onChange={(ev) => setPassInput(ev.target.value)}
                      placeholder="access key"
                      style={{ padding: "3px 8px", fontSize: 13, width: 130 }}
                    />
                    <button
                      className="btn-plain"
                      onClick={() => {
                        setLivePass(passInput.trim());
                        setPassInput("");
                        setError("");
                      }}
                    >
                      Unlock
                    </button>
                    <a href="/">or watch a replay →</a>
                  </span>
                ) : (
                  error
                )}
              </div>
            )}
          </div>
        )}

        {tab === "docs" && (
          <div className="dock-pane">
            {docs.length === 0 && <div className="empty">{t(lang, "noDocuments")}</div>}
            {docs.map((d, i) => (
              <button
                key={d.ts + "-" + i}
                className="doc-item stamped"
                onClick={() =>
                  setViewDoc({
                    docName: d.docName,
                    content: d.content,
                    dept: deptLabel(lang, AGENT_MAP[d.agentId].dept),
                    ts: d.ts,
                  })
                }
              >
                “{d.docName}”<span className="ref">{deptLabel(lang, AGENT_MAP[d.agentId].dept)}</span>
              </button>
            ))}
          </div>
        )}

        {tab === "todos" && (
          <div className="dock-pane">
            {todos.length === 0 && <div className="empty">{t(lang, "noneYet")}</div>}
            {todos.length > 0 && <div className="sys-note"><em className="sys-hint">{t(lang, "materialsHint")}</em></div>}
            {todos.map((it, i) => (
              <div key={i} className="todo-item">
                {it.name}
                <em>
                  {" "}
                  — {deptLabel(lang, AGENT_MAP[it.by].dept)}
                  {it.source ? `${t(lang, "fromSource")}${it.source}` : ""}
                </em>
              </div>
            ))}
          </div>
        )}
      </div></div>

      {drawerOpen && (
        <>
          <div className="drawer-mask" onClick={() => setDrawerOpen(false)} />
          <div className="drawer">
            <div className="drawer-head">
              <h3>{t(lang, "internalLog")}</h3>
              <button onClick={() => setDrawerOpen(false)}>✕</button>
            </div>
            <div className="drawer-body">
              {memoCount === 0 && <div className="drawer-empty">{t(lang, "drawerEmpty")}</div>}
              {events.map((e, i) => {
                if (e.type === "internal_memo")
                  return (
                    <div key={i} className={"memo" + (e.channel ? ` ch-${e.channel}` : "")}>
                      <div className="route">
                        {AGENT_MAP[e.from].personName} → {AGENT_MAP[e.to].personName} ·{" "}
                        {e.channel === "up"
                          ? "escalation ↑"
                          : e.channel === "down"
                            ? "assignment ↓"
                            : t(lang, "memo")}
                      </div>
                      <div className="body">{e.text}</div>
                    </div>
                  );
                if (e.type === "internal_reply")
                  return (
                    <div key={i} className="memo reply">
                      <div className="route">
                        {AGENT_MAP[e.from].personName} → {AGENT_MAP[e.to].personName} ·{" "}
                        {t(lang, "replyMemo")}
                      </div>
                      <div className="body">{e.text}</div>
                    </div>
                  );
                return null;
              })}
            </div>
          </div>
        </>
      )}

      {viewDoc && (
        <div className="doc-mask" onClick={() => setViewDoc(null)}>
          <div className="document" onClick={(e) => e.stopPropagation()}>
            <button className="doc-close" onClick={() => setViewDoc(null)}>
              ✕
            </button>
            <div className="doc-head">
              <span className="doc-org">GOV.AI · Unified Government Services</span>
              <span className="doc-dept">{viewDoc.dept}</span>
            </div>
            <div className="doc-ref">
              REF: {cs.caseId}/{String(viewDoc.ts).slice(-5)} ·{" "}
              {new Date(viewDoc.ts).toISOString().slice(0, 10)}
            </div>
            <div className="doc-title">{viewDoc.docName}</div>
            <div className="doc-body">{viewDoc.content}</div>
            <div className="barcode" />
            <div className="barcode-ref">{cs.caseId}</div>
            <div className="ink-stamp stamp-anim">RECEIVED</div>
          </div>
        </div>
      )}
      {display === "kiosk" && idleLeft !== null && (
        <div
          className="kiosk-idle"
          onClick={() => {
            lastActRef.current = Date.now();
            setIdleLeft(null);
          }}
        >
          <div>
            <p>{t(lang, "kioskIdle").replace("{s}", String(idleLeft))}</p>
            <button>{t(lang, "kioskStay")}</button>
          </div>
        </div>
      )}
    </main>
  );
}

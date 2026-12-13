# Build-console capture (one continuous take, 1080×1920)

`/console` composes the project into a single live dashboard for social video:
code excerpts popping in (real lines from `lib/*.ts`), the three.js hall running a
recorded case, the memo stream, live counters and the route map — all driven by
the same replay events, no API calls, nothing faked.

```bash
node scripts/promo/console/snippets.cjs      # refresh app/console/snippets.json from lib/*.ts
```

Recording runs outside the app's dependency tree (same as ../social):

```bash
mkdir -p /tmp/govai-console && cp scripts/promo/social/cap.js scripts/promo/console/record.js /tmp/govai-console
cd /tmp/govai-console && npm init -y >/dev/null && npm i playwright-core ffmpeg-static
BASE=http://localhost:3000 node record.js paper-avalanche 2 8000
#                                    case id ─┘           │    └ intro ms before the hall starts
#                                                  replay speed ×
# → out/govai-console-paper-avalanche-x2.mp4 (+ stills/console-cover-*.png, 3:4)
```

URL parameters of `/console`: `id` (replay id), `speed` (replay pace, default 2),
`intro` (ms of code-only intro, default 8000), `auto=0` (wait for
`window.__aib.go()` instead of auto-starting).

The hall page accepts `speed=` and `start=wait` in replay mode and, when embedded,
posts `{type:"aib-replay", kind:"ready|start|goto|event|done"}` to its parent.

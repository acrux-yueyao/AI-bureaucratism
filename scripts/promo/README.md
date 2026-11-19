# Promo video pipeline

Records the live site headlessly and cuts a ~77 s promo. Runs outside the app's
dependency tree so Vercel builds never pull a 70 MB ffmpeg binary:

```bash
mkdir -p /tmp/govai-promo && cp scripts/promo/* /tmp/govai-promo && cd /tmp/govai-promo
npm init -y >/dev/null && npm i playwright-core ffmpeg-static   # uses the installed Google Chrome
node cards.js     # title cards → cards/*.png   (edit the copy in cards.js)
node shots.js     # footage     → raw/*.mp4     (portal, cases, pilot, study, hall-wide, hall-cine)
node sheet.js raw/hall-wide.mp4 4 7   # contact sheet to pick cut points → sheets/
node edit.js govai-promo              # plan.json → out/govai-promo.mp4
```

Notes: headless Chrome renders the hall on the real GPU (ANGLE Metal, ~60 fps);
frames are pulled over CDP screencast and paced to CFR 30 fps because
Playwright's own recordVideo hangs with the system Chrome channel. The hall
replay is held at the network layer until the recorder is rolling so the first
walk from the entrance is on tape. Deliverables land in export/ (gitignored).

# Social cuts (Instagram Reels / 小红书 / X)

Same toolchain as ../ (copy this folder to a scratch dir, `npm i playwright-core ffmpeg-static`), then:

```bash
node overlays.js                      # bilingual text overlays → ov/   (edit copy here)
node shots-v.js                       # portrait + landscape footage → raw/
node editv.js plan-v-en.json govai-reel-en   # 1080×1920, ~30 s
node editv.js plan-v-zh.json govai-reel-zh
node editv.js plan-h-en.json  govai-x-en     # 1920×1080 for X
node stills.js                        # cover 3:4 + carousel 4:5 stills → stills/
```

cap.js here takes a viewport/DPR (phone layout = 540×960 @2×). Overlays sit in the
lower-middle safe zone; `hold` in a plan item fades a caption out early so the UI
behind it shows. Outputs land in export/social/ (videos gitignored).

# Stage A2: streams, the compact key column and the plate's key

Captured with Playwright (Chromium) against a production build by `capture.spec.ts` here:

```
pnpm build && pnpm exec playwright test -c artifacts/ux-review/stage-a2/capture.config.ts
```

It starts `next start` on port 3279 (`PORT=…` to change). `CAPTURE=before` writes the same scenes with a `-before`
suffix; the `-before` files here were taken at the tip of stage A1 (`stage-a1-skin`, 4687afc), with Italy's and
Turkey's "+N" lists opened, since that is where A1 showed the states beside a lane. Desktop shots are 1440 × 900 at
1×; the phone shots are 375 px wide at 2×.

| File | What it shows |
|---|---|
| `scene-1-en-1919-before.png` → `-after.png` | Scene 1: Iran, Russia, the United Kingdom and Turkey in 1919, anchored to Ahmad Shah Qajar, the Russian Empire's card open |
| `scene-1-en-1919-full-before.png` → `-after.png` | The same, the whole page, with the plate's key at its foot (after) |
| `scene-1-en-1921-ankara-before.png` → `-after.png` | 1921: the Ankara Government as a hatched stream under the Ottoman Empire, joined to the band where it takes the lane; Zand Iran's thin hatched stream in 1789–1794 |
| `scene-2-fa-1816-before.png` → `-after.png` | Scene 2: Italy and France in 1816 (۱۱۹۵) in Persian. After: the Papal States, Tuscany and the Two Sicilies as full-height streams with flag, name and head where they fit; the right column one line each; both lanes and the key above the time dock |
| `scene-2-fa-1816-full-before.png` → `-after.png` | The same, the whole page |
| `scene-2-fa-1816-phone-before.png` → `-after.png` | Scene 2 on a 375 px phone, the whole page |
| `scene-2-mockup.png`, `scene-2-phone-mockup.png` | Direction A's mockups of scene 2 (`a-2.png`, `a-2-phone.png`) |
| `scene-2-mockup-vs-app.png` | The mockup above, the app below, at the same size |
| `scene-2-phone-mockup-vs-app.png` | The phone mockup beside the app |

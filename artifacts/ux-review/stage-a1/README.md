# Stage A1: the Chart of Reigns skin

Captured with Playwright (Chromium) against a production build by `capture.spec.ts` here:

```
pnpm build && pnpm exec playwright test -c artifacts/ux-review/stage-a1/capture.config.ts
```

It starts `next start` on port 3278 (`PORT=…` to change). `CAPTURE=before` writes the same scenes with a `-before`
suffix; the `-before` files here were taken at `main` (288420b), before stage A. Desktop shots are 1440 × 900 at 1×;
the phone shots are 375 px wide at 2×.

| File | What it shows |
|---|---|
| `scene-1-en-1919-before.png` → `-after.png` | Scene 1: Iran, Russia, the United Kingdom and Turkey in 1919, anchored to Ahmad Shah Qajar, with the Russian Empire's politics card open (the band was pressed) |
| `scene-1-en-1919-full-before.png` → `-after.png` | The same, the whole page in one shot, so the time dock rests below the plate |
| `scene-1-mockup.png` | Direction A's mockup of scene 1 (`a-1.png` from the stage A directions) |
| `scene-1-mockup-vs-app.png` | The mockup above, the app below, at the same size |
| `scene-2-fa-1816-before.png` → `-after.png` | Scene 2: Italy and France in 1816 (۱۱۹۵) in Persian, Italy's three parallel states open |
| `scene-2-fa-1816-full-before.png` → `-after.png` | The same, the whole page |
| `scene-2-fa-1816-phone-before.png` → `-after.png` | Scene 2 on a 375 px phone, the whole page |

At 1440 × 900 the Russian Empire's card is taller than the mockup's (image credits and "simplified drawing" captions
under the flags), so it stops short of the time dock and its lists scroll inside it: the last heads of government sit
under the fade at its foot. The card also has a close button (×) that the mockup does not.

What the mockup has that A1 does not (by design, later steps): the ruler row as a scale bar with two-tier labels and
the parallel states as streams (A2), and the world row's brackets, war washes, legend and its "One year after World
War I" key line (A3).

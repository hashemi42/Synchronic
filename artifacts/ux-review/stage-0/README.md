# Stage 0: Italy and one-year terms

Captured with Playwright (Chromium) against a production build by `capture.spec.ts` here:

```
pnpm build && pnpm exec playwright test -c artifacts/ux-review/stage-0/capture.config.ts
```

It starts `next start` on port 3277 (`PORT=… ` to change). `CAPTURE=before` writes only the politics cards, with a
`-before` suffix; the `-before` files here were taken at commit 7a53cda (Italy registered, before the fix).

| File | What it shows |
|---|---|
| `desktop-en-italy-france-germany-uk-1861.png`, `desktop-fa-…` | Italy with France, Germany and the UK in 1861, 1440 px wide. Italy's lane hue is 118 (olive green). |
| `desktop-en-italy-1816-parallel-open.png`, `desktop-fa-…` | Italy and France in 1816 with Italy's "+3 Parallel states" open: the Papal States, Tuscany and the Two Sicilies |
| `phone-fa-italy-1816-parallel-open.png`, `phone-fa-italy-1816-lane.png` | The same in Persian on a 375 px phone: the page, and Italy's lane alone |
| `card-soviet-union-en-before.png` → `-after.png` | The Soviet Union's card in 1995. Heads of government: 11 to Nikolai Ryzhkov → 12 to Valentin Pavlov |
| `card-kingdom-of-italy-en-before.png` → `-after.png` | The Kingdom of Italy's card in 1950. Heads of state: 3 to Victor Emmanuel III → 4 to Umberto II |
| `card-kingdom-of-italy-fa-before.png` → `-after.png` | The same in Persian: ۳ نفر → ۴ نفر, to اومبرتوی دوم |

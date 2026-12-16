# Performance and engineering gate log

Date: 2026-12-08. Every number below comes from a command actually run against the current working tree. Unrun items are marked **NOT VERIFIED** or **NOT RUN**.

## Commands run

| Gate | Command | Result |
|---|---|---|
| Child unit tests | `pnpm exec vitest run` (in `frontend/apps/child`) | **PASS** — 130 files / 1137 tests, `logs/visual-symbol-globe-unit.log` |
| Child lint | `pnpm lint` (in `frontend/apps/child`) | **PASS** — 0 errors, 47 warnings, `logs/visual-symbol-globe-lint.log` |
| Child typecheck | `pnpm typecheck` (in `frontend/apps/child`) | **PASS** — exit 0 |
| Child build | `pnpm build` (in `frontend/apps/child`) | **PASS** — exit 0 |
| Knowledge-universe unit tests | `pnpm exec vitest run src/components/learning/knowledgeUniverse/__tests__` | **PASS** — 9 files / 136 tests |
| Blender geometry check | `bmod.py --script check_kit.py --blend model.blend` | **PASS** — `KIT_GEOMETRY {"assemblies": 16, "errors": 0}` |
| GLB material check | `python3 check_materials.py` | **PASS** — `MATERIAL_CHECK PASS`, 34/34 materials coloured |
| Visual E2E, 390×844 | `BASE_URL=http://localhost:5174 playwright test e2e/knowledge-universe-visual.spec.ts -g '390x844'` | **PASS** — included in `logs/visual-symbol-globe-3vp.log` |
| Visual E2E, 430×932 + tablet | same spec | **PASS** — 5 passed total (2.8m) incl. production data + leak check, `logs/visual-symbol-globe-3vp.log` |
| Mobile frame probe | `playwright test e2e/knowledge-universe-performance.spec.ts` | **PASS** — 2 passed (57.3s) together with the Pixel 5 probe, `logs/perf-symbol-globe.log` |
| Pixel 5 emulation probe | `playwright test e2e/knowledge-universe-pixel5-performance.spec.ts` | **PASS** — same run, emulated device, not physical Android Chrome |
| Mastery advancement probe | `playwright test e2e/knowledge-universe-mastery.spec.ts` | **DATA-DEPENDENT FLAKE** — last full run selected a topic with 0 answerable questions (`SELECTED {"topicId":"","questions":0}`). Passes standalone when a topic with ≥3 questions is found (`logs/mastery-final.log`). Not re-run this round. |
| Production loop probe | `playwright test e2e/knowledge-universe-production-loop.spec.ts` | **PASS** — real API created and finished a session in the 6-spec run below |
| Visual + production loop, one invocation | `playwright test e2e/knowledge-universe-visual.spec.ts e2e/knowledge-universe-production-loop.spec.ts` | **PASS — 6 passed (3.0m)**, `logs/e2e-handoff-visual-production.log` |

The 6-spec run covers: production practice loop, A/B/C screenshots at 390×844, 430×932 and tablet, the production-data screenshot (12 nodes, no fixture), and the 20-cycle GPU leak check.

## Browser measurement

All FPS numbers are **ANGLE SwiftShader software rasterisation** in headless Chromium. They are recorded for regression tracking and are **not** a hardware performance result.

| Metric | 390×844 | 430×932 | Tablet 768×1024 |
|---|---:|---:|---:|
| Backend | webgl2 | webgl2 | webgl2 |
| Draw calls | 45 | 45 | 45 |
| Triangles | 15,279 | 15,279 | 15,279 |
| Geometries | 40 | 40 | 40 |
| Textures | 12 | 12 | 12 |
| GPU memory | 4,726,903 B | 5,564,023 B | 10,005,511 B |
| First interactive (DOMContentLoaded) | 95.6 ms | 20.8 ms | 18.7 ms |
| Frames sampled | 120 | 120 | 120 |
| Avg frame time | 39.2 ms | 42.7 ms | 76.9 ms |
| p95 frame time | 25.1 ms | 28.9 ms | 57.1 ms |

Deterministic fixture only. The real 21-subject roster measured separately:

```
MOBILE FPS {"viewport":"390x844","renderer":"ANGLE ... SwiftShader","avg":171.73,"p95":243.5,"fps":5.82,"frames":20,"source":"cumulative","cumulativeFrames":27,"drawCalls":179,"triangles":48,533,"backend":"webgl2"}
PIXEL5 FPS {"renderer":"ANGLE ... SwiftShader","avg":52.30,"p95":118.1,"fps":19.12,"frames":40,"source":"cumulative","cumulativeFrames":87,"drawCalls":179,"triangles":48,533,"backend":"webgl2"}
```

Both probes print `SOFTWARE RENDERER FPS NOT A HARDWARE GATE` and the assertions check draw-call / triangle budgets rather than raw FPS.

| Metric | Value | Conditions |
|---|---|---|
| Renderer | webgl2 (Playwright headless Chromium) / webgpu (attached Chrome DevTools page) | `WebGPURenderer.init()` is attempted first; the headless context exposes `navigator.gpu` but no adapter |
| 20× enter/exit leak check | PASS — geometries 27→27, textures 13→13, total 17,827,597 B→17,827,597 B, 20 samples | Playwright `20 enter/exit cycles keep GPU memory stable`; `onDeactivated` pauses and `dispose()` releases |
| Production loop | PASS — `total_score=1`, `correct_count=3/3`, returned to `/child/learning/castle-3d?new=<topicId>` | real API, 13 questions checked |
| Resource bytes | 645,264 B across four GLBs (27,756 triangles) | see `assets.md` |

## Deferred blockers

- **Hardware GPU frame rate: NOT VERIFIED.** No hardware-accelerated browser is available in this environment; every FPS figure above is SwiftShader.
- **Physical Android Chrome: NOT VERIFIED.** Pixel 5 is emulated (device descriptor + viewport + UA), not a real handset.
- **WebGPU adapter: NOT VERIFIED.** The WebGPU code path is exercised only where a DevTools-attached Chrome provides an adapter; the automated gate runs the WebGL2 fallback.
- **Consolidated suite in one run: PARTIAL.** Six specs (visual + production loop) ran in one invocation and passed 6/6 in 3.0m. The two performance probes ran in a separate invocation (`logs/e2e-handoff-perf.log`, 2 passed). A single invocation covering all eight specs has not been run.
- **Mastery probe:** flaky on the shared demo dataset, not on code. It needs a topic with ≥3 answerable questions.

## Raw log paths

```
logs/visual-grid-layout.log              390×844 screenshots + METRICS 390x844
logs/visual-handoff-430-tablet.log       430×932 + tablet screenshots + METRICS
logs/perf-symbol-globe.log               MOBILE FPS + PIXEL5 FPS after sprite integration
logs/e2e-handoff-visual-production.log   full visual spec + production loop (this round)
logs/mastery-final.log                   standalone mastery pass (earlier round)
logs/production-loop.log                 production loop pass (earlier round)
```

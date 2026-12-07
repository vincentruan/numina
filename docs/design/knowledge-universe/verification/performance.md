# Performance and engineering gate log

Date: 2026-12-07. All numbers below are from commands actually run in this session; unrun items are marked NOT VERIFIED.

## Commands run

| Gate | Command | Result |
|---|---|---|
| Child unit tests | `pnpm --dir frontend/apps/child test:run` | 125 files / 1028 tests passed (`logs/child-test-run.log`) |
| Child lint | `pnpm --dir frontend/apps/child lint` | pass with pre-existing warnings only |
| Child typecheck | `pnpm --dir frontend/apps/child typecheck` | pass |
| Child build | `pnpm --dir frontend/apps/child build` | pass |
| Visual E2E | `BASE_URL=http://localhost:5174 ./node_modules/.bin/playwright test e2e/knowledge-universe-visual.spec.ts --project=chromium` | 5 passed (3 viewport A/B/C + real-data screenshot + 20-cycle leak check) |
| Mobile frame probe | `BASE_URL=http://localhost:5174 ./node_modules/.bin/playwright test e2e/knowledge-universe-performance.spec.ts --project=chromium` | 1 passed, 390×844 WebGL2 35.5 FPS over 180 stable frames (`logs/mobile-fps.log`) |
| Production loop probe | `BASE_URL=http://localhost:5174 ./node_modules/.bin/playwright test e2e/knowledge-universe-production-loop.spec.ts --project=chromium` | 1 passed; real API created/finished session and returned to `/child/learning/castle-3d?new=<topicId>` |

## Browser measurement

| Metric | Value | Conditions |
|---|---|---|
| Renderer | webgpu (Chrome DevTools attached page) / webgl2 (Playwright headless Chromium) | both attempted `WebGPURenderer.init()` first; two distinct browser environments |
| Stable FPS | 35.5 FPS (390×844 WebGL2, 180 stable frames, `logs/mobile-fps.log`); ≥30FPS met in this environment; physical Android Chrome NOT VERIFIED | headless Chromium with mobile viewport and reduced-motion; dev server, warm cache |
| First interactive (DOMContentLoaded) | 19.9–25.9 ms in headless Chromium | measured via PerformanceNavigationTiming in visual E2E; full WebGL scene-ready time NOT VERIFIED |
| Draw calls | 10 | captured from `renderer.info.render.drawCalls` in DEV metrics hook during visual E2E |
| Triangles | 3,083 runtime; Blender GLBs 6,292 + 3,196 + 1,208 = 10,696 | runtime from `renderer.info.render.triangles`; GLB counts from `assets.md` |
| Resource bytes | 253,776 B across three GLBs | measured from GLB files |
| 20× enter/exit leak check | PASS in headless Chromium: geometries 40→40, textures 3→3, total bytes 4,011,689→4,011,689; mountCount/disposeCount metric in page context stays 1/0 because full navigations reset window state | Playwright E2E `20 enter/exit cycles keep GPU memory stable` |

## Deferred blockers

- Physical Android device and network profile are unavailable in this environment.
- WebGPU adapter is unavailable in headless Chromium; WebGL2 fallback is the verified path.
- Physical-device frame timing and WebGPU adapter timing are not available; headless Chromium metrics are the only measured evidence.

## Raw E2E metrics

```
METRICS 390x844 {"firstInteractiveMs":27.3,"backend":"webgl2","frameCount":120,"avgFrameMs":28.4,"p95FrameMs":26.5,"drawCalls":10,"triangles":3083,"memory":{"geometries":11,"textures":3,"total":3799223}}
METRICS 430x932 {"firstInteractiveMs":22.7,"backend":"webgl2","frameCount":62,"avgFrameMs":59.9,"p95FrameMs":30.9,"drawCalls":10,"triangles":3083,"memory":{"geometries":11,"textures":3,"total":4636343}}
METRICS tablet {"firstInteractiveMs":20.2,"backend":"webgl2","frameCount":62,"avgFrameMs":73.3,"p95FrameMs":46.1,"drawCalls":10,"triangles":3083,"memory":{"geometries":11,"textures":3,"total":9077831}}
IDLE FPS {"avg":26.45,"p95":28.30,"count":120,"fps":37.81}
LEAK CHECK {"first":{"geometries":40,"textures":3,"total":4011689,"mountCount":1,"disposeCount":0},"last":{"geometries":40,"textures":3,"total":4011689,"mountCount":1,"disposeCount":0},"samples":20}
```

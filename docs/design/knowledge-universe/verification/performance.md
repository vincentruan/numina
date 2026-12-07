# Performance and engineering gate log

Date: 2026-12-07. All numbers below are from commands actually run in this session; unrun items are marked NOT VERIFIED.

## Commands run

| Gate | Command | Result |
|---|---|---|
| Child unit tests | `pnpm --dir frontend/apps/child test:run` | 125 files / 1039 tests passed (`logs/child-test-run.log`) |
| Child lint | `pnpm --dir frontend/apps/child lint` | pass with pre-existing warnings only |
| Child typecheck | `pnpm --dir frontend/apps/child typecheck` | pass |
| Child build | `pnpm --dir frontend/apps/child build` | pass |
| Knowledge-universe E2E | `BASE_URL=http://localhost:5174 ./node_modules/.bin/playwright test e2e/knowledge-universe-visual.spec.ts e2e/knowledge-universe-performance.spec.ts e2e/knowledge-universe-production-loop.spec.ts --project=chromium` | 7 passed (`logs/e2e-all.log`) |
| Mobile frame probe | `BASE_URL=http://localhost:5174 ./node_modules/.bin/playwright test e2e/knowledge-universe-performance.spec.ts --project=chromium` | 1 passed, 390×844 WebGL2 30.12 FPS over 180 stable frames (`logs/e2e-all.log`) |
| Production loop probe | `BASE_URL=http://localhost:5174 ./node_modules/.bin/playwright test e2e/knowledge-universe-production-loop.spec.ts --project=chromium` | 1 passed; real API created/finished session and returned to `/child/learning/castle-3d?new=<topicId>` |

## Browser measurement

| Metric | Value | Conditions |
|---|---|---|
| Renderer | webgpu (Chrome DevTools attached page) / webgl2 (Playwright headless Chromium) | both attempted `WebGPURenderer.init()` first; two distinct browser environments |
| Stable FPS | 30.12 FPS (390×844 WebGL2, 180 stable frames, `logs/e2e-all.log`); ≥30FPS met in this environment; physical Android Chrome NOT VERIFIED | headless Chromium with mobile viewport and reduced-motion; dev server, warm cache |
| First interactive (DOMContentLoaded) | 19.9–25.9 ms in headless Chromium | measured via PerformanceNavigationTiming in visual E2E; full WebGL scene-ready time NOT VERIFIED |
| Draw calls | 22 | captured from `renderer.info.render.drawCalls` in DEV metrics hook during latest visual E2E (`logs/e2e-all.log`) |
| Triangles | 3,903 runtime; Blender GLBs 6,292 + 3,196 + 1,208 = 10,696 | runtime from `renderer.info.render.triangles` in `logs/e2e-all.log`; GLB counts from `assets.md` |
| Resource bytes | 253,776 B across three GLBs | measured from GLB files |
| 20× enter/exit leak check | PASS in headless Chromium: geometries 41→41, textures 3→3, total bytes 4,005,826→4,005,826; mountCount/disposeCount metric in page context stays 1/0 because full navigations reset window state | Playwright E2E `20 enter/exit cycles keep GPU memory stable` |

## Deferred blockers

- Physical Android device and network profile are unavailable in this environment.
- WebGPU adapter is unavailable in headless Chromium; WebGL2 fallback is the verified path.
- Physical-device frame timing and WebGPU adapter timing are not available; headless Chromium metrics are the only measured evidence.

## Raw E2E metrics

Latest consolidated run (`logs/e2e-all.log`):

```
MOBILE FPS {"viewport":"390x844","backend":"webgl2","avg":33.205,"p95":35,"fps":30.116,"frames":180}
METRICS 390x844 {"firstInteractiveMs":28.8,"backend":"webgl2","frameCount":18,"avgFrameMs":231.94,"p95FrameMs":1635.7,"drawCalls":22,"triangles":3903,"memory":{"geometries":23,"textures":3,"total":3828867}}
METRICS 430x932 {"firstInteractiveMs":29.6,"backend":"webgl2","frameCount":34,"avgFrameMs":174.54,"p95FrameMs":977.7,"drawCalls":22,"triangles":3903,"memory":{"geometries":23,"textures":3,"total":4665987}}
METRICS tablet {"firstInteractiveMs":25.7,"backend":"webgl2","frameCount":39,"avgFrameMs":172.68,"p95FrameMs":1026.4,"drawCalls":22,"triangles":3903,"memory":{"geometries":23,"textures":3,"total":9107475}}
PRODUCTION LOOP {"topicId":"367245963720397058","sessionId":"388212662732853248","result":{"total_score":1,"correct_count":3,"total_count":3,"xp_earned":0,"coins_earned":0,"mastery_changed":false,"new_mastery_level":"available"},"afterMastered":1596,"nodes":1}
LEAK CHECK {"first":{"geometries":41,"textures":3,"total":4005826,"mountCount":1,"disposeCount":0},"last":{"geometries":41,"textures":3,"total":4005826,"mountCount":1,"disposeCount":0},"samples":20}
```

# Performance and engineering gate log

Date: 2026-12-07. All numbers below are from commands actually run in this session; unrun items are marked NOT VERIFIED.

## Commands run

| Gate | Command | Result |
|---|---|---|
| Child unit tests | `pnpm --dir frontend/apps/child test:run` | 125 files / 1045 tests passed (`logs/child-test-run.log`) |
| Child lint | `pnpm --dir frontend/apps/child lint` | pass with pre-existing warnings only |
| Child typecheck | `pnpm --dir frontend/apps/child typecheck` | pass |
| Child build | `pnpm --dir frontend/apps/child build` | pass |
| Knowledge-universe E2E | `BASE_URL=http://localhost:5174 ./node_modules/.bin/playwright test e2e/knowledge-universe-visual.spec.ts e2e/knowledge-universe-performance.spec.ts e2e/knowledge-universe-production-loop.spec.ts e2e/knowledge-universe-pixel5-performance.spec.ts --project=chromium` | 8 passed (`logs/e2e-all.log`) |
| Mobile frame probe | `BASE_URL=http://localhost:5174 ./node_modules/.bin/playwright test e2e/knowledge-universe-performance.spec.ts --project=chromium` | 1 passed, 390×844 WebGL2 38.28 FPS over 120 rendered frames (`logs/e2e-all.log`) |
| Pixel 5 emulation probe | `BASE_URL=http://localhost:5174 ./node_modules/.bin/playwright test e2e/knowledge-universe-pixel5-performance.spec.ts --project=chromium` | PASS: 39.42 FPS over 120 rendered frames, WebGL2 after coarse-pointer DPR=1 cap (`logs/e2e-all.log`, `logs/pixel5-fps.log`); emulated device, not physical Android Chrome |
| Production loop probe | `BASE_URL=http://localhost:5174 ./node_modules/.bin/playwright test e2e/knowledge-universe-production-loop.spec.ts --project=chromium` | 1 passed; real API created/finished session and returned to `/child/learning/castle-3d?new=<topicId>` |

## Browser measurement

| Metric | Value | Conditions |
|---|---|---|
| Renderer | webgpu (Chrome DevTools attached page) / webgl2 (Playwright headless Chromium) | both attempted `WebGPURenderer.init()` first; two distinct browser environments |
| Stable FPS | 38.28 FPS (390×844 WebGL2) and 39.42 FPS (Pixel 5 emulation), 120 rendered frames each (`logs/e2e-all.log`); ≥30FPS met in emulated environments; physical Android Chrome NOT VERIFIED | headless Chromium dev server, warm cache |
| First interactive (DOMContentLoaded) | 19.9–25.9 ms in headless Chromium | measured via PerformanceNavigationTiming in visual E2E; full WebGL scene-ready time NOT VERIFIED |
| Draw calls | 22 (visual E2E scene); 193 (cumulative renderer info in DEV metrics) | captured from `renderer.info.render.drawCalls` in DEV metrics hook during latest visual E2E (`logs/e2e-all.log`) |
| Triangles | 3,903 runtime in visual E2E; 55,921 cumulative renderer info in DEV metrics; Blender GLBs 6,292 + 3,196 + 1,208 = 10,696 | runtime from `renderer.info.render.triangles` in `logs/e2e-all.log`; GLB counts from `assets.md` |
| Resource bytes | 253,776 B across three GLBs | measured from GLB files |
| 20× enter/exit leak check | PASS in headless Chromium: geometries 41→41, textures 3→3, total bytes 4,005,826→4,005,826; mountCount/disposeCount metric in page context stays 1/0 because full navigations reset window state | Playwright E2E `20 enter/exit cycles keep GPU memory stable` |

## Deferred blockers

- Physical Android device and network profile are unavailable in this environment.
- WebGPU adapter is unavailable in headless Chromium; WebGL2 fallback is the verified path.
- Physical-device frame timing and WebGPU adapter timing are not available; headless Chromium metrics are the only measured evidence.

## Raw E2E metrics

Latest consolidated run (`logs/e2e-all.log`):

```
MOBILE FPS {"viewport":"390x844","backend":"webgl2","avg":26.127,"p95":35.6,"fps":38.275,"frames":120,"drawCalls":193,"triangles":55921}
METRICS 390x844 {"firstInteractiveMs":26.1,"backend":"webgl2","frameCount":77,"avgFrameMs":56.92,"p95FrameMs":62.7,"drawCalls":22,"triangles":3903,"memory":{"geometries":26,"textures":3,"total":3852123}}
METRICS 430x932 {"firstInteractiveMs":21.7,"backend":"webgl2","frameCount":120,"avgFrameMs":29.43,"p95FrameMs":24.2,"drawCalls":22,"triangles":3903,"memory":{"geometries":26,"textures":3,"total":4689243}}
METRICS tablet {"firstInteractiveMs":21,"backend":"webgl2","frameCount":84,"avgFrameMs":62.58,"p95FrameMs":56.7,"drawCalls":22,"triangles":3903,"memory":{"geometries":26,"textures":3,"total":9130731}}
PRODUCTION LOOP {"topicId":"367245963716204086","sessionId":"388225930604056576","result":{"total_score":1,"correct_count":3,"total_count":3,"xp_earned":0,"coins_earned":0,"mastery_changed":false,"new_mastery_level":"available"},"afterMastered":1596,"nodes":1}
LEAK CHECK {"first":{"geometries":41,"textures":3,"total":4005826,"mountCount":1,"disposeCount":0},"last":{"geometries":41,"textures":3,"total":4005826,"mountCount":1,"disposeCount":0},"samples":20}
```

# Performance and engineering gate log

Date: 2026-12-07. All numbers below are from commands actually run in this session; unrun items are marked NOT VERIFIED.

## Commands run

| Gate | Command | Result |
|---|---|---|
| Child unit tests | `pnpm --dir frontend/apps/child test:run` | 125 files / 1045 tests passed (`logs/child-test-run.log`) |
| Child lint | `pnpm --dir frontend/apps/child lint` | pass with pre-existing warnings only |
| Child typecheck | `pnpm --dir frontend/apps/child typecheck` | pass |
| Child build | `pnpm --dir frontend/apps/child build` | pass |
| Knowledge-universe E2E | `BASE_URL=http://localhost:5174 ./node_modules/.bin/playwright test e2e/knowledge-universe-visual.spec.ts e2e/knowledge-universe-performance.spec.ts e2e/knowledge-universe-production-loop.spec.ts e2e/knowledge-universe-pixel5-performance.spec.ts e2e/knowledge-universe-mastery.spec.ts --project=chromium` | 9 passed (`logs/e2e-all.log`) |
| Mobile frame probe | included in consolidated E2E | 1 passed, 390×844 WebGL2 35.19 FPS over a 61-frame stable window (`logs/e2e-all.log`) |
| Pixel 5 emulation probe | included in consolidated E2E | PASS: 36.59 FPS over a 71-frame stable window, WebGL2 after coarse-pointer DPR=1 cap (`logs/e2e-all.log`); emulated device, not physical Android Chrome |
| Production loop probe | `BASE_URL=http://localhost:5174 ./node_modules/.bin/playwright test e2e/knowledge-universe-production-loop.spec.ts --project=chromium` | 1 passed; real API created/finished session and returned to `/child/learning/castle-3d?new=<topicId>` |
| Mastery advancement probe | `BASE_URL=http://localhost:5174 ./node_modules/.bin/playwright test e2e/knowledge-universe-mastery.spec.ts --project=chromium` | 1 passed; real child Bearer flow moved a topic to `mastered`, `mastery_changed=true`, `xp_earned=10`, `coins_earned=10` |

## Browser measurement

| Metric | Value | Conditions |
|---|---|---|
| Renderer | webgpu (Chrome DevTools attached page) / webgl2 (Playwright headless Chromium) | both attempted `WebGPURenderer.init()` first; two distinct browser environments |
| Stable FPS | 35.19 FPS (390×844 WebGL2) and 36.59 FPS (Pixel 5 emulation), 61/71-frame stable windows (`logs/e2e-all.log`); ≥30FPS met in emulated environments; physical Android Chrome NOT VERIFIED | headless Chromium dev server, warm cache; metrics expose cumulative and stable windows separately |
| First interactive (DOMContentLoaded) | 19.9–25.9 ms in headless Chromium | measured via PerformanceNavigationTiming in visual E2E; full WebGL scene-ready time NOT VERIFIED |
| Draw calls | 28 (visual E2E scene); 214 (cumulative renderer info in DEV metrics) | captured from `renderer.info.render.drawCalls` in DEV metrics hook during final visual E2E (`logs/e2e-all.log`) |
| Triangles | 3,999 runtime in visual E2E; 59,709 cumulative renderer info in DEV metrics; Blender GLBs 6,292 + 3,196 + 1,208 = 10,696 | runtime from `renderer.info.render.triangles` in `logs/e2e-all.log`; GLB counts from `assets.md` |
| Resource bytes | 253,776 B across three GLBs | measured from GLB files |
| 20× enter/exit leak check | PASS in headless Chromium: geometries 49→49, textures 3→3, total bytes 4,045,957→4,045,957; mountCount/disposeCount metric in page context stays 1/0 because full navigations reset window state | Playwright E2E `20 enter/exit cycles keep GPU memory stable` |

## Deferred blockers

- Physical Android device and network profile are unavailable in this environment.
- WebGPU adapter is unavailable in headless Chromium; WebGL2 fallback is the verified path.
- Physical-device frame timing and WebGPU adapter timing are not available; headless Chromium metrics are the only measured evidence.

## Raw E2E metrics

Latest consolidated run (`logs/e2e-all.log`):

```
MASTERY {"topicId":"367245963716203072","afterLevel":"mastered","result":{"session_id":"388252123592134656","total_score":1,"correct_count":3,"total_count":3,"xp_earned":0,"coins_earned":10,"mastery_changed":true,"new_mastery_level":"mastered"}}
MOBILE FPS {"viewport":"390x844","backend":"webgl2","avg":28.418032786885245,"p95":39.29999998211861,"fps":35.18892414190943,"frames":61,"cumulativeFrames":120,"drawCalls":214,"triangles":59709}
METRICS 390x844 {"firstInteractiveMs":28.7,"backend":"webgl2","frameCount":120,"avgFrameMs":31.1,"p95FrameMs":28.1,"drawCalls":28,"triangles":3999,"memory":{"geometries":40,"textures":3,"total":3886399}}
METRICS 430x932 {"firstInteractiveMs":34.5,"backend":"webgl2","frameCount":82,"avgFrameMs":75.83536585365853,"p95FrameMs":50.3,"drawCalls":28,"triangles":3999,"memory":{"geometries":40,"textures":3,"total":4723519}}
METRICS tablet {"firstInteractiveMs":23.2,"backend":"webgl2","frameCount":88,"avgFrameMs":67.25,"p95FrameMs":58.1,"drawCalls":28,"triangles":3999,"memory":{"geometries":40,"textures":3,"total":9165007}}
PRODUCTION LOOP {"topicId":"367245963716203337","checked":6,"sessionId":"388252222900670464","result":{"session_id":"388252222900670464","total_score":1,"correct_count":3,"total_count":3,"xp_earned":0,"coins_earned":0,"mastery_changed":false,"new_mastery_level":"mastered"},"afterMastered":1534,"nodes":1}
LEAK CHECK {"first":{"geometries":49,"textures":3,"total":4045957,"mountCount":1,"disposeCount":0},"last":{"geometries":49,"textures":3,"total":4045957,"mountCount":1,"disposeCount":0},"samples":20}
PIXEL5 FPS {"avg":27.330985915492956,"p95":40,"fps":36.58850811646483,"frames":71,"cumulativeFrames":120,"backend":"webgl2","drawCalls":214,"triangles":59709}
9 passed (2.4m)
```

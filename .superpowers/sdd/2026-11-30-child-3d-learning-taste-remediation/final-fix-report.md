# Final fix wave report — 2026-11-30

Scope: all Important findings from the final review of `docs/superpowers/plans/2026-11-30-child-3d-learning-taste-remediation.md`.
Branch: `fix/3d-learning-interaction-taste`; start HEAD `7eb3a11e`.

## TDD evidence (RED → GREEN)

### 1. Castle facade picking

- RED: `frontend/apps/child && pnpm test:run src/components/learning/castle3d/__tests__/CastleFacadePicking.test.ts src/utils/__tests__/domainLabel.casing.test.ts`
  - 3 failed / 1 passed in `CastleFacadePicking.test.ts`: facade shell and front-facing bricks had `userData.subject === undefined`; real `Raycaster` first-hit on the facade returned `undefined` instead of `mathematics`. Window-priority characterization passed.
- GREEN: same focused command after fix — 8 passed / 2 test files.
- Fix: `buildTower()` tags all meshes in the tower subtree with `subject`; `buildFloor()` accepts an optional subject so standalone floors are also pickable; window raycasts remain ahead of tower picks in `CastlePanorama.handlePick()`.

### 2. BabyLearningPage CSS regression

- RED: `frontend/apps/main && pnpm test:run src/utils/__tests__/domainLabel.casing.test.ts src/pages/__tests__/BabyLearningLayoutRegression.test.ts`
  - new CSS structure test failed: `.baby-learning-page` rule contained only `scroll-padding-top: 64px`; `min-height` and `padding-bottom` were orphaned after `[data-module-anchor]`.
- GREEN: same focused command after fix — 8 passed / 2 test files.
- Fix: restored `min-height: 100vh` and `padding-bottom: 20px` inside `.baby-learning-page`; kept the two scroll rules as separate valid blocks. Regression test asserts rule membership and absence of orphaned declarations.

### 3. Lowercase domain slug leak

- RED child: `pnpm test:run src/utils/__tests__/domainLabel.casing.test.ts` — `fractions` returned raw in zh-CN and en-US (2 failed / 2 passed).
- RED main: same focused file in `frontend/apps/main` — identical 2 failures.
- GREEN after fix: child focused suite 8/8; main focused suite 8/8.
- Fix: both `domainLabel()` helpers try the exact locale key first, then a title-cased key, and return the raw string only when no translation exists. Added `learning.domains.Fractions` and `learning.domains.Geometry` to the child en-US catalog (it previously had no `learning.domains` section); main en-US already had those keys. Unknown-domain fallback is covered in both apps.

## Full verification (after fixes)

| Command | Result |
|---|---|
| `frontend/apps/child: pnpm test:run` | PASS — 104 files, 930 tests |
| `frontend/apps/child: pnpm typecheck` | PASS |
| `frontend/apps/child: pnpm exec eslint <touched files>` | PASS (no output) |
| `frontend/apps/main: pnpm test:run` | PASS — 120 files, 1397 tests |
| `frontend/apps/main: pnpm typecheck` | PASS |
| `frontend/apps/main: pnpm exec eslint <touched files>` | PASS (no output) |

Logs: `/tmp/final-fix-child-full.log`, `/tmp/final-fix-child-tsc.log`, `/tmp/final-fix-child-lint.log`, `/tmp/final-fix-main-full.log`, `/tmp/final-fix-main-tsc.log`, `/tmp/final-fix-main-lint.log` (local, not repository evidence).

## Screenshot attempt (finding 4)

One bounded attempt with real browser tooling:

- Health check: child dev server `http://localhost:5174/child/learning/ocean-3d` returned a rendered page; `bsk doctor` reported daemon and one connected browser; Chrome DevTools MCP opened the ocean route and confirmed rendered DOM.
- Attempted states: child ocean L0 (Chrome DevTools MCP viewport attempt), plus inspection of the available browser tooling for castle panorama and parent castle routes.
- Constraint: Chrome DevTools MCP `resize_page(390, 844)` produced a 500x844 viewport (Chrome's enforced minimum); a 390x844 headless CLI capture produced a blank image; a CDP port probe did not yield a controllable endpoint. No 390x844 screenshot satisfying the evidence contract was produced.
- Result: all six screenshot states remain **未验证**. No screenshot files, hashes, or visual pass claims were added to the repository. Temporary/mis-sized captures were moved out of `dogfood-output/` and are not evidence. No dev server was started by this wave; the existing pre-wave servers were left untouched.

## Files changed

- `frontend/apps/child/src/components/learning/castle3d/CastleSceneBuilder.ts`
- `frontend/apps/child/src/components/learning/castle3d/__tests__/CastleFacadePicking.test.ts` (new)
- `frontend/apps/child/src/i18n/locales/en-US.ts`
- `frontend/apps/child/src/utils/domainLabel.ts`
- `frontend/apps/child/src/utils/__tests__/domainLabel.casing.test.ts` (new)
- `frontend/apps/main/src/pages/BabyLearningPage.vue`
- `frontend/apps/main/src/pages/__tests__/BabyLearningLayoutRegression.test.ts`
- `frontend/apps/main/src/utils/domainLabel.ts`
- `frontend/apps/main/src/utils/__tests__/domainLabel.casing.test.ts` (new)

The pre-existing untracked plan document `docs/superpowers/plans/2026-11-30-child-3d-learning-taste-remediation.md` is not part of this wave.

## Concerns

- Visual evidence remains open: six target screenshots are 未验证; no fabricated files or hashes.
- The child en-US domain catalog still lacks most title-case domain translations. This wave added only the two keys needed by the casing regression; other English domains continue to fall back to raw API strings by existing design.
- `tagTowerMeshes()` mutates mesh `userData` after construction. This is bounded to tower subtrees and preserves `type`, `floorIndex`, `floor`, and `window` fields.
- Main app full `pnpm lint` remains red on six pre-existing errors in untouched files; touched-file lint is clean, as required.

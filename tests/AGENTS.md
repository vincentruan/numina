# tests/AGENTS.md

E2E, visual regression, and test infrastructure guidance.

## Directory Structure

```
tests/
├── e2e/              # Playwright specs (*.spec.ts) + Python smoke
│   └── scripts/      # Shell runners (acceptance.sh, extended.sh …)
├── visual/           # Visual regression (visual.config.ts, visual-check.*)
├── lib/              # TS shared utilities (auth, fixtures, routes)
├── data/             # Python test data (factories/, scenarios/, seed_data.py)
├── fixtures/         # Static fixtures (openapi.snapshot.json)
├── tools/            # Standalone tools (screenshot/, page-agent/ config)
├── scripts/          # Helper scripts (update-openapi-snapshot.js)
└── playwright.config.ts / tsconfig.json / package.json
```

## Commands

```bash
# E2E tests (from repo root)
pnpm exec playwright test                    # all specs
pnpm exec playwright test --project=chromium # specific browser

# Python backend tests (from server/)
uv run pytest tests/ -v                      # full suite

# Visual regression
pnpm exec playwright test --config=tests/visual/visual.config.ts
```

## Rules

- New E2E specs go in `tests/e2e/`, shell scripts in `tests/e2e/scripts/`
- Screenshot outputs (`.png`) are `.gitignore`-excluded — do not commit
- Playwright projects: `chromium` (all specs) and `webkit` (only the standalone `floating-tabbar.spec.ts`, which needs no backend). Run `--project=webkit`; if the WebKit browser binary is not installed, report those cases as **unverified** — never as passed.
- Shared spec helpers live in `tests/lib/` (e.g. `tabbar-harness.ts` for the floating-tabbar specs).
- Backend tests live in `server/tests/` (see [`server/AGENTS.md`](../server/AGENTS.md) §Quality Commands)

## Solutions (Test/Seed Lessons Learned)

| Doc | Topic |
|-----|-------|
| [`audit-service-session-closure`](../docs/solutions/test-failures/audit-service-session-closure-test-isolation-2026-05-14.md) | SQLAlchemy session 关闭破坏测试隔离 |
| [`extraction-failure-samples`](../docs/solutions/test-failures/2026-05-19-extraction-failure-samples.md) | Agent 结果提取诊断协议 |

## Links

- Root [`AGENTS.md`](../AGENTS.md) — behavioral guidelines, project overview
- [`server/AGENTS.md`](../server/AGENTS.md) — backend quality commands
- [`frontend/AGENTS.md`](../frontend/AGENTS.md) — frontend quality commands

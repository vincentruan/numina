# Child simulation tests: separate ID spaces and stateful 404s

Date: 2026-12-05

## Problem

A child-app UI audit flagged five API failures that looked like broken pages:

- `/child/assets/<id>` returned 404.
- teach-back start returned 422.
- practice start returned 404 `PRACTICE_NO_QUESTIONS_AVAILABLE`.
- `/child/learning/session/<id>` returned 404.
- `/child/learning/path/<id>` returned 404.

Treating all five as code defects leads to wrong fixes: disabling authorization filters, misclassifying stateful errors, or inventing sessions and paths.

## Root cause

The routes use different ID spaces:

- `asset_id`: an asset owned by the current child, non-archived.
- `topic_id`: a numeric learning topic ID.
- `topic_key`: a stable topic key used by the teach-back allowlist.
- `session_id`: a learning session ID created by `POST /child/learning/sessions`.
- `path_id`: a learning path ID from `GET /child/learning/paths`.

A Snowflake topic ID is not a session ID or path ID. A numeric string is valid for Pydantic `int` fields; v2 coerces it. The teach-back 422 in the audit was a business validation result — the selected topic was not in `TEACH_BACK_ENABLED_TOPIC_KEYS`, not mastered, or lacked approved confusions.

`PRACTICE_NO_QUESTIONS_AVAILABLE` is a stateful request result, not a missing route. It means no approved question matched the topic, difficulty, mode, and recency filters. The previous 404 mapping made it look like a dead endpoint.

## Resolution

- Keep authorization filters strict: child asset detail must reject adult-owned and sibling-owned assets.
- Re-test asset detail with `realized_asset_id` from the same child's wish, or a child-owned treasure asset.
- Re-test sessions with `session.id` returned by session creation and paths with `path.id` from the paths list.
- For teach-back, pick a mastered topic whose `topic_key` is in the allowlist and has approved `topic_confusions`; inspect the response `details.field/message` before changing code.
- Keep `PRACTICE_NO_QUESTIONS_AVAILABLE` mapped to 422. It is a request-state conflict, not a missing resource. The frontend already maps the code to child-friendly copy.

## Verification

```bash
uv run pytest tests/backend/routers/test_practice.py -v
pnpm --dir frontend/apps/child test:run
```

## Anti-patterns

- Do not remove `Asset.user_id == user.id` from child asset detail to make a manual URL work.
- Do not route a topic ID into `/learning/session/:id` and call the resulting 404 a page bug.
- Do not change `PRACTICE_NO_QUESTIONS_AVAILABLE` to a success response; the child should get a clear "try another topic" state.

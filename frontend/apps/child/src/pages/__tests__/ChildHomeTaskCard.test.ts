/** Regression: home tasks and the castle entry must be separate cards. */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const sourcePath = resolve(process.cwd(), "src/pages/ChildHomePage.vue");

describe("ChildHomePage task card", () => {
  const source = readFileSync(sourcePath, "utf8");

  // Match the token inside the class attribute so sibling classes such as
  // `home-section` do not break the assertion or pin its order.
  const TASKS_CARD = /class="[^"]*\btoday-tasks-card\b[^"]*"/;
  const CASTLE_ENTRY = /class="[^"]*\bcastle-entry\b[^"]*"/;

  it("wraps today's chores in a dedicated section card", () => {
    expect(source).toMatch(TASKS_CARD);
  });

  it("keeps the castle entry out of the tasks card", () => {
    const tasksIndex = source.search(TASKS_CARD);
    const castleIndex = source.search(CASTLE_ENTRY);
    expect(tasksIndex).toBeGreaterThan(-1);
    expect(castleIndex).toBeGreaterThan(-1);
    expect(castleIndex).toBeLessThan(tasksIndex);
  });
});

/** Regression: home tasks and the castle entry must be separate cards. */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const sourcePath = resolve(process.cwd(), "src/pages/ChildHomePage.vue");

describe("ChildHomePage task card", () => {
  const source = readFileSync(sourcePath, "utf8");

  it("wraps today's chores in a dedicated section card", () => {
    expect(source).toContain('class="section-card today-tasks-card"');
  });

  it("keeps the castle entry out of the tasks card", () => {
    const tasksIndex = source.indexOf('class="section-card today-tasks-card"');
    const castleIndex = source.indexOf('class="castle-entry section-card"');
    expect(tasksIndex).toBeGreaterThan(-1);
    expect(castleIndex).toBeGreaterThan(-1);
    expect(castleIndex).toBeLessThan(tasksIndex);
  });
});

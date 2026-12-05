import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const source = readFileSync(
  resolve(__dirname, "../CastlePanorama.vue"),
  "utf8",
).replace(/<!--[\s\S]*?-->/g, "");

describe("CastlePanorama subject plaques", () => {
  it("passes the projected labels to the overlay", () => {
    expect(source).toMatch(/<CastleTowerOverlay[\s\S]*?:labels="towerLabels"/);
    expect(source).not.toMatch(/<CastleTowerOverlay[\s\S]*?:labels="\[\]"/);
  });
});

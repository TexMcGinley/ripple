import { describe, expect, it } from "vitest";
import type { AgentCreated } from "@ripple/shared";
import { activityTime, newlyCreated } from "./agent";

const made = (id: string): AgentCreated => ({ id, name: id, file: `${id}.rl`, fix: false, at: "2026-12-10T12:00:00.000Z" });

describe("agent activity in the app", () => {
  it("toasts nothing on the first poll, then only new scenarios, oldest first", () => {
    expect(newlyCreated(null, [made("b"), made("a")])).toEqual([]);
    expect(newlyCreated(new Set(["a"]), [made("c"), made("b"), made("a")]).map((c) => c.id)).toEqual(["b", "c"]);
    expect(newlyCreated(new Set(["a", "b"]), [made("b"), made("a")])).toEqual([]);
  });

  it("shows the time of day, and nothing for a bad time", () => {
    expect(activityTime("2026-12-10T12:03:27.000Z")).toMatch(/^\d\d:03:27$/);
    expect(activityTime("nope")).toBe("");
  });
});

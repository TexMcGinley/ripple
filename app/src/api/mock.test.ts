import { describe, expect, it } from "vitest";
import { createMockClient } from "./mock";

describe("mock settings client", () => {
  it("lists effective settings, previews a patch and runs it", async () => {
    const client = createMockClient();
    const [first] = await client.listScenarios();
    expect(first).toBeDefined();
    const id = first?.id ?? "";
    const settings = await client.getSettings(id);
    expect(settings.effective.find((setting) => setting.id === "stock.supplier.X")).toMatchObject({
      value: 40,
      setBy: "default",
    });

    const preview = await client.previewSettings(id, { "stock.supplier.X": "thin" });
    expect(preview.changes.join(" ")).toContain("changed");
    expect(preview.name).toContain("thin stocks");

    const results = await client.runSettings(id, { patch: { "stock.supplier.X": "thin" } });
    expect(results.scenario.assumptions.stock?.find((rule) => rule.supplier === "X")?.days).toBe(5);
    expect((await client.listScenarios()).some((scenario) => scenario.id === results.scenario.id)).toBe(true);
  });
});
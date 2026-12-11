// While the base store loads, the API answers 503 with loading: true, and the
// app shell is still served.
import type { AddressInfo } from "node:net";
import { describe, expect, it } from "vitest";
import { createApp, type ServiceHolder } from "../src/app.js";

describe("loading gate", () => {
  it("answers 503 until the service is ready", async () => {
    const holder: ServiceHolder = { current: null, error: null };
    const server = createApp({ holder, appDist: "missing-dist" }).listen(0);
    try {
      const port = (server.address() as AddressInfo).port;
      const res = await fetch(`http://127.0.0.1:${port}/api/meta`);
      expect(res.status).toBe(503);
      expect(await res.json()).toMatchObject({ loading: true });
      holder.error = "Could not open stores/base.rl";
      const failed = await fetch(`http://127.0.0.1:${port}/api/meta`);
      expect(failed.status).toBe(500);
    } finally {
      server.close();
    }
  });
});

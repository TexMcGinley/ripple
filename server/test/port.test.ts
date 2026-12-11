// The port check behind "Port 4400 is in use" (run C1).
import { createServer, type Server } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { portTaken } from "../src/port.js";

let held: Server | null = null;

afterEach(async () => {
  await new Promise<void>((resolve) => (held ? held.close(() => resolve()) : resolve()));
  held = null;
});

function listenOn(host: string): Promise<number> {
  return new Promise((resolve) => {
    held = createServer();
    held.listen(0, host, () => {
      const address = held?.address();
      resolve(typeof address === "object" && address ? address.port : 0);
    });
  });
}

describe("portTaken", () => {
  it("sees a server on IPv4 loopback", async () => {
    expect(await portTaken(await listenOn("127.0.0.1"))).toBe(true);
  });
  it("is false once the port is free", async () => {
    const port = await listenOn("127.0.0.1");
    await new Promise<void>((resolve) => held?.close(() => resolve()));
    held = null;
    expect(await portTaken(port)).toBe(false);
  });
});

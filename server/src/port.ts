// Is something already answering on this port? A second listen can succeed on
// Windows when the other server holds the other address family (IPv4 or IPv6),
// so ask both loopback addresses before listening.
import { connect } from "node:net";

function answers(host: string, port: number, timeoutMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect({ host, port });
    const done = (taken: boolean): void => {
      socket.destroy();
      resolve(taken);
    };
    socket.setTimeout(timeoutMs, () => done(false));
    socket.once("connect", () => done(true));
    socket.once("error", () => done(false));
  });
}

export async function portTaken(port: number, timeoutMs = 500): Promise<boolean> {
  const results = await Promise.all([answers("127.0.0.1", port, timeoutMs), answers("::1", port, timeoutMs)]);
  return results.some(Boolean);
}

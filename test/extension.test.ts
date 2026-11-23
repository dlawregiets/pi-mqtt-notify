import { createServer, type Server } from "node:net";
import { Aedes } from "aedes";
import { connect } from "mqtt";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import extension from "../src/index.ts";

/**
 * End-to-end: fake Pi event dispatch -> real MQTT client -> in-process broker.
 */

type Handler = (event: unknown, ctx: unknown) => unknown;

const sessionManager = {
  getSessionId: () => "ses_1",
  getSessionName: () => "Fix the build",
};

const ctx = {
  cwd: "/home/ds/code/pi-mqtt-notify",
  model: { provider: "anthropic", id: "claude" },
  sessionManager,
};

let server: Server;
let closeBroker: () => void;
let received: Array<{ topic: string; payload: Record<string, unknown> }> = [];
let stopClient: () => void;

beforeAll(async () => {
  const broker = await Aedes.createBroker();
  server = createServer((socket) => broker.handle(socket));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  closeBroker = () => broker.close();

  const port = (server.address() as { port: number }).port;
  const url = `mqtt://127.0.0.1:${port}`;

  const subscriber = connect(url, { clientId: "test-subscriber" });
  await new Promise((resolve) => subscriber.once("connect", resolve));
  await new Promise((resolve) => subscriber.subscribe("#", resolve));
  subscriber.on("message", (topic, payload) => {
    received.push({ topic, payload: JSON.parse(payload.toString()) });
  });
  stopClient = () => subscriber.end(true);

  process.env.PI_MQTT_URL = url;
  process.env.PI_MQTT_TOPIC = "pi/{kind}";
});

afterAll(async () => {
  stopClient?.();
  await closeBroker?.();  await new Promise((resolve) => server.close(resolve));
});

async function untilMessages(count: number): Promise<void> {
  const deadline = Date.now() + 5_000;
  while (received.length < count && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

describe("extension", () => {
  it("publishes finished runs and pending questions", async () => {
    const handlers = new Map<string, Handler>();
    extension({ on: (name: string, fn: Handler) => handlers.set(name, fn) } as never);

    await handlers.get("session_start")?.({}, ctx);
    await handlers.get("agent_start")?.({}, ctx);
    await handlers.get("message_end")?.(
      {
        message: {
          role: "assistant",
          content: [{ type: "text", text: "All tests pass." }],
          stopReason: "stop",
        },
      },
      ctx,
    );
    await handlers.get("agent_settled")?.({ aborted: false }, ctx);
    await handlers.get("ui_prompt_start")?.({ kind: "confirm", title: "Run rm -rf?" }, ctx);

    await untilMessages(2);

    expect(received.map((message) => message.topic)).toEqual(["pi/finished", "pi/permission"]);
    expect(received[0]?.payload).toMatchObject({
      source: "pi",
      kind: "finished",
      project: "pi-mqtt-notify",
      sessionTitle: "Fix the build",
      model: "anthropic/claude",
      summary: "All tests pass.",
    });
    expect(received[1]?.payload).toMatchObject({
      kind: "permission",
      body: "Fix the build — approve Run rm -rf?",
    });

    await handlers.get("session_shutdown")?.({}, ctx);
  });
});

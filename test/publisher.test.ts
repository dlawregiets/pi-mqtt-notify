import { describe, expect, it, vi } from "vitest";
import type { Logger } from "../src/logger.ts";

/**
 * Queue behaviour with a fake MQTT client: no socket, no broker, full control
 * over when the connection comes up.
 */
const fake = vi.hoisted(() => {
  const handlers = new Map<string, (...args: unknown[]) => void>();
  const sent: { topic: string; payload: string }[] = [];
  const client = {
    on(event: string, handler: (...args: unknown[]) => void) {
      handlers.set(event, handler);
      return client;
    },
    publish(topic: string, payload: string, _options: unknown, done?: (error?: Error) => void) {
      sent.push({ topic, payload });
      done?.();
    },
    endAsync: () => Promise.resolve(),
    end: () => {},
  };
  return { handlers, sent, client };
});

vi.mock("mqtt", () => ({ connect: () => fake.client }));

const { DEFAULT_CONFIG } = await import("../src/config.ts");
const { createPublisher } = await import("../src/publisher.ts");

const log: Logger = {
  info: () => {},
  warn: () => {},
  error: () => {},
  debug: () => {},
  useUi: () => {},
};

const config = { ...DEFAULT_CONFIG, url: "mqtt://broker:1883" };

describe("createPublisher", () => {
  it("buffers while offline and flushes in order on connect", () => {
    fake.sent.length = 0;
    const publisher = createPublisher(config, log);

    publisher.publish("pi/finished", { n: 1 });
    publisher.publish("pi/question", { n: 2 });
    expect(fake.sent).toEqual([]);

    fake.handlers.get("connect")?.();
    expect(fake.sent.map((message) => message.payload)).toEqual([
      JSON.stringify({ n: 1 }),
      JSON.stringify({ n: 2 }),
    ]);
  });

  it("drops the oldest message when the queue is full", () => {
    fake.sent.length = 0;
    const publisher = createPublisher({ ...config, maxQueuedMessages: 2 }, log);

    publisher.publish("pi/finished", { n: 1 });
    publisher.publish("pi/finished", { n: 2 });
    publisher.publish("pi/finished", { n: 3 });
    fake.handlers.get("connect")?.();

    expect(fake.sent.map((message) => message.payload)).toEqual([
      JSON.stringify({ n: 2 }),
      JSON.stringify({ n: 3 }),
    ]);
  });

  it("publishes nothing after close", async () => {
    fake.sent.length = 0;
    const publisher = createPublisher(config, log);
    await publisher.close();

    publisher.publish("pi/finished", { n: 1 });
    fake.handlers.get("connect")?.();

    expect(fake.sent).toEqual([]);
  });
});

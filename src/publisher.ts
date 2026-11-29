import { randomUUID } from "node:crypto";
import { connect as defaultConnect, type IClientOptions, type MqttClient } from "mqtt";
import type { Config } from "./config.ts";
import { redactUrl } from "./config.ts";
import { errorMessage, type Logger } from "./logger.ts";
import { sleep } from "./util.ts";

export interface Publisher {
  /** Serialize and publish, or buffer while the broker is unreachable. Never throws. */
  publish(topic: string, payload: unknown): void;
  close(): Promise<void>;
}

interface QueuedMessage {
  readonly topic: string;
  readonly payload: string;
}

export function createPublisher(config: Config, log: Logger): Publisher {
  const queue: QueuedMessage[] = [];
  let client: MqttClient | undefined;
  let connected = false;
  let closed = false;
  let disabled: string | undefined;
  let dropped = 0;
  let lastBrokerError: string | undefined;
  let lastPublishError: string | undefined;

  try {
    client = defaultConnect(config.url, connectionOptions(config));
    attach(client);
  } catch (error) {
    disabled = `failed to create MQTT client: ${errorMessage(error)}`;
    log.warn(`${disabled}; MQTT publishing disabled`);
  }

  function attach(instance: MqttClient): void {
    instance.on("connect", () => {
      connected = true;
      lastBrokerError = undefined;
      log.info(`connected to ${redactUrl(config.url)}`);
      flush();
    });
    instance.on("close", () => {
      if (connected) log.debug("connection closed");
      connected = false;
    });
    instance.on("offline", () => {
      connected = false;
      log.debug("broker offline; buffering notifications");
    });
    instance.on("end", () => {
      connected = false;
    });
    instance.on("error", (error) => {
      const message = errorMessage(error);
      if (message === lastBrokerError) return;
      lastBrokerError = message;
      log.warn(`broker error: ${message}`);
    });
  }

  function publish(topic: string, payload: unknown): void {
    if (closed || disabled) return;

    let serialized: string;
    try {
      serialized = JSON.stringify(payload);
    } catch (error) {
      log.warn(`could not serialize notification: ${errorMessage(error)}`);
      return;
    }

    const message: QueuedMessage = { topic, payload: serialized };
    if (connected && client && send(client, message)) return;
    enqueue(message);
  }

  function enqueue(message: QueuedMessage): void {
    if (config.maxQueuedMessages <= 0) {
      if (dropped === 0) log.warn("notification queue is disabled; dropping messages while offline");
      dropped += 1;
      return;
    }

    queue.push(message);
    while (queue.length > config.maxQueuedMessages) {
      queue.shift();
      dropped += 1;
      if (dropped === 1 || dropped % 10 === 0) {
        log.warn(
          `notification queue full (${config.maxQueuedMessages}); dropped ${dropped} oldest message(s)`,
        );
      }
    }
  }

  function flush(): void {
    if (!client || !connected) return;
    while (queue.length > 0) {
      const message = queue[0];
      if (!message) return;
      if (!send(client, message)) return;
      queue.shift();
    }
  }

  function send(instance: MqttClient, message: QueuedMessage): boolean {
    try {
      instance.publish(
        message.topic,
        message.payload,
        { qos: config.qos, retain: config.retain },
        (error) => {
          if (error) logPublishError(error);
        },
      );
      return true;
    } catch (error) {
      logPublishError(error);
      return false;
    }
  }

  function logPublishError(error: unknown): void {
    const message = errorMessage(error);
    if (message === lastPublishError) return;
    lastPublishError = message;
    log.warn(`publish failed: ${message}`);
  }

  async function close(): Promise<void> {
    if (closed) return;
    closed = true;
    queue.length = 0;

    const current = client;
    client = undefined;
    if (!current) return;

    try {
      await Promise.race([current.endAsync(), sleep(1_500)]);
    } catch {
      // Ignore shutdown errors; the runtime is being torn down.
    }
    try {
      current.end(true);
    } catch {
      // Already closed.
    }
  }

  return { publish, close };
}

/**
 * Try one connection and report the outcome for the settings screen.
 * Never rejects and never leaves a client behind.
 */
export function testConnection(config: Config, timeoutMs = 5_000): Promise<string> {
  return new Promise((resolve) => {
    let settled = false;
    let client: MqttClient | undefined;

    const finish = (message: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        client?.end(true);
      } catch {
        // Already closed.
      }
      resolve(message);
    };

    const timer = setTimeout(() => finish(`timed out after ${timeoutMs}ms`), timeoutMs);

    try {
      client = defaultConnect(config.url, { ...connectionOptions(config), reconnectPeriod: 0 });
    } catch (error) {
      finish(`error: ${errorMessage(error)}`);
      return;
    }

    client.once("connect", () => finish(`connected to ${redactUrl(config.url)}`));
    client.once("error", (error) => finish(`error: ${errorMessage(error)}`));
  });
}

function connectionOptions(config: Config): IClientOptions {
  return {
    clientId: config.clientId ?? `pi-${randomUUID().slice(0, 8)}`,
    username: config.username,
    password: config.password,
    clean: true,
    protocolVersion: config.protocolVersion,
    reconnectPeriod: config.reconnectPeriodMs,
    connectTimeout: config.connectTimeoutMs,
    keepalive: config.keepaliveSeconds,
    queueQoSZero: false,
    resubscribe: false,
  };
}

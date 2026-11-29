import { mkdtempSync, readFileSync, statSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  configPath,
  DEFAULT_CONFIG,
  loadConfig,
  readConfigFile,
  redactUrl,
  saveConfig,
} from "../src/config.ts";

function agentDir(): string {
  return mkdtempSync(join(tmpdir(), "pi-mqtt-notify-"));
}

/** Write a config file shaped like a user would, into a fresh agent dir. */
function withConfig(json: Record<string, unknown>): string {
  const dir = agentDir();
  mkdirSync(dirname(configPath(dir)), { recursive: true });
  writeFileSync(configPath(dir), JSON.stringify(json));
  return dir;
}

describe("loadConfig", () => {
  it("creates a defaults file and stays disabled when the file is missing", () => {
    const dir = agentDir();
    const { config, error } = loadConfig(dir);

    expect(config).toBeUndefined();
    expect(error).toContain("/mqtt-notify");
    expect(JSON.parse(readFileSync(configPath(dir), "utf8"))).toEqual(DEFAULT_CONFIG);
  });

  it("reads the broker, credentials, and topic", () => {
    const dir = withConfig({
      url: "mqtt://10.0.0.2:1883",
      username: "pi",
      password: "secret",
      clientId: "pi-test",
      topic: "home/pi/{kind}",
      qos: 2,
      retain: true,
    });

    const { config, error } = loadConfig(dir);
    expect(error).toBeUndefined();
    expect(config).toMatchObject({
      url: "mqtt://10.0.0.2:1883",
      username: "pi",
      password: "secret",
      clientId: "pi-test",
      topic: "home/pi/{kind}",
      qos: 2,
      retain: true,
    });
  });

  it("applies defaults to omitted keys", () => {
    const { config } = loadConfig(withConfig({ url: "mqtts://broker.local" }));
    expect(config).toMatchObject({
      topic: "pi/{kind}",
      qos: 1,
      retain: false,
      maxBodyChars: 300,
      maxQueuedMessages: 100,
      protocolVersion: 4,
      debug: false,
    });
    expect(config?.username).toBeUndefined();
  });

  it("clamps integers and warns on junk values", () => {
    const { config, warnings } = loadConfig(
      withConfig({ url: "mqtt://broker", qos: 9, maxBodyChars: "nope", retain: "yes" }),
    );
    expect(config?.qos).toBe(2);
    expect(config?.maxBodyChars).toBe(300);
    expect(config?.retain).toBe(false);
    expect(warnings).toHaveLength(3);
  });

  it("rejects bad brokers, wildcard topics, and invalid json", () => {
    expect(loadConfig(withConfig({})).error).toContain("no broker");
    expect(loadConfig(withConfig({ url: "http://broker" })).error).toContain("unsupported");
    expect(loadConfig(withConfig({ url: "mqtt://broker", topic: "pi/#" })).error).toContain(
      "wildcards",
    );

    const dir = agentDir();
    mkdirSync(dirname(configPath(dir)), { recursive: true });
    writeFileSync(configPath(dir), "{ nope");
    expect(loadConfig(dir).error).toContain("not valid JSON");
  });
});

describe("readConfigFile / saveConfig", () => {
  it("round-trips the file with 0600 permissions", () => {
    const dir = agentDir();
    saveConfig({ ...DEFAULT_CONFIG, url: "mqtt://broker", password: "hunter2" }, dir);

    expect(statSync(configPath(dir)).mode & 0o777).toBe(0o600);
    expect(readConfigFile(dir)).toMatchObject({ url: "mqtt://broker", password: "hunter2" });
  });

  it("falls back to defaults for wrong types", () => {
    const file = readConfigFile(withConfig({ url: 5, qos: "1", retain: "true" }));
    expect(file).toMatchObject({ url: "", qos: 1, retain: false });
  });
});

describe("redactUrl", () => {
  it("redacts credentials", () => {
    expect(redactUrl("mqtt://user:pass@broker:1883")).toBe("mqtt://***:***@broker:1883");
    expect(redactUrl("nonsense")).toBe("<invalid url>");
  });
});

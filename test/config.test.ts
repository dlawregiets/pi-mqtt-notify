import { describe, expect, it } from "vitest";
import { redactUrl, resolveConfig } from "../src/config.ts";

describe("resolveConfig", () => {
  it("builds a url from host and port", () => {
    const { config, error } = resolveConfig({ PI_MQTT_HOST: "broker.local", PI_MQTT_PORT: "8883" });
    expect(error).toBeUndefined();
    expect(config?.url).toBe("mqtts://broker.local:8883");
    expect(config?.topic).toBe("pi/{kind}");
    expect(config?.qos).toBe(1);
  });

  it("prefers PI_MQTT_URL and reads credentials", () => {
    const { config } = resolveConfig({
      PI_MQTT_URL: "mqtt://10.0.0.2:1883",
      PI_MQTT_HOST: "ignored",
      PI_MQTT_USERNAME: "pi",
      PI_MQTT_PASSWORD: "secret",
      PI_MQTT_TOPIC: "home/pi/{kind}",
    });
    expect(config?.url).toBe("mqtt://10.0.0.2:1883");
    expect(config?.username).toBe("pi");
    expect(config?.password).toBe("secret");
    expect(config?.topic).toBe("home/pi/{kind}");
  });

  it("errors without a broker", () => {
    const { config, error } = resolveConfig({});
    expect(config).toBeUndefined();
    expect(error).toContain("PI_MQTT_URL");
  });

  it("rejects unsupported schemes and wildcard topics", () => {
    expect(resolveConfig({ PI_MQTT_URL: "http://broker" }).error).toContain("unsupported");
    expect(
      resolveConfig({ PI_MQTT_URL: "mqtt://broker", PI_MQTT_TOPIC: "pi/#" }).error,
    ).toContain("wildcards");
  });

  it("clamps integers and warns on junk", () => {
    const { config, warnings } = resolveConfig({
      PI_MQTT_URL: "mqtt://broker",
      PI_MQTT_QOS: "9",
      PI_MQTT_MAX_BODY_CHARS: "nope",
    });
    expect(config?.qos).toBe(2);
    expect(config?.maxBodyChars).toBe(300);
    expect(warnings).toHaveLength(2);
  });

  it("redacts credentials", () => {
    expect(redactUrl("mqtt://user:pass@broker:1883")).toBe("mqtt://***:***@broker:1883");
  });
});

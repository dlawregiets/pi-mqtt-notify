import { describe, expect, it } from "vitest";
import { DEFAULT_CONFIG, type ConfigFile } from "../src/config.ts";
import { applyField, fieldValue } from "../src/fields.ts";

const base = { ...DEFAULT_CONFIG };

describe("applyField", () => {
  it("trims text fields and clears them when empty", () => {
    const withUser = applyField(base, "username", "  pi  ");
    expect(withUser.username).toBe("pi");
    expect(applyField(withUser, "username", "   ").username).toBe("");
  });

  it("keeps passwords verbatim", () => {
    expect(applyField(base, "password", "  spaced  ").password).toBe("  spaced  ");
  });

  it("parses qos and rejects out-of-range values", () => {
    expect(applyField(base, "qos", "2").qos).toBe(2);
    expect(applyField(base, "qos", "9").qos).toBe(1);
    expect(applyField(base, "qos", "fast").qos).toBe(1);
  });

  it("parses retain and protocol version", () => {
    expect(applyField(base, "retain", "true").retain).toBe(true);
    expect(applyField(base, "protocolVersion", "5").protocolVersion).toBe(5);
    expect(applyField(base, "protocolVersion", "3").protocolVersion).toBe(4);
  });
});

describe("fieldValue", () => {
  it("masks the password and marks empty fields", () => {
    expect(fieldValue(base, "password")).toBe("—");
    expect(fieldValue(applyField(base, "password", "x"), "password")).toBe("••••");
    expect(fieldValue(base, "url")).toBe("—");
    expect(fieldValue(base, "clientId")).toBe("auto");
    expect(fieldValue(base, "retain")).toBe("false");
  });

  it("shows the clamped values the publisher will use", () => {
    const junk = { ...base, qos: 9, protocolVersion: 3 } as unknown as ConfigFile;
    expect(fieldValue(junk, "qos")).toBe("2");
    expect(fieldValue(junk, "protocolVersion")).toBe("4");
  });
});

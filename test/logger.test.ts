import { afterEach, describe, expect, it, vi } from "vitest";
import { createLogger } from "../src/logger.ts";

afterEach(() => vi.restoreAllMocks());

describe("createLogger", () => {
  it("writes to the console without a UI sink", () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    createLogger(false).info("connected");
    expect(info).toHaveBeenCalledWith("[mqtt-notify] connected");
  });

  it("routes to the UI sink once attached and maps warn to warning", () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const ui = vi.fn();
    const log = createLogger(false);
    log.useUi(ui);

    log.info("connected");
    log.warn("broker error");

    expect(info).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
    expect(ui.mock.calls).toEqual([
      ["[mqtt-notify] connected", "info"],
      ["[mqtt-notify] broker error", "warning"],
    ]);
  });
});

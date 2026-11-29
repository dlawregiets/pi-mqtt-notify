import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { getSettingsListTheme } from "@earendil-works/pi-coding-agent";
import { Container, Input, SettingsList, type SettingItem } from "@earendil-works/pi-tui";
import { loadConfig, readConfigFile, saveConfig } from "./config.ts";
import { applyField, FIELD_LABELS, fieldValue, type FieldId } from "./fields.ts";
import { testConnection } from "./publisher.ts";

const HINT = "esc save & close · ↑↓ move · enter edit";
const HINTS: Partial<Record<FieldId, string>> = {
  url: "mqtt://, mqtts://, ws://, wss://, tcp://, or ssl://",
  topic: "Template: {kind} {event} {project} {directory} {sessionID}",
  qos: "1 = at least once",
  retain: "Keep the last message on the broker",
  protocolVersion: "4 = MQTT 3.1.1, 5 = MQTT 5",
};
const CYCLES: Partial<Record<FieldId, string[]>> = {
  qos: ["0", "1", "2"],
  retain: ["false", "true"],
  protocolVersion: ["4", "5"],
};

/**
 * `/mqtt-notify` — edit the connection settings held in
 * `<agent-dir>/pi-mqtt-notify/config.json`. Every change is written at once;
 * `onClose` re-reads the file so the publisher picks it up.
 */
export function registerConfigCommand(
  pi: ExtensionAPI,
  onClose: () => Promise<{ ok: boolean; message: string }>,
): void {
  pi.registerCommand("mqtt-notify", {
    description: "Configure MQTT notifications",
    handler: async (_args, ctx) => {
      if (ctx.mode !== "tui") {
        ctx.ui.notify("/mqtt-notify requires interactive mode", "error");
        return;
      }

      const file = readConfigFile();

      await ctx.ui.custom((tui, theme, _kb, done) => {
        let closed = false;
        const close = () => {
          if (closed) return;
          closed = true;
          void onClose().then(({ ok, message }) => {
            ctx.ui.notify(message, ok ? "info" : "warning");
            done(undefined);
          });
        };

        const items: SettingItem[] = [
          ...FIELD_LABELS.map(([id, label]): SettingItem => {
            const hint = HINTS[id];
            const values = CYCLES[id];
            const item: SettingItem = { id, label, currentValue: fieldValue(file, id) };
            if (hint) item.description = hint;

            if (values) {
              item.values = values;
            } else {
              // The password is masked in the list, so prefill it from the file.
              item.submenu = (current, submenuDone) => {
                const input = new Input({ prompt: `${label}: `, placeholder: "empty" });
                input.setValue(id === "password" ? file.password : current === "—" ? "" : current);
                input.focused = true;
                input.onSubmit = (next: string) => submenuDone(next);
                input.onEscape = () => submenuDone();
                return input;
              };
            }
            return item;
          }),
          { id: "test", label: "Test connection", currentValue: "—", values: ["run"] },
        ];

        const container = new Container();
        container.addChild({
          render: () => [theme.fg("accent", theme.bold(" MQTT notifications")), ""],
          invalidate: () => {},
        });

        const list = new SettingsList(
          items,
          Math.min(items.length + 2, 15),
          getSettingsListTheme(),
          (id, value) => {
            if (id === "test") {
              list.updateValue("test", "testing…");
              tui.requestRender();
              void runTest().then((result) => {
                list.updateValue("test", result);
                tui.requestRender();
              });
            } else {
              const field = id as FieldId;
              Object.assign(file, applyField(file, field, value));
              saveConfig(file);
              list.updateValue(id, fieldValue(file, field));
              tui.requestRender();
            }
          },
          close,
        );

        container.addChild(list);
        container.addChild({
          render: () => [theme.fg("dim", ` ${HINT}`)],
          invalidate: () => {},
        });

        return {
          // Let PageUp/PageDown page the list instead of scrolling the transcript.
          capturesViewportInput: list.capturesViewportInput,
          render: (width: number) => container.render(width),
          invalidate: () => container.invalidate(),
          handleInput: (data: string) => {
            list.handleInput(data);
            tui.requestRender();
          },
        };
      });
    },
  });
}

async function runTest(): Promise<string> {
  const { config, error } = loadConfig();
  if (!config) return error ?? "not configured";
  return testConnection(config);
}

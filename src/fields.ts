import type { ConfigFile, Qos } from "./config.ts";

/** Fields the settings screen edits. Tuning knobs stay in the JSON file. */
export type FieldId =
  | "url"
  | "username"
  | "password"
  | "clientId"
  | "topic"
  | "qos"
  | "retain"
  | "protocolVersion";

export const FIELD_LABELS: [FieldId, string][] = [
  ["url", "Broker URL"],
  ["username", "Username"],
  ["password", "Password"],
  ["clientId", "Client ID"],
  ["topic", "Topic template"],
  ["qos", "QoS"],
  ["retain", "Retain"],
  ["protocolVersion", "Protocol version"],
];

/** Apply an edited string back onto the file, keeping the old value when it is unusable. */
export function applyField(file: ConfigFile, id: FieldId, value: string): ConfigFile {
  const text = value.trim();
  switch (id) {
    case "url":
      return { ...file, url: text };
    case "username":
      return { ...file, username: text };
    case "password":
      return { ...file, password: value };
    case "clientId":
      return { ...file, clientId: text };
    case "topic":
      return { ...file, topic: text };
    case "qos": {
      const qos = Number(text);
      return Number.isInteger(qos) && qos >= 0 && qos <= 2 ? { ...file, qos: qos as Qos } : file;
    }
    case "retain":
      return { ...file, retain: text === "true" };
    case "protocolVersion": {
      const version = Number(text);
      return version === 4 || version === 5 ? { ...file, protocolVersion: version } : file;
    }
  }
}

export function fieldValue(file: ConfigFile, id: FieldId): string {
  switch (id) {
    case "password":
      return file.password ? "••••" : "—";
    case "clientId":
      return file.clientId || "auto";
    case "qos":
      // Show what publishing will use; loadConfig clamps the same range.
      return String(Math.min(2, Math.max(0, file.qos)));
    case "retain":
      return String(file.retain);
    case "protocolVersion":
      return String(file.protocolVersion === 5 ? 5 : 4);
    case "url":
    case "username":
    case "topic":
      return file[id] || "—";
  }
}

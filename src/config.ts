import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { getAgentDir } from "@earendil-works/pi-coding-agent";
import { errorMessage } from "./logger.ts";

export type Qos = 0 | 1 | 2;

/** Runtime configuration; empty text fields mean "unset". */
export interface Config {
  url: string;
  username?: string;
  password?: string;
  clientId?: string;
  topic: string;
  qos: Qos;
  retain: boolean;
  includeSummary: boolean;
  maxBodyChars: number;
  maxSummaryChars: number;
  maxQueuedMessages: number;
  reconnectPeriodMs: number;
  connectTimeoutMs: number;
  keepaliveSeconds: number;
  protocolVersion: 4 | 5;
  debug: boolean;
}

/** On-disk shape; every field is present so the file is editable by hand. */
export type ConfigFile = {
  url: string;
  username: string;
  password: string;
  clientId: string;
} & Omit<Config, "url" | "username" | "password" | "clientId">;

export interface ConfigResult {
  config?: Config;
  warnings: string[];
  error?: string;
}

export const DEFAULT_CONFIG: ConfigFile = {
  url: "",
  username: "",
  password: "",
  clientId: "",
  topic: "pi/{kind}",
  qos: 1,
  retain: false,
  includeSummary: true,
  maxBodyChars: 300,
  maxSummaryChars: 500,
  maxQueuedMessages: 100,
  reconnectPeriodMs: 5_000,
  connectTimeoutMs: 10_000,
  keepaliveSeconds: 60,
  protocolVersion: 4,
  debug: false,
};

const ALLOWED_PROTOCOLS = new Set(["mqtt:", "mqtts:", "ws:", "wss:", "tcp:", "ssl:"]);

export function configPath(agentDir: string = getAgentDir()): string {
  return join(agentDir, "pi-mqtt-notify", "config.json");
}

/** Read the file as-is (defaults filled in), without validating the broker. */
export function readConfigFile(agentDir?: string): ConfigFile {
  const file = readJson(configPath(agentDir)) ?? {};
  const typed = <K extends keyof ConfigFile>(key: K): ConfigFile[K] =>
    typeof file[key] === typeof DEFAULT_CONFIG[key] ? (file[key] as ConfigFile[K]) : DEFAULT_CONFIG[key];

  return {
    url: typed("url") as string,
    username: typed("username") as string,
    password: typed("password") as string,
    clientId: typed("clientId") as string,
    topic: typed("topic") as string,
    qos: typed("qos") as Qos,
    retain: typed("retain") as boolean,
    includeSummary: typed("includeSummary") as boolean,
    maxBodyChars: typed("maxBodyChars") as number,
    maxSummaryChars: typed("maxSummaryChars") as number,
    maxQueuedMessages: typed("maxQueuedMessages") as number,
    reconnectPeriodMs: typed("reconnectPeriodMs") as number,
    connectTimeoutMs: typed("connectTimeoutMs") as number,
    keepaliveSeconds: typed("keepaliveSeconds") as number,
    protocolVersion: typed("protocolVersion") as 4 | 5,
    debug: typed("debug") as boolean,
  };
}

export function saveConfig(file: ConfigFile, agentDir?: string): void {
  const path = configPath(agentDir);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(file, null, 2)}\n`, { mode: 0o600 });
  // mode only applies on create; tighten a file that already existed.
  chmodSync(path, 0o600);
}

/**
 * Load and validate the config file. Never throws: a missing, unreadable, or
 * invalid file disables publishing with an error that names the file.
 */
export function loadConfig(agentDir?: string): ConfigResult {
  const path = configPath(agentDir);
  const warnings: string[] = [];
  let raw: string;
  try {
    raw = readFileSync(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      try {
        saveConfig(DEFAULT_CONFIG, agentDir);
      } catch {
        // Best effort: a read-only agent dir should not break Pi.
      }
      return { warnings, error: `no config at ${path}; run /mqtt-notify to set your broker` };
    }
    return { warnings, error: `could not read ${path}: ${errorMessage(error)}` };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { warnings, error: `${path} is not valid JSON` };
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return { warnings, error: `${path} must contain a JSON object` };
  }

  const file = parsed as Record<string, unknown>;
  const url = str(file.url);
  if (!url) return { warnings, error: `no broker: set "url" in ${path} (or run /mqtt-notify)` };

  try {
    const parsedUrl = new URL(url);
    if (!ALLOWED_PROTOCOLS.has(parsedUrl.protocol)) {
      return {
        warnings,
        error: `unsupported broker URL scheme "${parsedUrl.protocol}" (use mqtt, mqtts, ws, wss, tcp, or ssl)`,
      };
    }
  } catch {
    return { warnings, error: `invalid broker URL: ${redactUrl(url)}` };
  }

  const topic = str(file.topic) ?? DEFAULT_CONFIG.topic;
  if (topic.includes("+") || topic.includes("#")) {
    return { warnings, error: 'topic must not contain MQTT wildcards (+ or #)' };
  }

  const config: Config = {
    url,
    username: str(file.username),
    password: str(file.password),
    clientId: str(file.clientId),
    topic,
    qos: integer(file, "qos", 0, 2, warnings) as Qos,
    retain: boolean(file, "retain", warnings),
    includeSummary: boolean(file, "includeSummary", warnings),
    maxBodyChars: integer(file, "maxBodyChars", 1, 4000, warnings),
    maxSummaryChars: integer(file, "maxSummaryChars", 0, 4000, warnings),
    maxQueuedMessages: integer(file, "maxQueuedMessages", 0, 10_000, warnings),
    reconnectPeriodMs: integer(file, "reconnectPeriodMs", 0, 3_600_000, warnings),
    connectTimeoutMs: integer(file, "connectTimeoutMs", 1, 600_000, warnings),
    keepaliveSeconds: integer(file, "keepaliveSeconds", 0, 86_400, warnings),
    protocolVersion: integer(file, "protocolVersion", 4, 5, warnings) as 4 | 5,
    debug: boolean(file, "debug", warnings),
  };

  return { config, warnings };
}

export function redactUrl(raw: string): string {
  try {
    const url = new URL(raw);
    if (url.username || url.password) {
      url.username = "***";
      url.password = "***";
    }
    return url.toString();
  } catch {
    return "<invalid url>";
  }
}

function readJson(path: string): Record<string, unknown> | undefined {
  try {
    const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
    return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
}

function str(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed : undefined;
}

function boolean(file: Record<string, unknown>, key: string, warnings: string[]): boolean {
  const value = file[key];
  const fallback = DEFAULT_CONFIG[key as keyof ConfigFile] as boolean;
  if (value === undefined) return fallback;
  if (typeof value === "boolean") return value;

  warnings.push(`${key} must be a boolean; using ${fallback}`);
  return fallback;
}

function integer(
  file: Record<string, unknown>,
  key: string,
  min: number,
  max: number,
  warnings: string[],
): number {
  const fallback = DEFAULT_CONFIG[key as keyof ConfigFile] as number;
  const value = file[key];
  if (value === undefined) return fallback;
  if (typeof value !== "number" || !Number.isInteger(value)) {
    warnings.push(`${key} must be an integer; using ${fallback}`);
    return fallback;
  }

  const clamped = Math.min(max, Math.max(min, value));
  if (clamped !== value) warnings.push(`${key} must be between ${min} and ${max}; using ${clamped}`);
  return clamped;
}

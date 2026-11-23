export type Qos = 0 | 1 | 2;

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

export interface ConfigResult {
  config?: Config;
  warnings: string[];
  error?: string;
}

type Env = Readonly<Record<string, string | undefined>>;

const ALLOWED_PROTOCOLS = new Set(["mqtt:", "mqtts:", "ws:", "wss:", "tcp:", "ssl:"]);

/**
 * Read configuration from the environment. Pi extensions get no options
 * object, so environment variables are the configuration surface.
 */
export function resolveConfig(env: Env = process.env): ConfigResult {
  const warnings: string[] = [];

  const url = brokerUrl(env);
  if (typeof url !== "string") return { warnings, error: url.error };

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return { warnings, error: `invalid broker URL: ${redactUrl(url)}` };
  }
  if (!ALLOWED_PROTOCOLS.has(parsed.protocol)) {
    return {
      warnings,
      error: `unsupported broker URL scheme "${parsed.protocol}" (use mqtt, mqtts, ws, wss, tcp, or ssl)`,
    };
  }

  const topic = str(env.PI_MQTT_TOPIC) ?? "pi/{kind}";
  if (topic.includes("+") || topic.includes("#")) {
    return { warnings, error: 'PI_MQTT_TOPIC must not contain MQTT wildcards (+ or #)' };
  }

  const config: Config = {
    url,
    username: str(env.PI_MQTT_USERNAME),
    password: str(env.PI_MQTT_PASSWORD),
    clientId: str(env.PI_MQTT_CLIENT_ID),
    topic,
    qos: integer(env, "PI_MQTT_QOS", 1, 0, 2, warnings) as Qos,
    retain: boolean(env, "PI_MQTT_RETAIN", false, warnings),
    includeSummary: boolean(env, "PI_MQTT_INCLUDE_SUMMARY", true, warnings),
    maxBodyChars: integer(env, "PI_MQTT_MAX_BODY_CHARS", 300, 1, 4000, warnings),
    maxSummaryChars: integer(env, "PI_MQTT_MAX_SUMMARY_CHARS", 500, 0, 4000, warnings),
    maxQueuedMessages: integer(env, "PI_MQTT_MAX_QUEUED_MESSAGES", 100, 0, 10_000, warnings),
    reconnectPeriodMs: integer(env, "PI_MQTT_RECONNECT_PERIOD_MS", 5_000, 0, 3_600_000, warnings),
    connectTimeoutMs: integer(env, "PI_MQTT_CONNECT_TIMEOUT_MS", 10_000, 1, 600_000, warnings),
    keepaliveSeconds: integer(env, "PI_MQTT_KEEPALIVE_SECONDS", 60, 0, 86_400, warnings),
    protocolVersion: integer(env, "PI_MQTT_PROTOCOL_VERSION", 4, 4, 5, warnings) as 4 | 5,
    debug: boolean(env, "PI_MQTT_DEBUG", false, warnings),
  };

  return { config, warnings };
}

/** `PI_MQTT_URL` wins; otherwise build one from `PI_MQTT_HOST` and `PI_MQTT_PORT`. */
function brokerUrl(env: Env): string | { error: string } {
  const explicit = str(env.PI_MQTT_URL);
  if (explicit) return explicit;

  const host = str(env.PI_MQTT_HOST);
  if (!host) {
    return { error: "missing broker: set PI_MQTT_URL (or PI_MQTT_HOST) to publish notifications" };
  }
  if (host.includes("://")) return host;

  const port = str(env.PI_MQTT_PORT);
  const scheme = port === "8883" ? "mqtts" : "mqtt";
  return `${scheme}://${host}${port ? `:${port}` : ""}`;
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

function str(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

function boolean(env: Env, key: string, fallback: boolean, warnings: string[]): boolean {
  const raw = str(env[key]);
  if (raw === undefined) return fallback;

  const normalized = raw.toLowerCase();
  if (["1", "true", "yes", "on"].includes(normalized)) return true;
  if (["0", "false", "no", "off"].includes(normalized)) return false;

  warnings.push(`${key} must be a boolean; using ${fallback}`);
  return fallback;
}

function integer(
  env: Env,
  key: string,
  fallback: number,
  min: number,
  max: number,
  warnings: string[],
): number {
  const raw = str(env[key]);
  if (raw === undefined) return fallback;

  const parsed = Number(raw);
  if (!Number.isInteger(parsed)) {
    warnings.push(`${key} must be an integer; using ${fallback}`);
    return fallback;
  }

  const clamped = Math.min(max, Math.max(min, parsed));
  if (clamped !== parsed) warnings.push(`${key} must be between ${min} and ${max}; using ${clamped}`);
  return clamped;
}

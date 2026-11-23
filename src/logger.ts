export type NotifyType = "info" | "warning" | "error";

export interface Logger {
  info(message: string): void;
  warn(message: string): void;
  error(message: string): void;
  debug(message: string): void;
  /** Send messages to Pi's UI; raw stdout writes corrupt the prompt editor. */
  useUi(notify: ((message: string, type: NotifyType) => void) | undefined): void;
}

const PREFIX = "[mqtt-notify]";

export function createLogger(debug: boolean): Logger {
  let ui: ((message: string, type: NotifyType) => void) | undefined;

  const levels = {
    info: { type: "info", write: console.info },
    warn: { type: "warning", write: console.warn },
    error: { type: "error", write: console.error },
  } as const;

  function emit(level: keyof typeof levels, message: string): void {
    const { type, write } = levels[level];
    const line = `${PREFIX} ${message}`;
    if (ui) ui(line, type);
    else write.call(console, line);
  }

  return {
    info: (message) => emit("info", message),
    warn: (message) => emit("warn", message),
    error: (message) => emit("error", message),
    debug: (message) => {
      if (debug) emit("info", `debug: ${message}`);
    },
    useUi: (notify) => {
      ui = notify;
    },
  };
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

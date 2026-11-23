export interface Logger {
  info(message: string): void;
  warn(message: string): void;
  error(message: string): void;
  debug(message: string): void;
}

const PREFIX = "[mqtt-notify]";

export function createLogger(debug: boolean): Logger {
  return {
    info: (message) => console.info(`${PREFIX} ${message}`),
    warn: (message) => console.warn(`${PREFIX} ${message}`),
    error: (message) => console.error(`${PREFIX} ${message}`),
    debug: (message) => {
      if (debug) console.info(`${PREFIX} debug: ${message}`);
    },
  };
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

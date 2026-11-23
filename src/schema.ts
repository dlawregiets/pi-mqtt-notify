/**
 * Public notification payload contract.
 *
 * Published as JSON on the configured topic. `schemaVersion` increments on
 * breaking changes.
 */

export type NotificationKind = "finished" | "failed" | "interrupted" | "permission" | "question";

export type NotificationEvent = "agent.settled" | "ui.prompt";

export interface Notification {
  readonly source: "pi";
  readonly schemaVersion: 1;
  /** Unique message ID. Useful for de-duplicating at-least-once MQTT delivery. */
  readonly id: string;
  /** ISO-8601 timestamp of the notification. */
  readonly timestamp: string;
  readonly event: NotificationEvent;
  readonly kind: NotificationKind;
  /** Short headline, e.g. `pi-mqtt-notify: finished`. */
  readonly title: string;
  /** Human-readable summary suitable for a phone notification body. */
  readonly body: string;
  /** Project directory name. */
  readonly project: string;
  /** Absolute working directory of the session. */
  readonly directory: string;
  readonly sessionID: string;
  readonly sessionTitle?: string;
  /** `provider/modelID`, when known. */
  readonly model?: string;
  /** Wall-clock duration of the prompt run, for settled runs. */
  readonly durationMs?: number;
  /** Truncated final assistant text, when enabled and available. */
  readonly summary?: string;
  /** Kind-specific extra data, e.g. `{ promptKind, title }` for questions. */
  readonly detail?: NotificationDetail;
}

/** Extra data attached to a notification, beyond the common fields. */
export interface NotificationDetail {
  /** The Pi UI prompt kind, for `ui.prompt` notifications. */
  readonly promptKind?: string;
  readonly title?: string;
}

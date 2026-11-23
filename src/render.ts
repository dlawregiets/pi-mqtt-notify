import type {
  Notification,
  NotificationDetail,
  NotificationEvent,
  NotificationKind,
} from "./schema.ts";
import { collapseWhitespace } from "./util.ts";

export interface SessionSnapshot {
  readonly sessionID: string;
  readonly title?: string;
  readonly directory: string;
  readonly agent?: string;
  /** `provider/modelID` */
  readonly model?: string;
}

export interface BuildContext {
  readonly session: SessionSnapshot;
  readonly project: string;
  readonly durationMs?: number;
  readonly lastText?: string;
  readonly errorMessage?: string;
  readonly title?: string;
  readonly maxBodyChars: number;
  readonly maxSummaryChars: number;
}

export interface TopicVars {
  readonly kind: string;
  readonly event: string;
  readonly project: string;
  readonly directory: string;
  readonly sessionID: string;
}

export interface NotificationInput {
  readonly id: string;
  readonly event: NotificationEvent;
  readonly kind: NotificationKind;
  readonly timestamp?: number;
  readonly detail?: NotificationDetail;
}

type Mutable<T> = { -readonly [K in keyof T]: T[K] };

/** Title words per kind. The session ID never appears in a title. */
const KIND_LABELS: Record<NotificationKind, string> = {
  finished: "finished",
  failed: "failed",
  interrupted: "interrupted",
  permission: "needs permission",
  question: "needs an answer",
};

/** Turn one Pi event into the stable notification payload. */
export function buildNotification(
  input: NotificationInput,
  ctx: BuildContext,
): Notification {
  const summary =
    ctx.maxSummaryChars > 0 ? summarizeText(ctx.lastText, ctx.maxSummaryChars) : undefined;
  const label = ctx.session.title || ctx.session.sessionID;

  const notification: Mutable<Notification> = {
    source: "pi",
    schemaVersion: 1,
    id: input.id,
    timestamp: toIso(input.timestamp),
    event: input.event,
    kind: input.kind,
    project: ctx.project,
    directory: ctx.session.directory,
    sessionID: ctx.session.sessionID,
    title: headline(ctx.project, ctx.session.title, KIND_LABELS[input.kind], ctx.title),
    body: bodyFor(input.kind, ctx, label, summary),
  };

  if (ctx.session.title) notification.sessionTitle = ctx.session.title;
  if (ctx.session.model) notification.model = ctx.session.model;
  if (ctx.durationMs !== undefined) {
    notification.durationMs = Math.max(0, Math.round(ctx.durationMs));
  }
  if (summary) notification.summary = summary;
  if (input.detail) notification.detail = input.detail;

  return notification;
}

function bodyFor(
  kind: NotificationKind,
  ctx: BuildContext,
  label: string,
  summary: string | undefined,
): string {
  switch (kind) {
    case "finished":
      return truncate(summary ? `${label} — ${summary}` : label, ctx.maxBodyChars);
    case "failed":
      return truncate(`failed: ${ctx.errorMessage ?? "unknown error"}`, ctx.maxBodyChars);
    case "interrupted":
      return truncate("interrupted", ctx.maxBodyChars);
    case "permission":
      return truncate(`${label} — approve ${ctx.title ?? "a request"}`, ctx.maxBodyChars);
    case "question":
      return truncate(`${label} — ${ctx.title ?? "waiting for an answer"}`, ctx.maxBodyChars);
  }
}

export function renderTopic(template: string, vars: TopicVars): string {
  const values: Record<string, string> = {
    kind: sanitizeTopicValue(vars.kind),
    event: sanitizeTopicValue(vars.event),
    project: sanitizeTopicValue(vars.project),
    directory: sanitizeTopicValue(vars.directory),
    sessionID: sanitizeTopicValue(vars.sessionID),
  };

  const topic = template.replace(/\{([a-zA-Z][a-zA-Z0-9]*)\}/g, (match, key: string) => {
    return values[key] ?? match;
  });

  // A message must never be published to a wildcard topic.
  return (
    topic
      .replace(/[+#]/g, "_")
      .replace(/\/{2,}/g, "/")
      .replace(/^\/+/, "")
      .replace(/\/+$/, "") || "pi/events"
  );
}

export function sanitizeTopicValue(value: string): string {
  const cleaned = [...value]
    .map((char) => (/[/+#]/.test(char) || char < " " ? "_" : char))
    .join("");
  return cleaned.trim() || "unknown";
}

export function summarizeText(text: string | undefined, maxChars: number): string | undefined {
  if (!text || maxChars <= 0) return undefined;

  const cleaned = text
    .replace(/\r\n?/g, "\n")
    .replace(/```[\s\S]*?```/g, " [code] ")
    .replace(/`([^`\n]+)`/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/^\s*[-*+]\s+/gm, "")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1");

  const flat = collapseWhitespace(cleaned);
  return flat ? truncate(flat, maxChars) : undefined;
}

export function truncate(text: string, maxChars: number): string {
  if (maxChars <= 0) return "";

  const flat = collapseWhitespace(text);
  if (flat.length <= maxChars) return flat;

  return `${flat.slice(0, Math.max(0, maxChars - 1)).trimEnd()}…`;
}

function headline(project: string, ...parts: (string | undefined)[]): string {
  const all = [project, ...parts].filter((part): part is string => Boolean(part));
  return truncate(all.join(": "), 200);
}

function toIso(ms: number | undefined): string {
  const date = ms === undefined ? new Date() : new Date(ms);
  return Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString();
}

/** Flatten assistant text content for summary extraction. */
export function textOf(content: readonly { type: string; text?: string }[] | string): string {
  if (typeof content === "string") return content;
  return content
    .filter((part) => part.type === "text" && typeof part.text === "string")
    .map((part) => part.text ?? "")
    .join("\n");
}

export function questionDetail(kind: string, title: string | undefined): NotificationDetail {
  const detail: { -readonly [K in keyof NotificationDetail]: NotificationDetail[K] } = {
    promptKind: kind,
  };
  if (title) detail.title = title;
  return detail;
}

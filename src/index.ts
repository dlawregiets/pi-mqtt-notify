import { randomUUID } from "node:crypto";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { redactUrl, resolveConfig } from "./config.ts";
import { createLogger, errorMessage, type Logger } from "./logger.ts";
import { createPublisher, type Publisher } from "./publisher.ts";
import { buildNotification, questionDetail, renderTopic, textOf } from "./render.ts";
import type { NotificationDetail, NotificationKind } from "./schema.ts";

const SUMMARY_LIMIT = 8_000;

interface RunState {
  startedAt?: number;
  lastText?: string;
  stopReason?: string;
  error?: string;
}

export default function (pi: ExtensionAPI) {
  const { config, warnings, error } = resolveConfig();
  const log = createLogger(config?.debug ?? false);

  for (const warning of warnings) log.warn(warning);

  if (!config) {
    log.warn(`disabled: ${error}`);
    return;
  }

  // Enabled config, captured after the early return so closures keep the type.
  const cfg = config;

  // The factory may run in invocations that never start a session, so the
  // broker connection is created on session_start and closed on shutdown.
  let publisher: Publisher | undefined;
  let state: RunState = {};

  log.debug(`publishing to ${redactUrl(config.url)} on ${config.topic}`);

  pi.on("session_start", (_event, ctx) => {
    state = {};
    if (ctx.hasUI) log.useUi((message, type) => ctx.ui.notify(message, type));
    publisher = createPublisher(cfg, log);
  });

  pi.on("session_shutdown", async () => {
    log.useUi(undefined);
    const current = publisher;
    publisher = undefined;
    await current?.close();
  });

  pi.on("agent_start", () => {
    state = { startedAt: Date.now() };
  });

  pi.on("message_end", (event) => {
    const message = event.message as { role?: string; content?: unknown; stopReason?: string; errorMessage?: string };
    if (message.role !== "assistant") return;

    state.lastText = textOf((message.content ?? []) as { type: string; text?: string }[]).slice(
      0,
      SUMMARY_LIMIT,
    );
    state.stopReason = message.stopReason;
    state.error = message.errorMessage;
  });

  pi.on("agent_settled", (event, ctx) => {
    const kind = settledKind(event.aborted, state.stopReason);

    publish(ctx, kind, "agent.settled", {
      durationMs: state.startedAt === undefined ? undefined : Date.now() - state.startedAt,
      lastText: state.lastText,
      errorMessage: state.error,
    });

    state = {};
  });

  pi.on("ui_prompt_start", (event, ctx) => {
    const kind: NotificationKind = event.kind === "confirm" ? "permission" : "question";
    publish(ctx, kind, "ui.prompt", {
      title: event.title,
      detail: questionDetail(event.kind, event.title),
    });
  });

  function publish(
    ctx: ExtensionContext,
    kind: NotificationKind,
    event: "agent.settled" | "ui.prompt",
    extra: {
      title?: string;
      durationMs?: number;
      lastText?: string;
      errorMessage?: string;
      detail?: NotificationDetail;
    },
  ): void {
    const current = publisher;
    if (!current) return;

    try {
      const sessionManager = ctx.sessionManager;
      const session = {
        sessionID: sessionManager.getSessionId(),
        title: sessionManager.getSessionName(),
        directory: ctx.cwd,
        model: ctx.model ? `${ctx.model.provider}/${ctx.model.id}` : undefined,
      };
      const project = basename(session.directory);

      const notification = buildNotification(
        { id: randomUUID(), event, kind, detail: extra.detail },
        {
          session,
          project,
          durationMs: extra.durationMs,
          lastText: extra.lastText,
          errorMessage: extra.errorMessage,
          title: extra.title,
          maxBodyChars: cfg.maxBodyChars,
          maxSummaryChars: cfg.maxSummaryChars,
        },
      );

      const topic = renderTopic(cfg.topic, {
        kind: notification.kind,
        event: notification.event,
        project: notification.project,
        directory: notification.directory,
        sessionID: notification.sessionID,
      });

      current.publish(topic, notification);
      log.debug(`published ${notification.kind} on ${topic}`);
    } catch (publishError) {
      log.warn(`failed to publish ${kind} notification: ${errorMessage(publishError)}`);
    }
  }
}

function basename(directory: string): string {
  const parts = directory.split(/[\\/]+/).filter(Boolean);
  return parts.at(-1) ?? directory;
}

/** `agent_settled` only says whether the run was aborted; errors show on the last message. */
function settledKind(aborted: boolean, stopReason: string | undefined): NotificationKind {
  if (aborted) return "interrupted";
  if (stopReason === "error") return "failed";
  return "finished";
}

export type { Config, Qos } from "./config.ts";
export type { Notification, NotificationEvent, NotificationKind } from "./schema.ts";
export type { Logger };

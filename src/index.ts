import { randomUUID } from "node:crypto";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { registerConfigCommand } from "./command.ts";
import { loadConfig, redactUrl, type Config } from "./config.ts";
import { createLogger, errorMessage, type Logger, type NotifyType } from "./logger.ts";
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
  let log: Logger = createLogger(false);

  // The UI sink outlives a config reload; only the session owns it.
  let notify: ((message: string, type: NotifyType) => void) | undefined;

  // Enabled config, captured after loading so closures keep the type.
  let cfg: Config | undefined;

  // The factory may run in invocations that never start a session, so the
  // broker connection is created on session_start and closed on shutdown.
  let publisher: Publisher | undefined;
  let state: RunState = {};

  reload();
  registerConfigCommand(pi, async () => {
    const result = reload();
    await reconnect();
    return result;
  });

  /** Re-read the config file; reports whether publishing is now enabled. */
  function reload(): { ok: boolean; message: string } {
    log.useUi(notify);
    const { config: loaded, warnings, error } = loadConfig();
    log = createLogger(loaded?.debug ?? false);

    for (const warning of warnings) log.warn(warning);

    cfg = loaded;
    if (!loaded) {
      log.warn(`disabled: ${error}`);
      return { ok: false, message: `MQTT notifications disabled: ${error}` };
    }

    log.debug(`publishing to ${redactUrl(loaded.url)} on ${loaded.topic}`);
    return { ok: true, message: `MQTT notifications enabled for ${redactUrl(loaded.url)}` };
  }

  /** Apply the current config to a live session: no config means no publisher. */
  async function reconnect(): Promise<void> {
    const previous = publisher;
    // Swap before awaiting, so a settled prompt during the close is not lost.
    publisher = cfg ? createPublisher(cfg, log) : undefined;
    await previous?.close();
  }

  pi.on("session_start", (_event, ctx) => {
    state = {};
    notify = ctx.hasUI ? (message, type) => ctx.ui.notify(message, type) : undefined;
    log.useUi(notify);
    if (cfg) publisher = createPublisher(cfg, log);
  });

  pi.on("session_shutdown", async () => {
    notify = undefined;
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
    if (!current || !cfg) return;
    const active = cfg;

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
          maxBodyChars: active.maxBodyChars,
          maxSummaryChars: active.includeSummary ? active.maxSummaryChars : 0,
        },
      );

      const topic = renderTopic(active.topic, {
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

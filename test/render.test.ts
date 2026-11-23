import { describe, expect, it } from "vitest";
import { buildNotification, renderTopic, summarizeText, textOf } from "../src/render.ts";

const session = {
  sessionID: "ses_1",
  title: "Fix the build",
  directory: "/home/ds/code/pi-mqtt-notify",
  model: "anthropic/claude",
};

const ctx = { session, project: "pi-mqtt-notify", maxBodyChars: 300, maxSummaryChars: 500 };

describe("buildNotification", () => {
  it("publishes a finished run with summary", () => {
    const n = buildNotification(
      { id: "1", event: "agent.settled", kind: "finished" },
      { ...ctx, lastText: "## Done\n\nAll **tests** pass.", durationMs: 1234 },
    );
    expect(n.kind).toBe("finished");
    expect(n.source).toBe("pi");
    expect(n.summary).toBe("Done All **tests** pass.");
    expect(n.body).toContain("Fix the build");
    expect(n.durationMs).toBe(1234);
    expect(n.title).toContain("pi-mqtt-notify");
  });

  it("publishes a failed run with the error", () => {
    const n = buildNotification(
      { id: "1", event: "agent.settled", kind: "failed" },
      { ...ctx, errorMessage: "rate limited" },
    );
    expect(n.body).toBe("failed: rate limited");
  });

  it("publishes questions with their prompt title", () => {
    const n = buildNotification(
      { id: "1", event: "ui.prompt", kind: "question", detail: { promptKind: "select" } },
      { ...ctx, title: "Which database?" },
    );
    expect(n.body).toContain("Which database?");
    expect(n.detail).toEqual({ promptKind: "select" });
  });

  it("omits the summary when it is disabled", () => {
    const n = buildNotification(
      { id: "1", event: "agent.settled", kind: "finished" },
      { ...ctx, maxSummaryChars: 0, lastText: "hello" },
    );
    expect(n.summary).toBeUndefined();
  });

  it("never puts the session ID in the title", () => {
    const n = buildNotification(
      { id: "1", event: "agent.settled", kind: "finished" },
      { ...ctx, session: { sessionID: "ses_1", directory: "/x" } },
    );
    expect(n.title).toBe("pi-mqtt-notify: finished");
    expect(n.title).not.toContain("ses_1");
  });
});

describe("renderTopic", () => {
  it("substitutes known variables", () => {
    expect(
      renderTopic("pi/{project}/{kind}", {
        kind: "finished",
        event: "agent.settled",
        project: "my app",
        directory: "/x",
        sessionID: "s",
      }),
    ).toBe("pi/my app/finished");
  });

  it("never emits wildcards or empty topics", () => {
    expect(
      renderTopic("pi/{kind}/#", {
        kind: "question/+",
        event: "ui.prompt",
        project: "p",
        directory: "/x",
        sessionID: "s",
      }),
    ).toBe("pi/question__/_");
    expect(renderTopic("/", { kind: "k", event: "e", project: "", directory: "", sessionID: "" })).toBe(
      "pi/events",
    );
  });
});

describe("summarizeText", () => {
  it("drops code fences and flattens whitespace", () => {
    expect(summarizeText("a\n```js\nx\n```\n\nb", 100)).toBe("a [code] b");
  });
});

describe("textOf", () => {
  it("keeps text parts and skips thinking/tool calls", () => {
    expect(
      textOf([
        { type: "thinking", text: "hmm" },
        { type: "text", text: "answer" },
      ]),
    ).toBe("answer");
  });
});

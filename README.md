# pi-mqtt-notify

A [Pi](https://pi.dev) extension that publishes an MQTT message when Pi
**finishes a prompt** or **needs your input**. Publish-only: use it to light up
a phone, tablet, or dashboard while Pi runs on your laptop, desktop, or a
remote box.

- Fires when a prompt settles: **finished**, **failed**, or **interrupted**
- Fires when Pi opens a blocking prompt: **permission** (`confirm`) or
  **question** (`select` / `input` / `editor` / `custom`)
- JSON payload with a stable `schemaVersion`
- Buffers messages while the broker is unreachable and flushes on reconnect
- Skips nothing by accident: a broker outage or bad config never breaks Pi

## Install

```sh
pi install ./pi-mqtt-notify        # or an absolute path
```

Or try it for one invocation without touching settings:

```sh
PI_MQTT_URL=mqtt://127.0.0.1:1883 pi -e ./pi-mqtt-notify
```

Both read declarations from `~/.pi/agent/settings.json` (`pi install --local`
writes `.pi/settings.json` instead). Run `npm install` in this directory once
so the `mqtt` runtime dependency is present.

## Configuration

Pi extensions get no options object, so configuration comes from environment
variables:

| Variable | Default | Description |
| --- | --- | --- |
| `PI_MQTT_URL` | — | Broker URL: `mqtt://`, `mqtts://`, `ws://`, `wss://`, `tcp://`, or `ssl://`. Required unless `PI_MQTT_HOST` is set. |
| `PI_MQTT_HOST` | — | Broker host used to build a URL when `PI_MQTT_URL` is unset (may include a port). |
| `PI_MQTT_PORT` | — | Port used with `PI_MQTT_HOST`; port `8883` selects `mqtts`. |
| `PI_MQTT_USERNAME` | — | Broker username. |
| `PI_MQTT_PASSWORD` | — | Broker password. |
| `PI_MQTT_TOPIC` | `pi/{kind}` | Topic template. See [Topics](#topics). |
| `PI_MQTT_QOS` | `1` | Publish QoS (0–2). QoS 1 is at-least-once. |
| `PI_MQTT_RETAIN` | `false` | Set the MQTT retain flag. |
| `PI_MQTT_INCLUDE_SUMMARY` | `true` | Include the final assistant text in `summary`. |
| `PI_MQTT_MAX_BODY_CHARS` | `300` | Maximum `body` length (1–4000). |
| `PI_MQTT_MAX_SUMMARY_CHARS` | `500` | Maximum `summary` length (0–4000; `0` disables it). |
| `PI_MQTT_MAX_QUEUED_MESSAGES` | `100` | Messages buffered while offline (0–10000; `0` disables buffering). |
| `PI_MQTT_RECONNECT_PERIOD_MS` | `5000` | Broker reconnect interval. `0` disables automatic reconnect. |
| `PI_MQTT_CONNECT_TIMEOUT_MS` | `10000` | Connection timeout. |
| `PI_MQTT_KEEPALIVE_SECONDS` | `60` | MQTT keepalive. `0` disables it. |
| `PI_MQTT_PROTOCOL_VERSION` | `4` | MQTT protocol version (3.1.1 or 5). |
| `PI_MQTT_CLIENT_ID` | `pi-<random>` | Full MQTT client ID. |
| `PI_MQTT_DEBUG` | `false` | Log connection and publish details. |

## Triggers

| Situation | Pi event | `kind` | Topic (default) |
| --- | --- | --- | --- |
| Prompt finished | `agent_settled` (`aborted: false`) | `finished` | `pi/finished` |
| Run failed | `agent_settled` after an `error` stop | `failed` | `pi/failed` |
| Run interrupted | `agent_settled` (`aborted: true`) | `interrupted` | `pi/interrupted` |
| Approval needed | `ui_prompt_start` (`confirm`) | `permission` | `pi/permission` |
| Question | `ui_prompt_start` (`select` / `input` / `editor` / `custom`) | `question` | `pi/question` |

`agent_settled` is Pi's final idle signal: it fires after every retry,
compaction, and queued follow-up has drained, so one prompt produces one
notification.

## Topics

`PI_MQTT_TOPIC` is a template with these variables:

| Variable | Value |
| --- | --- |
| `{kind}` | `finished`, `failed`, `interrupted`, `permission`, or `question` |
| `{event}` | `agent.settled` or `ui.prompt` |
| `{project}` | Directory name of the project |
| `{directory}` | Absolute working directory |
| `{sessionID}` | Pi session ID |

Values are sanitized: `/`, `+`, and `#` become `_`, and empty topics fall back
to `pi/events`. The extension never publishes to a wildcard topic.

## Payload

```json
{
  "source": "pi",
  "schemaVersion": 1,
  "id": "1c9b6b5e-2b0f-4a58-9d6f-4a0f8bd44a1c",
  "timestamp": "2026-02-14T09:12:44.031Z",
  "event": "agent.settled",
  "kind": "finished",
  "title": "pi-mqtt-notify: Fix the build: finished",
  "body": "Fix the build — All tests pass.",
  "project": "pi-mqtt-notify",
  "directory": "/home/ds/code/pi-mqtt-notify",
  "sessionID": "2026-02-14T09-02-11-004Z_ab12cd",
  "sessionTitle": "Fix the build",
  "model": "anthropic/claude-sonnet-4-5",
  "durationMs": 48231,
  "summary": "All tests pass."
}
```

Assertions on the payload types live in `src/schema.ts`; `kind` is `finished`,
`failed`, `interrupted`, `permission`, or `question`. Question and permission
notifications also carry `detail: { promptKind, title }`.

## Development

```sh
npm install
npm test          # config, payload, and an end-to-end broker round-trip
npm run typecheck
```

`test/extension.test.ts` starts an in-process MQTT broker (aedes), drives the
extension through Pi's event handlers, and asserts on the received messages.

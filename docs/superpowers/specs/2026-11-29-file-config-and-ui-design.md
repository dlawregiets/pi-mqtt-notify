# pi-mqtt-notify: file config + settings UI

**Status:** approved (design discussed and picked in session, 2026-11-29).

## Intent

Configuration currently comes from 18 `PI_MQTT_*` environment variables, which
are invisible, unvalidated in the UI, and painful to set per invocation. Move
all configuration into `<agent-dir>/pi-mqtt-notify/config.json` and add a
`/mqtt-notify` settings screen for the connection-related fields.

## Goals

- One config file: `<agent-dir>/pi-mqtt-notify/config.json`, resolved with
  pi's `getAgentDir()` so `PI_CODING_AGENT_DIR` keeps working.
- Every existing setting keeps its behavior, default, range, and warning text.
- `/mqtt-notify` opens a scrollable settings list: edit broker URL, username,
  password, client ID, topic template, QoS, retain, protocol version; run a
  connection test; see results without leaving the screen.
- Saving from the UI reconnects immediately; no `/reload`.
- Zero environment variables remain.

## Non-goals

- Project-scoped config (`.pi/`). Global only.
- Editing tuning knobs (timeouts, max chars, queue size, debug) from the UI;
  they stay hand-editable JSON.
- Migrating existing `PI_MQTT_*` values into the file.
- Moving the password into `auth.json`.

## Constraints

- Pi extensions get no options object; the extension reads the file itself.
- A missing or broken config must never break Pi: warn, stay disabled.
- The file holds the broker password, so it is written `0600`.

## Approaches considered

- **A. Settings list overlay** (`SettingsList` + `Input`, same house components
  as `pi config` and `/blackhole settings`): current values visible, one screen.
  Picked.
- **B. Sequential prompts** (`ctx.ui.input`/`confirm`): about half the code, but
  values are seen one at a time and there is no "current state" view.
- **C. Subcommand CLI** (`/mqtt-notify set url …`): cheapest, but not a UI.

## Design

### Config file

`<agent-dir>/pi-mqtt-notify/config.json`:

```json
{
  "url": "mqtt://127.0.0.1:1883",
  "username": "",
  "password": "",
  "clientId": "",
  "topic": "pi/{kind}",
  "qos": 1,
  "retain": false,
  "includeSummary": true,
  "maxBodyChars": 300,
  "maxSummaryChars": 500,
  "maxQueuedMessages": 100,
  "reconnectPeriodMs": 5000,
  "connectTimeoutMs": 10000,
  "keepaliveSeconds": 60,
  "protocolVersion": 4,
  "debug": false
}
```

- `PI_MQTT_HOST`/`PI_MQTT_PORT` are dropped; `url` is the only way to name the
  broker, and it must carry the scheme.
- Omitted keys take the defaults above. Out-of-range or wrong-typed values are
  clamped/defaulted with the same warnings as today.
- Missing file: written once with defaults (no `url`), extension stays disabled,
  warning names the `/mqtt-notify` command.
- Invalid JSON or a missing/invalid `url`: error, disabled, same as today.

### Applies to code

- `src/config.ts`: `configPath(agentDir?)`, `loadConfig(agentDir?)`,
  `saveConfig(config, agentDir?)`, plus the existing validation rewritten to
  read a JSON object instead of an env record.
- `src/publisher.ts`: extract shared connection options; add `testConnection()`
  used by the UI row.
- `src/command.ts`: the `/mqtt-notify` screen and `applyField()` (pure
  string→typed-value mapping, unit tested).
- `src/index.ts`: load the file at extension load, re-load on UI save, rebuild
  the publisher then.

### UI

```
 MQTT notifications
 ─────────────────────────────────────────
 › Broker URL        mqtt://127.0.0.1:1883
   Username          —
   Password          ••••
   Client ID         pi-1a2b3c4d
   Topic template    pi/{kind}
   QoS               1
   Retain            false
   Protocol version  4
   Test connection   —
 esc cancel · ↑↓ move · enter edit
```

- Text rows open an `Input` submenu, prefilled; Enter saves, Esc abandons.
- `QoS`, `Retain`, `Protocol version` cycle with Enter.
- Each change is written to the file immediately.
- `Test connection` connects with the saved settings and reports
  `connected` / the error in its value.
- Esc closes the screen (there is no separate `Done` row): it reloads the config
  and reconnects the publisher, or disables it if `url` is now empty.

## Left to the builder

Exact copy of warnings, whether the test row also publishes a probe message
(recommended: connect only), and how the test row renders its in-progress
state.

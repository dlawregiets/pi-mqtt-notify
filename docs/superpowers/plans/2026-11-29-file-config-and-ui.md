# File Config and Settings UI Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move pi-mqtt-notify's configuration from 18 `PI_MQTT_*` environment variables into `<agent-dir>/pi-mqtt-notify/config.json` and add a `/mqtt-notify` settings screen.

**Architecture:** `src/config.ts` becomes a file-backed loader/saver around the existing validation. A new `src/command.ts` renders the `SettingsList` screen and maps edited strings back into typed fields. `src/index.ts` loads config at extension load and reloads it after the screen closes, rebuilding the publisher.

**Tech Stack:** TypeScript, `@earendil-works/pi-coding-agent` (ExtensionAPI, `getAgentDir`, `getSettingsListTheme`), `@earendil-works/pi-tui` (`SettingsList`, `Input`, `Container`), `mqtt`, vitest.

**Spec:** `docs/superpowers/specs/2026-11-29-file-config-and-ui-design.md`

## Global Constraints

- No `PI_MQTT_*` environment variable may survive anywhere in `src/`, `test/`, or `README.md`.
- Config path is `<agent-dir>/pi-mqtt-notify/config.json` where agent-dir comes from `getAgentDir()`.
- Config is written `0600`; the directory is created if missing.
- A missing or broken config never throws: warn and stay disabled.
- Defaults and ranges are unchanged: `topic` `pi/{kind}`, `qos` 1 (0–2), `retain` false, `includeSummary` true, `maxBodyChars` 300 (1–4000), `maxSummaryChars` 500 (0–4000), `maxQueuedMessages` 100 (0–10000), `reconnectPeriodMs` 5000 (0–3600000), `connectTimeoutMs` 10000 (1–600000), `keepaliveSeconds` 60 (0–86400), `protocolVersion` 4 (4–5), `debug` false.
- Broker URL schemes: `mqtt`, `mqtts`, `ws`, `wss`, `tcp`, `ssl`. Topic must not contain `+` or `#`.

## Review Focus

- Config file hand-edited into invalid JSON or invalid types → extension stays disabled with a warning naming the file, not a crash.
- Config file absent on first launch → defaults file created, extension disabled, warning names `/mqtt-notify`.
- `url` cleared in the UI → publisher shuts down and the extension goes idle, no stale connection retries.
- Editing a field while offline/nonsense (e.g. `qos` 9, empty topic) → clamped or rejected exactly as today.
- Test connection against a dead broker → reports failure in the screen without hanging or crashing Pi.

---

### Task 1: File-backed config module

**Files:**
- Modify: `src/config.ts` (full rewrite of the loading half)
- Test: `test/config.test.ts` (full rewrite)

**Interfaces:**
- Consumes: `getAgentDir()` from `@earendil-works/pi-coding-agent`.
- Produces:
  - `interface Config` (unchanged field names)
  - `interface ConfigResult { config?: Config; warnings: string[]; error?: string }`
  - `configPath(agentDir?: string): string`
  - `loadConfig(agentDir?: string): ConfigResult`
  - `saveConfig(config: Config, agentDir?: string): void`
  - `DEFAULT_CONFIG: Omit<Config, "url"> & { url: string }`
  - `redactUrl(raw: string): string` (unchanged)

- [ ] **Step 1: Write the failing tests**

```ts
import { mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { configPath, DEFAULT_CONFIG, loadConfig, redactUrl, saveConfig } from "../src/config.ts";

const agentDir = () => mkdtempSync(join(tmpdir(), "pi-mqtt-notify-"));

function write(json: unknown): string {
  const dir = agentDir();
  writeFileSync(configPath(dir), JSON.stringify(json), { mode: 0o600 });
  return dir;
}

it("creates a defaults file and stays disabled when missing", () => {
  const dir = agentDir();
  const { config, error } = loadConfig(dir);
  expect(config).toBeUndefined();
  expect(error).toContain("/mqtt-notify");
  expect(JSON.parse(readFileSync(configPath(dir), "utf8"))).toEqual(DEFAULT_CONFIG);
});

it("reads url, credentials, and topic from the file", ...);
it("applies defaults for omitted keys", ...);
it("clamps qos and warns on wrong types", ...);
it("rejects unsupported schemes, wildcard topics, and invalid json", ...);
it("saves with 0600 permissions", ...);
it("redacts credentials", ...);
```

- [ ] **Step 2: Run tests, expect failures**

Run: `npx vitest run test/config.test.ts`
Expected: FAIL — `configPath`/`loadConfig`/`saveConfig`/`DEFAULT_CONFIG` not exported.

- [ ] **Step 3: Implement `src/config.ts`**

Read the JSON with `readFileSync`, parse in a `try`, then validate into `Config` reusing the existing `boolean`/`integer` helpers retargeted at `(raw: Record<string, unknown>, key: string, ...)`. `loadConfig` writes `DEFAULT_CONFIG` when the file is absent (mkdir `recursive`, write mode `0o600`). `saveConfig` writes `<config>`, formatted with `JSON.stringify(config, null, 2) + "\n"`, mode `0o600`.

- [ ] **Step 4: Run tests, expect passes**

Run: `npx vitest run test/config.test.ts && npx tsc --noEmit`
Expected: PASS, no type errors.

- [ ] **Step 5: Commit**

```bash
git add src/config.ts test/config.test.ts
git commit -m "feat: load config from <agent-dir>/pi-mqtt-notify/config.json"
```

---

### Task 2: Field mapping for the settings screen

**Files:**
- Create: `src/fields.ts`
- Test: `test/fields.test.ts`

**Interfaces:**
- Consumes: `Config` from `src/config.ts`.
- Produces:
  - `type FieldId = "url" | "username" | "password" | "clientId" | "topic" | "qos" | "retain" | "protocolVersion"`
  - `applyField(config: Config, id: FieldId, value: string): Config` — trims strings, empty string clears optional fields, parses `qos`/`protocolVersion` with `Number` and rejects non-integers out of range by keeping the old value, parses `retain` from `"true"`/`"false"`.
  - `fieldValue(config: Config, id: FieldId): string` — display text; empty optional strings render `"—"`, `password` renders `"••••"` when set.

- [ ] **Step 1: Write the failing tests** — cases: trim URL; empty username clears it and displays `—`; `qos` `"2"` → 2; `qos` `"9"` keeps 1; `retain` `"true"` → true; password display masked.
- [ ] **Step 2: Run `npx vitest run test/fields.test.ts`** — Expected: FAIL, module not found.
- [ ] **Step 3: Implement `src/fields.ts`.**
- [ ] **Step 4: Run tests + typecheck** — Expected: PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat: map settings-screen fields to config values"`

---

### Task 3: Connection test helper

**Files:**
- Modify: `src/publisher.ts`
- Test: covered by the existing end-to-end test plus one new case in `test/extension.test.ts`

**Interfaces:**
- Produces: `testConnection(config: Config, timeoutMs?: number): Promise<string>` — resolves `connected to <redacted url>` on connect, `error: <message>` on error, `timed out` after `timeoutMs` (default 5000). Always ends the client.
- Produces (internal): `connectionOptions(config: Config)` shared with `createPublisher`.

- [ ] **Step 1: Write the failing test** — in `test/extension.test.ts`, after the broker starts: `await expect(testConnection({ ...loadConfig(dir).config!, url })).resolves.toContain("connected")` and, with an unused port, `toContain("error")`.
- [ ] **Step 2: Run it** — Expected: FAIL, `testConnection` not exported.
- [ ] **Step 3: Implement** by extracting the options object out of `createPublisher` into `connectionOptions()` and adding `testConnection`.
- [ ] **Step 4: Run** `npx vitest run test/extension.test.ts` — Expected: PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat: add MQTT connection test"`

---

### Task 4: `/mqtt-notify` settings screen

**Files:**
- Create: `src/command.ts`
- Modify: `src/index.ts`

**Interfaces:**
- Consumes: `Config`, `loadConfig`, `saveConfig`, `configPath`, `testConnection`, `applyField`, `fieldValue`.
- Produces: `registerConfigCommand(pi: ExtensionAPI, onChange: () => Promise<void>): void`.
- `src/index.ts` exports `default function (pi: ExtensionAPI)` registering the command; config lives in a `let current: Config | undefined` used by the publisher.

- [ ] **Step 1: Implement `src/command.ts`** using `ctx.ui.custom` + `SettingsList` (see `examples/extensions/tools.ts` in the pi package) with the rows from the spec. Text rows use `submenu: (value, done) => inputComponent`; cycle rows use `values`. `onChange` writes via `saveConfig` and updates local state. `Test connection` calls `testConnection` and `list.updateValue("test", result)`. `onCancel` awaits `onChange()` then `done(undefined)`.
- [ ] **Step 2: Wire `src/index.ts`** — load config at factory time; `reload()` closes the publisher, reloads the file, logs warnings, recreates the publisher; register the command unconditionally so an unconfigured extension can still be configured.
- [ ] **Step 3: Verify** `npx tsc --noEmit && npx vitest run` — Expected: PASS.
- [ ] **Step 4: Commit** — `git commit -m "feat: add /mqtt-notify settings screen"`

---

### Task 5: Environment-free extension test and docs

**Files:**
- Modify: `test/extension.test.ts` (replace `process.env.PI_MQTT_*` with a temp agent dir + `PI_CODING_AGENT_DIR`)
- Modify: `README.md`

- [ ] **Step 1: Update the test** — in `beforeAll`, `process.env.PI_CODING_AGENT_DIR = mkdtempSync(...)`, write `config.json` with `{ url, topic: "pi/{kind}" }`, restore the env in `afterAll`.
- [ ] **Step 2: Run** `npx vitest run` — Expected: PASS.
- [ ] **Step 3: Rewrite the README config section** — drop the env table, document the file location, the JSON keys table (from the spec), the `/mqtt-notify` screen, and the `0600`/plaintext-password note. Drop the `PI_MQTT_URL=… pi -e` install example.
- [ ] **Step 4: Verify** `grep -rn "PI_MQTT" src test README.md` → no output. Then `npx tsc --noEmit && npx vitest run`.
- [ ] **Step 5: Commit** — `git commit -m "docs: describe file config and the settings screen"`

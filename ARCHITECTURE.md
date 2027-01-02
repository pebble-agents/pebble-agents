# Architecture

Pebble Agents is one process with two halves: a Rust shell that touches the machine, and a
React webview that holds the product. There is no Pebble Agents server.

## High level

```
                     ┌───────────────────────── webview (src/) ─────────────────────────┐
 keyboard ──────────►│ views ─► hooks ─► engine ─► tools ─► security (approval gate)    │
                     │                     │  ▲                      │                  │
 Phone bots ───────┐ │                     │  └── channelRuntime     │  routines        │
                   │ │                     ▼                         ▼                  │
                   │ │            models · cli · history       platform.invoke          │
                   │ └──────────────────────────────┬───────────────────────────────────┘
                   │                       commands │ ▲ events
                   │ ┌──────────────────────────────▼─┴─── Rust shell (src-tauri/) ─────┐
                   └►│ channels · bridge (loopback MCP) · claude_code · shell · desktop │
                     │ models (Ollama) · net (approval tokens) · record (SQLite) · pty  │
                     └──────────────────────────────────────────────────────────────────┘
```

Every way to talk to an agent (the chat, a phone, a routine, a teammate) ends in the
same function, `runAgentTurn`. Every action on the machine passes the same gate,
`approve`. Features are added around those two points, not beside them.

## Modules and layers

A module may import only from modules above it in this table. `eslint.config.js`
enforces this, so a violation fails `pnpm lint`.

| Layer | Module | Owns |
| --- | --- | --- |
| 1 | `types/` | The domain model. Types only, imports nothing. |
| 2 | `lib/shared` | Pure helpers: errors, validation, formatting, cron. |
| 2 | `lib/platform` | The only door to Tauri (`invoke`), logging, persistence, saving files. |
| 3 | `lib/packs` | `.gap` format and schema, backup, the built-in catalog. |
| 3 | `stores/` | App state (Zustand), persisted locally. Uses layer 2, `packs`, and leaf files such as `models/catalog`. |
| 4 | `lib/security` | The approval gate, per-agent permissions, approved HTTP. |
| 4 | `lib/models` | Claude catalog and client, library completion, local model management. |
| 4 | `lib/history` | The conversation record, compression, what each runtime is resent. |
| 4 | `lib/knowledge` | Documents: text extraction, embeddings, retrieval. |
| 4 | `lib/ui` | View logic without React: labels, drafts, routes, run grouping. |
| 5 | `lib/tools` | What an agent can do. One file per skill, one registry. |
| 6 | `lib/cli` | Claude Code and Codex: starting a run, serving it Pebble Agents' tools. |
| 7 | `lib/engine` | A turn from message to recorded result. |
| 8 | `lib/channelRuntime` | Phone bots: pairing, commands, queueing, phone approvals. |
| 9 | `lib/routines` | Scheduled turns. |
| 10 | `hooks/`, `components/`, `views/` | React, in that order. |

Inside `views/`, each screen's parts live in its own folder (`agent/`, `workshop/`,
`settings/`) and never import from another's; lint enforces that too. What two screens
share goes to `components/`. A pack page is `workshop/GapEditor.tsx` plus one file per
tab in `workshop/sections/`.

When a lower layer needs something from a higher one, the higher one registers it.
`setApprover` (the dialog) and `setPhoneApprover` (the channel runtime) are the two
cases.

## A turn

1. `conversationTurn.ts` stores the user's message and an empty reply, and streams into
   it. A pack chat enters through `packTurn.ts`, which picks the agent.
2. `runner.ts` records the run: tokens, cost, outcome. Nothing else writes a run.
3. `agentRun.ts` builds a `PreparedTurn`: permissions, `systemPrompt.ts`, tool context.
4. The agent's runtime serves it:
   - `modelTurn.ts` for the Claude API or a library model. `loop.ts` drives the tool
     loop and knows neither; it is given `complete`, `execute` and `record`.
   - `cliTurn.ts` for Claude Code or Codex, which run their own loop and call Pebble Agents'
     tools through the bridge.
5. All of them return the same `AgentTurnResult` (`engine/types.ts`).

## The live office

`stores/presence.ts` knows who is working, waiting for an approval or just finished. The
engine reports to it (`trackTurn`) and so does the approval gate (`whileWaiting`); nothing
in it is invented. `lib/ui/presence.ts` turns that into a mood and a speech bubble.

`components/world/` draws it on plain 2D canvases. `layout.ts` is the floor plan, a grid of
tiles with paths between them; `office.ts` is everyone's behaviour; `furniture.ts` draws
the office around them in the same style, at the size it is shown. `stage.ts` is one clock for every canvas: it draws only what is
on screen, slows down when nobody is walking and holds still under reduced motion.

Everybody is one cartoon body, `figure.ts`, dressed from the `Look` their name gives them:

- `animals.ts`: what makes a species itself (coats, ears, markings, tail). A new animal is one entry.
- `treats.ts`: the favourite thing each of them carries.
- `clothes.ts`: outfits and extras, which fit every animal.
- `pose.ts`: every action, as numbers for the shared body. A new action works for everybody.
- `render.ts`: three.js turns a figure in a pose into a picture. One WebGL context serves the
  whole app and pictures are kept for reuse; `person.ts` draws them on the 2D canvases.

three.js loads with the first character. Without a canvas or WebGL, names and buttons remain.

Schedules and phone bots run in the app's page, so `backgroundThrottling` is `disabled` in
`tauri.conf.json`: macOS otherwise suspends the page seconds after its window is hidden.

## Contracts

- **`ClientTool`** (`tools/types.ts`): a definition and a `run(input, ctx)` returning text,
  or text with images. Failures are returned as `Error: …` for the model to read.
- **`approve(request)`** (`security/approval.ts`): `ok`, `denied` or `timeout`. With nobody
  to ask, it is `denied`. A refusal holds for the rest of the turn; a permission never does.
  On a phone, `channelRuntime/approvals.ts` skips the question for `routine` actions and asks
  once per task for the screen (`security/importance.ts`). Unknown actions always ask.
- **Native approval**: `shell_exec` and `http_fetch` also need a one-use token from
  `approval_token`, bound to that exact command or request.
- **Taint**: `ctx.turn.untrusted` is set once outside content is read. Later prompts carry a
  warning and skip any trust window.
- **`Settings`** (`types/domain.ts`): every persisted setting. Add secrets to
  `SECRET_FIELDS` in `packs/backup.ts`, or they will be exported.

## Rust shell

`lib.rs` lists every command. Slow commands run on a blocking thread, never the UI thread.

- `process.rs`: every long-running child leads its own process group, so stopping it stops
  what it started. `Tracked` lets a Stop arrive before the process exists.
- `claude_code/`: `run.rs` and `codex.rs` build the command, `stream.rs` folds output into
  events, `RunGuard` removes a run's bridge tools and temp files on every way out.
- `bridge.rs`: MCP on loopback, with a random secret per launch and tools scoped per run.
- `media.rs`: images and short clips on this Mac. The engine and models are pinned by
  SHA-256, and each run is its own process.
- `record.rs`: SQLite. Conversations stay in the stores; this holds full tool output.

## When something fails

Handle a failure where the user can act on it, with a message there. Behind that:

- `ErrorBoundary` wraps the app, each page and each chat, so a crash stays on its screen.
- `ErrorNotice` shows any error or rejected promise no screen handled; `log.ts` records it.
- `persistStorage.ts` copies a save it cannot read aside before anything writes over it.
- `index.html` holds the message shown if the page never starts.

## Adding things

- **A pack tab**: a file in `views/workshop/sections/` and one line in `GapEditor.tsx`.
- **A tool**: write a `ClientTool` in the matching `lib/tools` file and list it in
  `SKILL_TOOLS`. If it reads outside content, add its name to `UNTRUSTED_OUTPUT`.
- **A Claude model**: one row in `lib/models/catalog.ts`.
- **A runtime**: a function from `PreparedTurn` to `AgentTurnResult`, chosen in `agentRun.ts`.
- **A local image or video model**: one entry in `media.rs`, one line in `LocalMedia.tsx`.
- **A phone provider**: a file in `src-tauri/src/channels/`, then `channelRuntime/send.ts`.

## Checks

`pnpm check` runs types, lint with the layer rules, formatting, the end-to-end harness and
unit tests. In `src-tauri`: `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`,
`cargo test`.

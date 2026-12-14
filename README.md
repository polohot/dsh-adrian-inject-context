# dsh-adrian-inject-context

Inject Context for [DeepSeek Harness (DSH)](https://github.com/deepseek-ai/deepseek-harness): persist your own context entries and have them injected as a standalone **Remember:** row — right after your message — on every turn or once per session, per entry.

## Features

- **Standalone sourced row** — never touches the initial system prompt or the shared runtime-context snapshot
- **Simple / Advanced datasets** — two independent context lists; the active mode's dataset is what gets injected (exclusive)
- **Per-entry checkboxes** — toggle any entry on/off, applies from the next request
- **Per-entry frequency (v0.3.0)** — each entry has an **Every turn** switch: ticked (default) the entry is injected right after every message; unticked it is injected only at the start of a session and never again — restart-safe, detected from the session's persisted sourced-message surface plus in-memory per-session tracking
- **Native Settings UI** — Settings → Inject Context: add, edit, reorder, delete, toggle, preview, save
- **Persistent** — datasets and active mode survive sessions and restarts

## Screenshots

**Settings → Inject Context — manage your datasets**

![Inject Context settings](docs/settings-inject-context.png)

**Remember: row in the Trajectory**

![Remember row in Trajectory](docs/trajectory-remember-row.png)

## Install

```sh
dsh plugin --profile web add github:polohot/dsh-adrian-inject-context#v0.4.2
```

## Usage

1. Open **Settings → Inject Context**
2. In the **Injection** card, choose the **Active dataset** (**Simple** or **Advanced**). Only that dataset is injected. The change is saved at once and does not save your unsaved entry edits.
3. The **Added to each message** row shows how many entries are injected and how many characters (and rough tokens) each message gets. Click **Preview** to see the exact `Remember:` block.
4. In the **Entries** card, the tabs choose which dataset you edit. Each entry is one row:
   - The switch turns the entry on or off. An off entry is never injected.
   - The title is the first line of the text. Click it (or the arrow) to open the editor.
   - In the editor, choose **Every turn** or **First message only**, and edit the text.
   - The arrows change the order. The order of the entries is the order of the lines in the block.
   - The bin deletes the entry. Click **Undo** in the save bar to get it back.
5. Click **Save** (or press Ctrl+S / Cmd+S). **Discard** returns to the last saved state.
6. Send any message and check the **Trajectory**: your message sits above the `Remember:` block (order: SYSTEM → your message → `Remember:`)

### Per-entry frequency (v0.3.0)

| Enabled | Every turn | Behavior |
| --- | --- | --- |
| off | — | never injected |
| on | ticked | injected right after **every** message of every session (the default, and the migration default for existing entries) |
| on | unticked | injected only at the **start of a session** (its first turn), never again in that session |

Once-per-session entries are **restart-safe**: a process restart never re-injects a once-entry into a session that already carries it. Prior injection is detected from the session's persisted sourced-message surface (the `adrian-inject-context:lessons` rows) plus in-memory per-session tracking while the process lives. Unticking an entry mid-session lets it appear on the next message exactly once more, then never again — per dataset, so Simple and Advanced stay fully independent.

## Configuration

Store: `~/.dsh/adrian-inject-context.json` (schema v2, auto-migrated from v1):

```json
{
  "version": 2,
  "mode": "simple",
  "simple":   { "lessons": [{ "id": 1, "text": "…", "enabled": true, "everyTurn": true }] },
  "advanced": { "lessons": [] }
}
```

`everyTurn` was added in v0.3.0 without a schema bump — entries missing the field default to `true` (the previous every-turn behavior).

## Requirements

- DeepSeek Harness `dsh` ≥ 0.2.0-rc.2, including 0.3.0-rc.2 (tested on the web profile)
- Not compatible with `dsh` 0.1.x — see *Session format v4* below

### DSH 0.3 (v0.4.1)

- The Settings section is rebuilt: a separate active-dataset control, compact entry rows that open into an editor, an injected-size summary with a preview, reorder, delete with Undo, an unsaved-changes bar with Discard, and Ctrl/Cmd+S. It uses the shell's own `Button`, `Switch`, `SegmentedControl` and `SegmentedTabs`, with native fallbacks.
- The section registers its own nav icon through the `settings.section.icon` slot, so it no longer shows the generic gear.
- v0.4.2 removes the standalone manager page at `/adrian-inject-context`. The Settings section does everything it did. The `/adrian-inject-context/data`, `/save` and `/prompt` routes stay.
- The client loads `@deepseek-ai/dsh-client-ui-primitives/client`, the specifier that DSH 0.3 recommends, and falls back to the package root.
- The peer range adds `>=0.3.0-0`, because strict semver does not match a 0.3 prerelease against `>=0.2.0-rc.2`.

## How it works

Host-side: an `agent/pre-step` waterfall listener composes the block per step — all enabled every-turn entries plus enabled once-entries not yet delivered to that session — and splices the plugin's own independently-sourced user-role message right after the turn's user message (the same pattern as `dsh-agent-instructions`), freshly read from the store on every step. It never injects into an empty entering batch (the agent loop's turn-close signal). Client-side: a settings-section module renders the manager against two host routes. Zero system-prompt modification.

### Session format v4 (v0.4.0)

DSH 0.2.0 ships **Session format v4**, which retired the catch-all
`{ kind: 'plugin', plugin: '…' }` message source. That kind is now *refused at
admission*: emitting it raises `SessionFormatError` and **aborts the whole turn**
with `format v4 message requires a producer-owned source kind`.

This plugin emits the v4 producer-owned form of its own identity:

```js
source: { kind: 'plugin:adrian-inject-context:lessons' }
```

That is the same kind the shipped v3→v4 migration derives for a third-party
plugin, so live rows and rows migrated from older sessions share one identity and
the once-per-session surface scan recognises both.

The row's position is decided by a **positive** test — a user-role row counts as
the turn's message only when `source.kind === 'user'`. Every other producer (the
runtime-context snapshot, agent instructions, tool and model rows) declares its
own kind and is skipped. v0.3.2 blocklisted the kinds it knew about, so the
runtime-context snapshot was mistaken for the user message and the row landed
*after* the snapshot instead of after the message it answers.

## License

MIT

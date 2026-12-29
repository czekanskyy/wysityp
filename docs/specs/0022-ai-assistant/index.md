# 0022. AI assistant panel and MCP server

**Date**: 2026-12-09
**Status**: Proposed

## Summary

WYSITyp gets an AI assistant that helps you edit lecture notes: fix errors, polish wording, repair formulas, fill gaps from context, reorganise, and explain. It comes in two layers that share one set of Rust "note tools". First a chat panel inside the app (the approved design, HANDOFF section 11), which talks to any OpenAI compatible server (free Gemini, OpenRouter, local Ollama), then to Claude through an Anthropic API key, then (once its rules are confirmed) to your ChatGPT Plus or Pro plan through Sign in with ChatGPT. Then a small MCP server (Model Context Protocol, the standard way an AI app calls outside tools), so Claude Desktop and other MCP apps can work on the open note on your Claude subscription. The assistant is off by default, every request goes from Rust (the key passes the page only once, when you type it), and nothing changes in a note without your click unless you switch the apply mode to direct.

## Requirements

**User stories**:
- As a student, I want to ask an AI to fix, polish, complete, or reorganise the note I have open, and see each change as a diff I can apply or reject, so that I keep control of my own notes.
- As a student without money for API tokens, I want to use a free Gemini key or a local model, so that the assistant costs me nothing.
- As a student who pays for Claude Pro or ChatGPT Plus, I want to use that plan instead of paying per token, so that I do not pay twice.
- As a student, I want the assistant to send nothing until I turn it on and press send, and to read other notes only when I allow it, so that my notes stay private.

**Acceptance criteria**:

Settings, keys, and the gate
- **AC-1**: The settings file gains the keys in the *Settings keys* table below, read and checked by Rust like every other key: a missing or illegal value stays on disk and reads as the default, `set_setting` refuses an illegal value and leaves the file unchanged, and unknown keys survive every write. The old guard test `ai_keys_are_never_read_or_written` (spec 0010) is replaced by tests for these keys.
- **AC-2**: Network and pipe traffic follows the *Switch matrix* below. Every outbound AI request (chat, model list, ChatGPT sign in and refresh) goes through one Rust gate function that refuses while `ai_enabled` is `false`, and a test proves the gate is the only path to the HTTP client (the pattern of the package gate in `packages.rs`). Turning `ai_enabled` off stops running requests, denies waiting consents, and keeps existing cards (applying them is local). Turning `mcp_enabled` off closes the pipe and every connection.
- **AC-3**: API keys and ChatGPT tokens live only in the Windows Credential Manager (service `WYSITyp`). The one exception is the moment of entry: the key field sends the key once through `set_ai_key` and clears itself, whether the save worked or not. After that the key never appears in `settings.json`, a note, a log line, an error, or any value Rust returns. The page can ask only whether a key exists. If the Credential Manager refuses the write, nothing is saved and the panel says so. Provider errors reach the page only as a kind and an HTTP status code, never as the provider's response text.
- **AC-4**: `ai_base_url` must be an `https` URL, or an `http` URL whose host is `localhost`, `127.0.0.1`, or `::1`, with no user name, password, query, or fragment, at most 500 characters. Anything else is refused by `set_setting`. Redirects are never followed. A key belongs to one origin (scheme, host, and port) and is sent only there. The model can never choose a URL.

Panel and conversation (slices 1 and 2)
- **AC-5**: The panel opens and closes from the sparkle button in the top bar (pressed while open), `Ctrl+L` (action `aiPanel`, rebindable in the shortcut editor), and the command palette. With a selection in the source, `Ctrl+L` attaches the selection instead of closing the panel. It sits on the right edge at full height, 380 px wide by default, 320 to 640 px by dragging its left edge, double click returns to 380. At 1000 px window width or less it covers the note. Width and open state are kept with the other shell layout state.
- **AC-6**: While the assistant is off, or the chosen provider has no key (a loopback server needs none), the panel shows the setup state: one card per provider built so far, presets for OpenAI compatible (Gemini, OpenRouter, Ollama, custom address), a key field, and a privacy note that names the destination (the preset's company, or the address itself for a custom server, and for OpenRouter that it forwards to other companies). Turning the assistant on from here is the consent click. Changing the provider or the address later starts a new chat and shows the privacy note again with its own consent click.
- **AC-7**: The empty state shows six quick actions in two columns: **Popraw błędy** (spans both columns, shown in red when the note has compile errors), **Zredaguj**, **Popraw wzory**, **Uzupełnij braki**, **Uporządkuj**, **Wyjaśnij**. The **+** menu in the composer holds **Przepytaj mnie**, **Streść**, and **Napisz wzór**. Each action follows its row in the *Quick actions* table, and Rust, not the prompt, decides which tools the model gets.
- **AC-8**: Above the composer, context chips show what goes with the message: the open note, the selection, and the compile errors, each present while its switch (`ai_note_ctx`, `ai_sel_ctx`, `ai_errors_ctx`) is on and removable for one message. A quick action that needs a context (see the table) adds its chip for that message, visibly and removably. The privacy line under the composer says that earlier messages of the chat go along too. Switching notes updates the note chip.
- **AC-9**: A reply streams in small bursts with a caret, three dots show while waiting, and a stop button replaces send. Stop freezes the reply in the panel within one second and keeps the text received so far; anything that arrives later is dropped. One request runs at a time in the whole app; send is disabled while one runs.
- **AC-10**: Replies follow the app language (`locale`); note text the model writes follows the language of the note text around it. Each reply has copy and retry. Retry sends the same message again with a fresh snapshot of the current note; the old reply's cards that were not applied turn `superseded`.
- **AC-11**: A Typst code block in a reply renders as a code card with **Kopiuj** and **Wstaw**. **Wstaw** inserts at the cursor of the active note at the moment of the click, as one undoable edit, and a toast says `Ctrl+Z` undoes it.
- **AC-12**: Chats live in memory only; nothing about a chat is written to disk. **Nowy czat** moves the current chat to the session list in the more menu, where it can be reopened or deleted. Closing the app forgets all of them. Opening another chat while a request runs stops that request.
- **AC-13**: Failures keep the draft message and the failed request: a rejected key shows the setup state with "klucz odrzucony"; a rate limit shows when to try again (from `Retry-After` when sent); a lost connection to a remote server shows the offline banner and disables the composer, and its **Spróbuj ponownie** resends the kept request; a loopback server that does not answer shows "serwer lokalny nie odpowiada" and leaves the composer on; a request over budget, a server error, and an unreadable answer each show a plain message and a retry button.
- **AC-33**: Replies render a safe subset of Markdown (paragraphs, emphasis, lists, headings, inline code, code blocks, `$...$` math). Raw HTML shows as text, images are never loaded, and links show their address and open in the system browser only on click and only for `https`. Math is typeset with the existing math renderer in an empty temporary root with a time limit; on failure the raw text shows.

Edits (slice 3)
- **AC-14**: The model proposes changes through `propose_edit` (exact old fragment, new fragment, reason, a `guessed` flag) and `replace_note` (the whole new source, reason). Both name the snapshot they apply to. An `old` fragment must appear exactly once in that snapshot after the previous edits of the same turn; otherwise Rust answers the model with a tool error and no card appears. `replace_note` is offered only for **Uporządkuj** and free chat, and is always shown as a card, even in direct mode.
- **AC-15**: Before showing the turn's proposals, Rust applies them in order to the snapshot and compiles the result in an isolated check world (see *Compile check*). Errors count as new when the baseline compile does not have an error with the same message on the matching line (lines mapped through the edits); warnings are ignored; a baseline that already fails is fine. New errors go back to the model, at most 2 times per turn. Proposals that still add errors show with a badge counting the new errors of the whole turn.
- **AC-16**: With `ai_apply = diff` (the default), each proposal is a diff card with removed and added lines, **Odrzuć** and **Zastosuj**, plus **Zastosuj wszystkie** when a turn has several. Content marked `guessed` is labelled as a guess in the card only; nothing extra is written into the note.
- **AC-17**: A card is bound to its snapshot: tab id, tab epoch, note key, and workspace generation. **Zastosuj** checks the binding (tab still open, same epoch, same workspace) and then finds the old fragment in that tab's current buffer exactly once; a `replace_note` card requires the whole buffer to equal its snapshot. If the check fails the card turns `stale` with **Odśwież**, which asks the model again on the current buffer. **Zastosuj wszystkie** checks every card of the turn first and applies all as one CodeMirror transaction (one `Ctrl+Z`), or none. Fragments are compared on LF text, as CodeMirror holds it; the existing Rust save keeps the file's line endings.
- **AC-18**: With `ai_apply = direct`, `propose_edit` proposals apply on arrival by the same check, the card shows them as applied with a toast that `Ctrl+Z` undoes them, and failed checks fall back to a normal card. A change applied to a note marks it dirty, so the normal autosave (when on) writes it to disk like typed text; the settings hint for direct mode says so.
- **AC-19**: **Zapytaj** in the page selection toolbar opens the panel with the selection attached. **Napraw** in the error box opens the panel and runs **Popraw błędy**. Both appear only while the assistant is on.
- **AC-20**: **Popraw błędy** also sends the words the spell checker flags in the snapshot, computed fresh for that snapshot by `check_spelling` and filtered by the personal dictionary. With `spellcheck` off, no spelling words are sent.
- **AC-21**: When a provider refuses tool calls for a model (an HTTP 400 that names tools or functions), the panel resends once without tools and switches that endpoint and model to chat only mode for the session: replies stream, code cards work, no diff cards appear, and a badge in the head says so.

Other notes on request (slice 4)
- **AC-22**: The model may call `list_notes` (the notes `list_notes` already returns for the open workspace, plus top level drafts and open loose files, sorted, at most 500) and `read_note`. Each call shows a consent card naming the note (or "lista notatek") with **Zezwól**, **Zezwól do końca sesji**, and **Odmów**; closing the card denies. Nothing is read or sent before the click. A grant belongs to one recipient (the provider origin, or one MCP connection), one operation, one target, and one workspace generation. Just before reading, the path is checked again through `AccessGate`: only `.typ` files of the open workspace, top level drafts, and the allow list, at most 200 KB (checked while reading). A note open in a tab is read from its buffer; otherwise from disk.

Providers (slices 5 and 6)
- **AC-23**: The Anthropic provider uses the Messages API with streaming and tool use, the key from the Credential Manager, the model from `ai_model_anthropic`, and prompt caching on the note block.
- **AC-24**: *Conditional*: slice 6 starts only after the Sign in with ChatGPT contract for open source native apps is written into this spec (registration, the API the plan scope funds, model list, redirect rules). When built: OAuth with PKCE and `state` checking, a loopback redirect, the system browser, tokens stored and refreshed in the Credential Manager, sign out deletes them, a failed refresh shows the setup state, and reaching the plan limit shows its message and never falls back to paid usage.

MCP server (slice 7)
- **AC-25**: With `mcp_enabled` on and the app running, the app owns the named pipe `\\.\pipe\wysityp-mcp-<user SID>`, created as the first instance, open only to the current Windows user, refusing remote clients. If the pipe already exists the app shows that MCP is unavailable. The sidecar `wysityp-mcp.exe`, started by an MCP client, connects only after checking that the pipe's server process is `wysityp.exe`. With `mcp_enabled` off the pipe does not exist.
- **AC-26**: The first time in an app session that a client connects, WYSITyp shows a pairing card ("Claude Desktop chce połączyć się z WYSITyp", the name marked as reported by the client) with **Zezwól** and **Odmów**. Until it is allowed, every tool answers "approve the connection in WYSITyp".
- **AC-27**: The sidecar offers the tools in the *MCP tools* table and the six quick actions as MCP prompts. `list_notes` and `read_note` use the consent cards of AC-22, shown in WYSITyp.
- **AC-28**: A proposal from an MCP client opens the panel and appears as a diff card labelled with the client's name. The tool answers at once with a proposal id and `pending`; `get_proposal_status` returns `pending`, `applied`, `rejected`, `stale`, or `expired`. In direct mode a `propose_edit` reports `applied` only after the page confirms the transaction.
- **AC-29**: When WYSITyp is not running, `mcp_enabled` is off, or no note is open, every tool answers with a clear message saying what to do. The sidecar never touches the disk and never starts the app.
- **AC-30**: Settings › Asystent AI has **Dodaj do Claude Desktop**, which opens the bundled `wysityp.mcpb` so Claude Desktop installs it; if no program opens it, a toast says Claude Desktop was not found. The section also shows the sidecar path and a ready `claude mcp add` command for other clients. When a sidecar reports an older protocol version, the section says to update the extension.

Both languages, invariants, docs
- **AC-31**: Settings gains the **Asystent AI** section and Prywatność gains an assistant row. A control appears only in the slice that gives it behaviour (the spec 0010 rule): provider cards, the apply mode, the MCP switch, and the buttons each arrive with their slice. Every new string is in `messages/pl.json` and `messages/en.json`, and the panel works in light, dark, fixed, and float styles.
- **AC-32**: `AGENTS.md` and spec 0001 record the assistant as the second opt in network use, the switch matrix, and the Credential Manager as the one place for secrets, in the same pull request as slice 1.

## Decision

**Chosen option**: Option 4: shared Rust note tools, an in app panel first, an MCP server second.

The panel is built first on one OpenAI compatible adapter and grows provider by provider; the MCP sidecar reuses the same tools and the same diff cards. Reasoning and options: see [rationale.md](rationale.md).

**Implementation skills**: `gemini-api` (`google/skills`, `.claude/skills/gemini-api/`) for slice 1 · `openai-docs` (`openai/skills`, `.claude/skills/openai-docs/`) for slices 1 and 6 · `mcp-builder` (`anthropics/skills`, `.claude/skills/mcp-builder/`) and `build-mcpb` (`anthropics/claude-plugins-official`, `.claude/skills/build-mcpb/`) for slice 7 · `claude-api` (user level skill) for slice 5.

## Rationale

Reasoning, options, and sources: see [rationale.md](rationale.md).

## Feature design

### Module layout

- `src-tauri/src/ai/mod.rs`: the gate, request state, the turn loop (send, stream, tool calls, compile check, retries), the capability cache.
- `src-tauri/src/ai/http.rs`: the only path to `ureq`. No redirects. SSE (server sent events, a line based stream format) read on a worker thread.
- `src-tauri/src/ai/providers/{openai_compatible,anthropic,chatgpt}.rs`: one adapter each, all mapping to one internal event type and one error kind set.
- `src-tauri/src/ai/tools.rs`: tool schemas, edit checks, `list_notes` and `read_note` through `AccessGate`, consent grants.
- `src-tauri/src/ai/check.rs`: the isolated compile check world.
- `src-tauri/src/ai/prompts.rs`: the system prompt and one instruction per quick action. These are model input, not app strings, so they stay in Rust (English, with "reply in {locale}").
- `src-tauri/src/secrets.rs`: the Credential Manager through `keyring`.
- `src-tauri/src/mcp_pipe.rs` (slice 7): the named pipe server in the app.
- `src-tauri/src/bin/wysityp-mcp.rs` (slice 7): the sidecar, a second binary in the same crate, using `rmcp`.
- Page: `src/lib/ai/` (chat state, cards, apply logic) and `src/lib/ui/AiPanel.svelte` plus its parts.

### Settings keys

| Key | Values | Default |
|---|---|---|
| `ai_enabled` | bool | `false` |
| `ai_provider` | `openai_compatible`, `anthropic`, `chatgpt` | `openai_compatible` |
| `ai_base_url` | see AC-4 | `https://generativelanguage.googleapis.com/v1beta/openai/` |
| `ai_model_openai_compatible` | string, 0 to 200 chars (empty means "pick from the list") | `gemini-4-hydrogen` |
| `ai_model_anthropic` | string, 1 to 200 chars | `claude-sonnet-5-5` |
| `ai_model_chatgpt` | string, 0 to 200 chars (empty means the first model the account offers) | `""` |
| `ai_note_ctx` | bool | `true` |
| `ai_sel_ctx` | bool | `true` |
| `ai_errors_ctx` | bool | `true` |
| `ai_apply` | `diff`, `direct` | `diff` |
| `mcp_enabled` | bool | `false` |

Presets: **Gemini** sets the default address and `gemini-4-hydrogen`. **OpenRouter** sets `https://openrouter.ai/api/v1` and an empty model; the menu lists models ending in `:free` first. **Ollama** sets `http://localhost:11434/v1`, no key, and the first model the server lists. **Custom** keeps the typed address; the model comes from the server's list or is typed by hand. A saved model missing from the list is still used, with a warning in the model chip. An empty or failed list leaves manual entry. The Anthropic menu lists `claude-sonnet-5-5`, `claude-opus-5-5`, `claude-haiku-5-5`.

### Switch matrix

| Traffic | Allowed when |
|---|---|
| Typst package download | `packages_online` (unchanged) |
| AI chat request, model list | `ai_enabled` |
| ChatGPT sign in and token refresh | `ai_enabled` and `ai_provider = chatgpt` |
| Named pipe (local, no network) | `mcp_enabled`, independent of `ai_enabled` |
| Compile check | never downloads; packages come from the cache only |
| Math in replies | local only |

### Quick actions

| Action | Scope | Tools | Adds context | Needs typed text |
|---|---|---|---|---|
| Popraw błędy | selection if any, else note | `propose_edit` | errors, spelling words | no |
| Zredaguj | selection if any, else note | `propose_edit` | none | no |
| Popraw wzory | selection if any, else note | `propose_edit` | errors | no |
| Uzupełnij braki | note (a selection marks where to look) | `propose_edit` | none | no |
| Uporządkuj | note | `replace_note`, `propose_edit` | none | no |
| Wyjaśnij | selection if any, else note | none | none | no |
| Przepytaj mnie, Streść | note | none | none | no |
| Napisz wzór | none | none (answer as a code card) | none | yes, the formula described in words |
| Free chat | chips as set | `propose_edit`, `replace_note` (after slice 4 also `list_notes`, `read_note`) | chips as set | yes |

An action whose scope needs a note when no note is open is disabled with a hint.

### Request budget

Each request has a character budget: 400 000 for Gemini, Anthropic, and ChatGPT; 100 000 for OpenRouter and custom servers; 24 000 for Ollama. Rust fills it in this order: system prompt and tools, the note or selection, the current message, errors (at most 50), spelling words (at most 200), then history from the newest message back (at most 20 messages). If the note or selection alone does not fit, the request is not sent and the note chip says so, suggesting a selection. Tool arguments over 400 000 characters and more than 20 tool calls in one round are refused back to the model.

### Compile check

A second `Engine` instance (fonts shared) compiles in a check world whose loader allows only: the snapshot as the main file; images (`png`, `jpg`, `jpeg`, `gif`, `svg`, `webp`) the note may already reach; `.typ` files granted to the same recipient under AC-22; and packages already in the cache. Any other file read fails with "access denied". A check gets 10 seconds on its own thread; a late result is dropped and counts as "not checked" on the badge. Diagnostic text sent back to the model is cut to 300 characters each.

### Data model sketch

Nothing new is stored on disk apart from the settings keys above. Everything else is memory or the Credential Manager.

| Thing | Lives in | Fields | Notes |
|---|---|---|---|
| Credential | Credential Manager, service `WYSITyp` | account `ai/openai_compatible/<origin>`, `ai/anthropic`, `ai/chatgpt` (JSON: access token, refresh token, expiry, issued client id) | Never returned to the page |
| Chat | page memory | chat id, title (first user message, cut to 60 chars), messages, archived flag | Gone when the app closes |
| Message | page memory | id, role (`user`, `assistant`), text, context sent (note key, selection range, error count), cards | |
| Card | page memory | kind `code` (code) · kind `edit` (id, snapshot id, tab id, tab epoch, note key, workspace generation, `propose_edit` or `replace_note`, old, new, reason, guessed, origin `panel` or connection id plus reported client name, new error count, state) · kind `consent` and kind `pairing` (id, target, state) | |
| Snapshot | Rust memory | snapshot id, tab id, tab epoch, note key, canonical path, workspace generation, source (LF), baseline diagnostics | Panel: kept for the turn. MCP: kept 30 minutes or until its tab closes, at most 20 per connection |
| Turn | Rust memory | request id, chat id, recipient, cancel flag, snapshot, transcript of the turn (model messages, tool calls with ids, tool results), accepted proposals | Removed when the turn ends |
| Consent grant | Rust memory | recipient, operation, target (canonical path or "list"), workspace generation, `once` or `session` | Cleared on close, workspace change, or MCP disconnect |
| Capability | Rust memory | endpoint origin plus model, `chat_only` | Session only |
| MCP connection | Rust memory | connection id, reported client name, paired flag, protocol version | |

History sent to the provider holds the text of earlier user and assistant messages and a short summary line per earlier card ("proposed an edit, applied"); tool call ids and results stay inside their turn.

### State transitions

Edit card: `pending → applied` (Zastosuj, or arrival in direct mode) · `pending → rejected` (Odrzuć) · `pending → stale` (binding or fragment check fails) · `pending → superseded` (the reply was retried) · `stale → pending` (Odśwież gets a new proposal) · MCP only: `pending → expired` (snapshot dropped). Applied, rejected, superseded, and expired are final.

Turn: `sending → streaming → (tool round: checking → streaming)* → done | stopped | failed`. Proposals that fail their check inside the turn are replaced by the model's retry; at most 2 compile retry rounds and 8 tool rounds per turn. At the cap the turn ends and shows the proposals it has, with their badge.

### API surface (Tauri commands and events)

| Command | Key inputs | Key outputs | Key errors |
|---|---|---|---|
| `ai_status` | none | enabled, provider, model, has_key, chat only flag for the current endpoint and model | none |
| `set_ai_key` | provider, key | nothing | empty key; Credential Manager refused |
| `clear_ai_key` | provider | nothing | none |
| `list_ai_models` | none | model ids | auth, offline |
| `ai_send` | chat id, history, tab id, tab epoch, note key, source (LF), selection (from, to as UTF 16 offsets, text; optional), diagnostics, quick action (optional), included context flags, `Channel<AiEvent>` | request id | gate closed, no key, busy, note outside the gate |
| `ai_cancel` | request id | nothing | unknown id is ignored |
| `ai_consent` | consent id, `allow`, `allow_session`, `deny` | nothing | unknown id is ignored |
| `chatgpt_sign_in` / `chatgpt_sign_out` (slice 6) | none | account label (contract to confirm) | browser closed, state mismatch, timeout after 5 minutes |
| `mcp_pairing` (slice 7) | connection id, `allow` or `deny` | nothing | unknown id is ignored |
| `mcp_snapshot_reply` (slice 7) | snapshot request id, tab id, tab epoch, note key, source, selection, diagnostics, or "no note" | nothing | late reply is ignored |
| `mcp_proposal_result` (slice 7) | proposal id, `applied`, `rejected`, or `stale` | nothing | repeated result is ignored |

`AiEvent` (over the channel): `Text { delta }`, `Edit { card }`, `Consent { id, target }`, `Checking { attempt }`, `ChatOnly`, `Done { reason }`, `Error { kind: auth | rate_limit { retry_after } | offline | local_down | over_budget | server | bad_response, status }`.

App events (slice 7): `ai://snapshot-request` (the page answers within 3 s through `mcp_snapshot_reply`), `ai://mcp-proposal`, `ai://mcp-pairing`.

Panel tools:

| Tool | Arguments | Result to the model |
|---|---|---|
| `propose_edit` | `snapshot_id`, `old` (non empty), `new`, `reason`, `guessed` | `ok`, or not found, or ambiguous |
| `replace_note` | `snapshot_id`, `source`, `reason` | `ok` |
| `list_notes` | none | note keys, or "denied" |
| `read_note` | `path` | source, or "denied", or "not allowed" |

### MCP tools

| Tool | Arguments | Result |
|---|---|---|
| `get_active_note` | none | `snapshot_id`, title, source (LF), selection (`from`, `to`, `text`) or null, diagnostics (`severity`, `message`, `line`, `column`); "no note open" for no tab or a template |
| `check_typst` | `snapshot_id`, `source` | diagnostics from the isolated check world |
| `propose_edit` | `snapshot_id`, `old`, `new`, `reason`, `guessed` | `proposal_id`, `status` |
| `replace_note` | `snapshot_id`, `source`, `reason` | `proposal_id`, `pending` |
| `get_proposal_status` | `proposal_id` | `pending`, `applied`, `rejected`, `stale`, `expired` |
| `list_notes` | none | note keys, after consent |
| `read_note` | `path` | source, after consent |

Pipe protocol: newline delimited JSON; every message carries `"v": 1`; the first message from the sidecar is a hello with its version and the client's reported name. A version mismatch answers every tool with "update the WYSITyp extension".

### Packaging (slice 7)

- `wysityp-mcp.exe` is built from the crate's second binary and bundled through Tauri `externalBin`, so it lands beside `wysityp.exe` in the install folder.
- `wysityp.mcpb` is packed at build time (manifest with server type `binary`, entry point `server/wysityp-mcp.exe`, version equal to the app version, no user config) and bundled as a resource.
- The settings section reads both paths from Tauri's resource and executable paths, and builds `claude mcp add wysityp -- "<path to wysityp-mcp.exe>"` from them.

### Value sourcing

| Action | Value | Source |
|---|---|---|
| `ai_send` | note text | the page buffer as LF text (CodeMirror is the live document, as for `render_note`) |
| `ai_send` | selection | CodeMirror selection, UTF 16 offsets |
| `ai_send` | compile errors | the last `RenderResult.diagnostics` the page holds for that tab |
| `ai_send` | spelling words | `check_spelling` run on the snapshot, minus the personal dictionary |
| `ai_send` | canonical path, root, workspace generation | `AccessGate` resolves the note key, as `render_note` does |
| `ai_send` | tab id and epoch | the tab in `session.svelte.ts` |
| `ai_send` | provider, address, model | settings keys |
| `ai_send` | key or token | Credential Manager, by origin |
| `ai_send` | reply language | `locale` setting |
| `ai_send` | budget | the *Request budget* rule by provider and preset |
| compile check | baseline errors | Rust compiles the snapshot itself in the check world |
| privacy note | destination | preset company name, else the address |
| edit card | client name (MCP) | `clientInfo.name` from MCP `initialize`, shown as reported |
| rate limit message | wait time | `Retry-After` header, else "spróbuj później" |
| model menu | model ids | `GET /models` (OpenAI compatible, ChatGPT), built in list (Anthropic) |
| chat only badge | flag | capability cache by origin and model |
| settings section | sidecar and bundle paths | Tauri resource and executable paths |

### Key invariants

- Typst source stays the truth: the assistant edits the source only, through the editor, like typing.
- Traffic follows the switch matrix; all AI requests pass the gate.
- A secret crosses the page only once, at entry.
- In diff mode nothing changes in a note without a click; direct mode changes only the undoable buffer, and only autosave writes it.
- No note other than the open one is read without a consent click from the same recipient, and the compile check cannot read it either.
- Chats are never written to disk.
- The sidecar never touches the disk; every path goes through `AccessGate` in the app.

### Security model

- **Who sends what**: only the student, by pressing send or a quick action; the chips and the privacy line list what goes.
- **Secrets**: AC-3 and AC-4. Errors are kinds and codes, so a provider echoing the key cannot leak it.
- **Prompt injection** (text in a note that tries to steer the model): no URL tool, no reads without consent, no file reads in the compile check beyond the allowed set, no change without a click (or only in the undoable buffer), and reply links open only on click.
- **Pipe**: current user only, remote clients refused, first instance owned by the app, server process checked by the sidecar, each client paired by a click, client names shown as reported.
- **Privacy**: no telemetry. The privacy note names the destination and says that Gemini's free tier outside the EEA may use prompts for training.

### Failure and edge cases

- Timeouts: connect 15 s; first byte 60 s (120 s on loopback); 60 s between chunks. A stopped turn's worker thread ends at its next read or timeout; its output is dropped.
- Typing while a reply streams: allowed; cards are bound to the snapshot and turn stale when their check fails.
- Switching notes mid reply: the reply finishes; its cards still target their own tab.
- Closing and reopening a note: the epoch changes, so old cards turn stale.
- Two MCP clients: each has its own connection, pairing, grants, and snapshots.

### Configuration required

No environment variables. Per student: an API key (Gemini from Google AI Studio, OpenRouter, or Anthropic), a ChatGPT sign in, or a local Ollama. For the build: the confirmed Sign in with ChatGPT registration (slice 6), and the `.mcpb` packing step plus the `externalBin` entry in `tauri.conf.json` (slice 7).

### Critical test scenarios

- Happy path: a mock OpenAI compatible server streams a reply with a `propose_edit`; the card shows; Zastosuj changes the buffer in one transaction; `Ctrl+Z` restores it. Verifies **AC-9**, **AC-14**, **AC-16**, **AC-17**.
- Gate: with `ai_enabled` false, `ai_send` fails and the mock server sees no request; a source scan proves `ureq` is reached only through the gate. Verifies **AC-2**.
- Secret: after `set_ai_key`, no command result, settings write, or error contains the key, even when the mock server echoes it. Verifies **AC-3**.
- Address: `http://example.com`, `https://user:pw@host`, and a URL with a query are refused; `http://localhost:11434/v1` is accepted; a 302 is not followed. Verifies **AC-4**.
- Exfiltration: a proposal with `#panic(read("other.typ"))` gets "access denied" in the check, and the other note's text never reaches the mock server. Verifies **AC-15**, **AC-22**.
- Compile loop: a proposal that breaks math gets the errors back twice, then shows with a badge. Verifies **AC-15**.
- Stale: the student edits the fragment, or closes and reopens the tab, before applying; the card turns stale. Verifies **AC-17**.
- Apply all: one of three cards is stale; nothing is applied. Verifies **AC-17**.
- Consent: `read_note` waits for the click; Odmów reads nothing; a grant to one provider does not cover an MCP connection. Verifies **AC-22**.
- Pipe: with `mcp_enabled` off the pipe is absent; an unpaired client gets the approval message; with the app closed the sidecar says to open WYSITyp. Verifies **AC-25**, **AC-26**, **AC-29**.

## Build plan

Skateboard: slice 1 is a usable assistant on its own (ask, get answers and code you can insert, with a free model). Each later slice adds one capability and its controls. One slice is one pull request; the first one carries the invariant change.

1. **Settings, secrets, gate, and the OpenAI compatible adapter.** Settings keys with checks (replacing the spec 0010 guard test); `secrets.rs` on `keyring` with a mock; `set_ai_key`, `clear_ai_key`, `ai_status`; `ai/http.rs` on `ureq` (the version `typst-kit` already uses) with no redirects; the gate and its "only path" test; `ai_send` without tools, `ai_cancel`, `list_ai_models`, budget, error kinds, timeouts; tests against a local mock server. Regenerate `src/bindings.ts`. Update `AGENTS.md` and spec 0001 in the same pull request. Satisfies **AC-1** to **AC-4**, **AC-32**.
2. **Panel and conversation.** `AiPanel.svelte` with head, setup state for the OpenAI compatible provider, empty state, quick actions without edit tools, the **+** menu, streaming, safe Markdown and math, code cards, composer with chips, stop, offline and local states, the session chat list; the top bar button, `aiPanel` on `Ctrl+L`, the palette entry, layout state; Settings › Asystent AI with only the controls this slice uses, and the Prywatność row; strings in both languages. Ships together with slice 1. Satisfies **AC-5** to **AC-13**, **AC-31**, **AC-33**.
3. **Edit tools and diff cards.** Snapshots, `propose_edit`, `replace_note`, the isolated compile check with 2 retries, diff cards with binding and apply rules, **Zastosuj wszystkie**, the `ai_apply` control and direct mode, chat only fallback, **Zapytaj** and **Napraw**, spelling words. Satisfies **AC-14** to **AC-21**.
4. **Other notes on request.** `list_notes`, `read_note`, consent cards, grants, check world access for granted notes. Satisfies **AC-22**.
5. **Anthropic provider.** Messages API adapter with streaming, tool use, prompt caching; its provider card. Satisfies **AC-23**.
6. **Sign in with ChatGPT** (conditional, see AC-24). Write the confirmed contract into this spec first, then sign in, refresh, the adapter, plan limit messages, and its provider card. Satisfies **AC-24**.
7. **MCP server.** `mcp_pipe.rs`, the `wysityp-mcp` binary on `rmcp`, pairing, snapshots, proposals with status, MCP prompts, `externalBin`, the `.mcpb` packing step, the MCP switch and buttons. Satisfies **AC-25** to **AC-30**.

## Consequences

**Positive**:
- A free path (Gemini free tier, Ollama) and subscription paths (Claude through MCP, ChatGPT through sign in once confirmed) cover every budget without breaking any provider's terms.
- One set of note tools and one diff card serve the panel and every MCP client.
- The gate and the switch matrix keep the offline promise when the assistant is off.

**Negative / tradeoffs**:
- The offline first promise weakens: the app now has a second network use, opt in. `AGENTS.md`, spec 0001, and the Prywatność copy must say so.
- Three provider adapters to keep working against moving APIs; ChatGPT sign in is new and its slice may never start.
- Free Gemini limits are small and unpublished (one report says about 20 requests a day), so the free path suits a few edits a day, not long chats.
- Claude on a subscription works only through MCP, in another window, without **Zapytaj** or **Napraw** next to the note.
- In direct mode, autosave can write an AI change to disk before the student looks at it.
- A second Typst engine for checks costs memory while the assistant is on.
- `rmcp` brings `tokio` into the dependency graph of the sidecar binary (Tauri already links it).
- Small local models often cannot call tools; they get chat only mode.

**Neutral**:
- Spec 0010's rule that `ai_*` keys are never read is replaced by this spec.
- The crate gains a second binary target; the bundle gains the sidecar and a `.mcpb` file.
- Prompt wording lives in Rust and will need tuning after real use.

## Follow-up

- [ ] Before slice 6, confirm the Sign in with ChatGPT rules for open source native apps and write the contract into AC-24.
- [ ] Before slice 1 ships, recheck the Gemini API terms for the EEA rule on free tier data and update the privacy copy if it changed.
- [ ] Recheck Anthropic's policy before each release: if it ever allows third party apps to use a Claude plan, add it as a fourth provider.
- [ ] Tune the quick action prompts and the Ollama budget after a week of real notes.
- [ ] The newly installed skills (`gemini-api`, `openai-docs`, `mcp-builder`, `build-mcpb`) are not yet listed in `AGENTS.md`; they are area specific, so a nested `src-tauri/src/ai/AGENTS.md` (created with slice 1) is their right home, with a one line pointer from the root. Tauri community skills were found and not installed.

# 0022. AI assistant panel and MCP server: rationale

## Context

WYSITyp is an offline first Windows app for lecture notes kept as plain Typst files (spec 0001). The student wants AI help with the notes they already write: editing and polishing, formatting, checking, fixing mistakes, filling gaps that the context implies, repairing formulas, and reorganising. The approved design (`design/prototype/HANDOFF.md`, section 11) already draws an assistant panel. The scope had it deferred ("AI drafting, explaining and rewriting"), and spec 0010 even guards that no `ai_*` setting is read.

The forces are mostly outside the codebase. The student is a university student with little money for per token billing, but may already pay for a chat subscription. Subscription plans and API billing are separate products at every provider, and each provider has its own rules on whether a third party app may draw on a plan. Free API tiers exist but have small, unpublished limits and, outside the EEA, may use prompts for training. Notes are personal, so privacy matters.

Inside the codebase, the invariants constrain any design: Typst source is the truth, the page never touches disk, Rust checks every path through `AccessGate`, all settings live in one JSON file written by Rust, and the only network use so far is the gated Typst package download. Any assistant adds a second network use and a secret (a key or token) that must not land in that JSON file or in the webview.

Not deciding leaves the drawn panel unbuilt and pushes the student to copy notes into a browser chat by hand, which loses the diff and undo safety and the compile check.

## Options considered

### Option 1: In app panel signed in with a Claude subscription

The panel would log in with the student's Claude Pro or Max account (the OAuth flow Claude Code uses) and send requests on the plan.

**Pros**:
- Best model quality the student already pays for, inside the note window.

**Cons**:
- Not allowed. Since January 2026 Anthropic blocks plan tokens in third party apps on its servers, and its terms say plan logins are for Claude Code and Claude.ai only; developers may not offer Claude.ai login unless Anthropic approved them first. Doing it anyway risks the student's account.
- The variant of starting the student's installed `claude` program in the background works technically, but sits in exactly the area Anthropic keeps narrowing, and ties the app to a CLI's output format.

### Option 2: In app panel on free API tiers only

The panel would use free keys (Gemini 4 Hydrogen and the Flash models through Google AI Studio, free models on OpenRouter) or a local Ollama.

**Pros**:
- Costs nothing; a local model is fully offline and private.
- One OpenAI compatible adapter covers Gemini, OpenRouter, Ollama, and most other servers.

**Cons**:
- Small limits: Google publishes none for Hydrogen and one report says about 20 requests a day; enough for a few edits, not a conversation.
- Outside the EEA, free tier prompts may be read by people and used for training (in the EEA the paid data rules cover the free quota too, per the 2025 terms; to recheck).
- Free and local models are weaker at Typst and at tool calls.

### Option 3: Own MCP server driven from the Claude app

WYSITyp would expose its note tools over MCP; the student works in Claude Desktop on their plan.

**Pros**:
- Fully within Anthropic's terms: the AI runs in Anthropic's own app on the plan.
- Least UI to build (no chat, no streaming, no keys); works with every MCP client (Claude Code, Codex, Gemini CLI).
- Claude Desktop on Windows supports local stdio servers and one click `.mcpb` bundles.

**Cons**:
- The AI lives in another window: no **Zapytaj** on a selection, no **Napraw** on an error box, and switching windows for every request.
- Needs a link between the client's process and the running app (a named pipe), and an answer for when the app is closed.
- Only useful to students who have Claude Desktop or another MCP client.

### Option 4: Shared note tools, an in app panel first, an MCP server second (chosen)

Rust owns one set of note tools (snapshot, edit proposals, compile check, consent gated reads). The panel uses them through provider adapters: OpenAI compatible first, then Anthropic with a key, then Sign in with ChatGPT, which OpenAI opened to third party apps at DevDay on 29 September 2026 and offers self serve to open source apps. The MCP sidecar later exposes the same tools to Claude Desktop and other clients, and its proposals land in the same panel cards.

**Pros**:
- Every budget gets a legal path: free (Gemini, Ollama), ChatGPT plan inside the app, Claude plan through MCP, pay per token with Anthropic.
- The approved design gets built, with its in place entry points.
- The tools and cards are written once and reused by the MCP layer.

**Cons**:
- The most work of the four, and three provider APIs to keep current.
- Claude on a plan still means another window.
- ChatGPT sign in is new; its rules may move.

## Rationale

The student's real job is editing notes safely, which needs the diff, the undo, the compile check, and entry points next to the text. Only an in app panel gives that, so Option 3 alone falls short of the goal even though it is the cheapest build. Option 1 would give the best experience but breaks Anthropic's terms and puts the student's account at risk, so it is out; the background `claude` trick is rejected for the same reason. Option 2 alone works and costs nothing, but its limits are too small for daily use and it leaves the student's existing subscription unused.

Option 4 takes the parts of each that hold up. The engineer chose panel first, which matches the approved design and the skateboard approach: slice 1 (OpenAI compatible, no tools) is already a usable assistant with a free key or a local model, and needs no OAuth or partner registration. Edits come as exact fragment tools rather than whole note rewrites or text patches, because small free models break patch formats and whole rewrites waste the small free quotas on long notes; the snapshot compile check with two retries matters most for formulas, which is one of the student's main goals. Apply mode is a setting because the engineer asked for it, with diff as the default so the design rule "nothing changes without a click" holds unless the student opts out, and even direct mode only edits the undoable buffer.

On the stack, `ureq` on a worker thread is reused from `typst-kit` rather than adding `reqwest`, so the binary gains no new HTTP or TLS stack (runner up: `reqwest`, nicer streaming, bigger build). `keyring` wraps the Credential Manager with tested code (runner up: direct `windows` crate calls, no new dependency but more unsafe code). The MCP layer is a stdio sidecar plus a named pipe because Claude Desktop reaches custom remote connectors through Anthropic's cloud and cannot see a localhost HTTP server; `rmcp` is the official Rust SDK and keeps up with the protocol (runner up: a hand rolled JSON RPC loop).

## RECOMMEND decisions made in this spec

| Decision | Pick | Why | Runner up |
|---|---|---|---|
| Where chat history lives | page memory, at most 20 earlier messages sent per turn, archived chats in a session list | the design says memory only; Rust stays stateless per turn | Rust side history |
| Retry and tool round caps | 2 compile retries, 8 tool rounds, 20 tool calls per round | bounds cost on free quotas | unbounded until the model stops |
| Request size | a character budget per provider (400 000, 100 000 for OpenRouter and custom, 24 000 for Ollama), history trimmed from the oldest | fits each model's context without a tokenizer per model | token counting per model |
| Key scope for OpenAI compatible | one key per origin (scheme, host, port) | Gemini and OpenRouter keys coexist, and a changed address never receives another server's key | one key for the provider |
| Where prompts live | Rust, English, reply in `locale` | model input, not UI text; one place to tune | message files |
| Consent memory | per recipient, operation, target, and workspace generation; `once` or `session` | a grant to one provider never covers another provider or an MCP client | per chat |
| Compile check | a separate engine whose loader sees only the snapshot, its images, granted notes, and cached packages | a proposal could otherwise read any file through Typst `read()` and leak it in an error | the existing engine with a path filter |
| Edit binding | tab id, tab epoch, note key, workspace generation, plus an exact fragment match | survives typing and note switches, turns stale on reopen | note path only |
| MCP tool answer | immediate proposal id and `pending`, then `get_proposal_status` | no client timeout while the student decides, and "applied" is only reported once true | block until the click |
| MCP client trust | pairing click per client per app session, client name shown as reported | the pipe proves the Windows user, not which program connects | trust any local client |
| Reply rendering | safe Markdown subset, no HTML or images, links on click only | model text is untrusted and may come from a note's prompt injection | plain text only |
| Sidecar packaging | second binary in the same crate, bundled through `externalBin` and packed into `.mcpb` | keeps the one crate rule in `AGENTS.md` | separate crate |
| Timeouts | 15 s connect, 60 s first byte (120 s loopback), 60 s idle | local models are slow to start | one global timeout |

## Changes after the cross check

A review by another model family (Codex) found gaps in the first draft. The engineer accepted the proposed fixes, now in `index.md`:

- The compile check could read other notes through Typst `read()` without consent; it now runs in an isolated check world.
- `replace_note` had no stale check, and edits were bound only to a path; cards now carry tab id, epoch, and workspace generation, and `replace_note` needs the buffer to equal its snapshot.
- Network rules were tightened: no credentials or query in the address, no redirects, keys bound to one origin, errors as kinds and codes, and a switch matrix that says what each switch controls.
- MCP gained a pairing click, schemas for every tool, proposal ids with a status tool, packaging details, and a single instance rule for the pipe.
- Consent grants are scoped per recipient; the note list reuses `list_notes`; the size cap is checked while reading.
- **Zastosuj wszystkie** is all or nothing; new errors are matched by message and mapped line; LF text is compared and the save keeps CRLF; direct mode's autosave effect is stated.
- Cancellation, a 10 s check limit, a request budget, and argument caps were added; per action scope and tools are in one table; one request runs at a time; each failure has a recovery action; controls arrive with their slice; the ChatGPT slice is conditional on its confirmed contract.

## Landscape notes (checked 2026-12-09)

- Anthropic: plan OAuth tokens are for Claude Code and Claude.ai only; third party apps may not offer Claude.ai login without prior approval; server side blocks since January 2026; the Agent SDK must use API keys. Some reports say the wording softened later; not confirmed on Anthropic's pages.
- OpenAI: Sign in with ChatGPT lets Plus and Pro plans pay for use in third party apps (scope `chatgpt.tokens.use.direct`), with weekly caps per app and no automatic switch to paid usage. Open source apps register self serve through a dynamic client registration; commercial apps go through an interest form.
- Google: Gemini 4 Hydrogen (launched 12 November 2026) is the only Gemini 4 model with a free tier; free limits are shown per project in AI Studio, not published. Flash and Flash Lite models are also free. The OpenAI compatible endpoint is `https://generativelanguage.googleapis.com/v1beta/openai/`.
- Claude Desktop: runs local stdio MCP servers on Windows and installs `.mcpb` bundles (formerly `.dxt`) with one click; the directory no longer takes `.mcpb` submissions, which does not affect a file the app opens itself.

## References

**Project sources**:
- `AGENTS.md`: invariants (offline first, `AccessGate`, settings in one file written by Rust, one crate).
- Spec 0001 (stack and network rule), spec 0010 (settings keys and the `ai_*` guard this spec replaces), spec 0006 (session state).
- `design/prototype/HANDOFF.md` sections 11, 13, and 14 (panel design, deferral, invariants the design touches).
- `src-tauri/src/packages.rs` (the gate pattern), `src-tauri/src/commands.rs` `render_note` (snapshot compile reuse).

**Practices & standards**:
- Least privilege for tools (consent gated reads, no URL tool).
- OAuth 2.0 for native apps with PKCE and a loopback redirect.
- Human in the loop for AI edits (proposals as diffs, undo as one transaction).

**Links** (found in the 2026-12-09 web check):
- Anthropic clarifies ban on third party tool access to Claude: https://www.theregister.com/software/2026/02/20/anthropic-clarifies-ban-on-third-party-tool-access-to-claude/5014546
- Sign in with ChatGPT (developer docs): https://developers.openai.com/siwc
- Sign in with ChatGPT, registration and sign in for open source apps: https://developers.openai.com/siwc/token-sharing-open-source/sign-in
- Integrating Sign in with ChatGPT in an open source app: https://developers.openai.com/cookbook/articles/sign-in-with-chatgpt
- Gemini API rate limits: https://ai.google.dev/gemini-api/docs/rate-limits
- Gemini API additional terms (archive): https://ai.google.dev/gemini-api/terms-archive/terms_10_07_25
- Is the Gemini 4 API free? Only Hydrogen has a free tier: https://ofox.ai/blog/gemini-4-free-api-tier/
- Getting started with local MCP servers on Claude Desktop: https://support.claude.com/en/articles/10949351-getting-started-with-local-mcp-servers-on-claude-desktop
- MCP Bundles (`.mcpb`): https://github.com/modelcontextprotocol/mcpb

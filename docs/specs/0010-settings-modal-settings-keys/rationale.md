# 0010. Settings modal and settings keys: rationale

## Context

The app has a small appearance dialog with four settings. The approved design (`design/prototype/HANDOFF.md`, sections 10, 12, and 18) asks for a large settings modal with about forty keys, a shortcut editor, and a live preview. Many of those keys control behaviour that does not exist yet (preview tabs, the floating panel style, spell check, the compact toolbar).

Three rules from `AGENTS.md` and spec 0001 shape the work. The settings live in one JSON file that Rust owns. A missing or illegal value stays on disk and reads as the default. The page never touches disk. The feature must also avoid dead controls, keep the AI assistant out, and keep the offline first promise.

The product owner was not available, so open questions were settled with the default closest to the prototype and the handoff, and recorded.

## Options considered

### Option 1: One generic setter taking a key name and a JSON value

`set_setting(key: string, value: Value)`, with a validation table in Rust.

**Pros**:
- The smallest command surface. A new key is one table row.

**Cons**:
- The bindings carry no types, so the page can send a wrong type and only find out at run time.
- Keys that need Rust to act (drafts folder, shortcuts, package cache) still need their own commands.

### Option 2: One typed setter for simple keys, plus dedicated commands where Rust acts

`set_setting(change: SettingChange)`, a tagged enum with a typed value per key, plus `set_keys`, `choose_drafts_dir`, `read_settings_file`, `list_packages`, and `clear_package_cache`.

**Pros**:
- `tauri-specta` generates exact page types, so a wrong type fails the type check.
- Rust still checks ranges and steps, so the file rule holds whatever the page sends.

**Cons**:
- Every new key adds an enum variant and regenerated bindings.

### Option 3: One setter per key

`set_accent`, `set_ui_size`, and so on, like the existing `set_theme`.

**Pros**:
- Matches the existing commands exactly.

**Cons**:
- About thirty near identical commands to register, test, and keep in sync.

## Rationale

Option 2 keeps the type safety the project already gets from `tauri-specta` without thirty copies of the same command. The existing per key setters from spec 0004 stay, so nothing that works today changes.

For the many keys whose behaviour arrives later, storing and validating them now while hiding their controls meets both the handoff (every key lands) and the no dead controls rule. A later slice then adds only a control and a behaviour.

The drafts folder defaults to the current app data folder, and drafts move when it changes, because a new default or a change that left files behind would strand drafts outside every folder the access gate allows. The shortcut defaults avoid `Ctrl+Alt` with Polish AltGr letters, since the app is Polish first and those chords type letters on a Polish keyboard.

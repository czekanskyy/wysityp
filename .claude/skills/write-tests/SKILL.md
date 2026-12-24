---
name: write-tests
description: Writes and fixes this project's tests the way its runners expect, so each test proves a guarantee and fails when the code breaks. Use when adding or changing tests.
---

# Write tests in this project

The tier rule and the red-first order come from `/superflow:build` and `/superflow:fix`; this skill
holds how tests look here. The runner sections below are the ones this project uses.

## Rules for every test

- The name states the guarantee: "rejects an empty name", not "test validate".
- Expected values are literals worked out by hand, never computed by the code under test or copied
  from its output.
- Test what you were about to explain in a comment: the edge the code handles on purpose.
- Empty and whitespace-only inputs, the boundary values and the error path each get a case where
  the code treats them specially.
- Assert by shape (keys, types, a pattern) when the exact output is not ours (a timestamp, an id, a
  third-party message); assert exactly what is ours.
- Break the code on purpose once per new test (a wrong constant, the other branch, a missing call,
  an empty return): the test must fail, and the PR names the break it catches.
- When something cannot be tested here (no seam, a timing you cannot control), say so in the PR and
  name the closest check you ran; never write a test that cannot fail.
- Tests never reach the network, a shared database or production; they write only to temporary
  folders they create and remove.

## Runners

### Vitest

- Files are `src/**/*.test.ts`, next to the code; a test outside `src/` is not picked up. Run with
  `bun run test` (`vitest run`, never watch mode in the gate).
- Tests run on plain node. A component test starts with `// @vitest-environment jsdom`; its helpers
  are in `src/lib/ui/testSupport.svelte.ts`.
- `expect(value).toBe(literal)` for primitives, `toEqual` for objects, `toMatchObject` or
  `expect.any(String)` for output that is not ours; `await expect(promise).rejects.toThrow(...)`.
- Mocks only at the boundary (the Tauri commands, clock, file system): `vi.mock` for a module,
  `vi.useFakeTimers()` for time, restored in `afterEach` (`vi.useRealTimers()`, `vi.restoreAllMocks()`).
- Docs: https://vitest.dev/guide/

### cargo test

- Unit tests in `#[cfg(test)] mod tests` next to the code; integration tests in `src-tauri/tests/`
  through the public API; examples in doc comments run as doctests.
- `assert_eq!(actual, literal)` with a message when the reason is not obvious;
  `#[should_panic(expected = "...")]` only for a documented panic, else test the `Err` value.
- Temporary files through the `tempfile` crate (a dev dependency).
- Run with `bun run rust:test`; the gate adds `--locked`.
- Docs: https://doc.rust-lang.org/book/ch11-00-testing.html

# Agents

Open work and its order are the issues in `/home/gwn/proj/libretto/issues`: every open item is an issue there, and its
`blocked_by` says what comes first. Read `docs/code.md` for what is built, and `decisions.md` for what the author
decided. The short of it:

- Commit on `main` in this folder unless a piece of work has a reason for a branch of its own; never push.
- One step at a time: do it, show it, commit it, and wait. Bring a pick and a runner-up where the author decides.
- Tests wait: write, run, change or delete none until the author says so. Do not remind the author of them.
- Everything in English, and nothing about the author in any file.
- The spec must stay current with what travels: Vili uses the protocol.

# Issue tracking

When asked to work on an issue, see issues/

## The author's rules

These come from the author's own instructions, which a fresh agent does not see elsewhere. Follow them.

- **Language:** everything in English: replies, code, comments, commit messages, docs. Nothing about the author (no
  name, no personal detail) in any file.
- **Tests wait entirely.** Do not write, update, run or delete any test until the author says so: they are designed at
  the very end of this round. Do not remind the author of them. When tests are taken up, no test is committed without the author's explicit yes in chat, given on a case
  that answers, specifically and briefly: what (each test by file and name, and how many); why (what it guards, the
  bug it would catch); fold (which existing tests cover it, and why it cannot be a case in one of them); level (why
  the cheapest level that catches it); cost (setup, I/O, timers, processes, said qualitatively); coupling (through the
  public interface, what it mocks); determinism (no sleeps, real clocks, randomness, order dependence); strength (what
  assertion fails, specific enough not to pass by accident); overlap with tooling (types, linter); net count (added
  against removed); weakening (why any changed or removed assertion is intended); scope (the narrowest command that
  runs it). A weak answer means fixing the test or dropping it, not padding the answer.
- **API:** minimal and elegant; no hidden defaults: what draws or carries something is always named. Backward
  compatibility is not a concern: make it as clean as it can be.
- **Examples:** JavaScript (a typed `.ts` twin only where types are the point), no comments beyond a header, within 80
  columns, in the author's `const` chains (see `examples/counter/app.ts`). Every server takes `PORT` with a default,
  prints where it listens, and fails visibly. No argument parsing.
- **The command's help** (`libretto help`) is wrapped at 66 columns, short, and documents everything.
- **Verify before claiming;** say plainly what was not verified. Stop every server you start, by its process ID; never
  `pkill` a pattern that can match the author's processes or your own shell.
- **Commit after each piece of work.** Never commit the author's own uncommitted files or experiments.
- **Decisions** are recorded in `decisions.md`, numbered (the latest is 50). A decision the author makes that
  reverses or settles one goes there.
- **Website copy:** The author has the site updated directly, with no review of the copy first.

## Things learned the hard way

- **`terminal/text.ts` uses non-breaking spaces** inside commands, so that a command is never broken when a line is
  wrapped; an edit that matches that code must keep them.
- **The terminal session splits a page into blocks at empty lines** to print only what changed: a presenter that wants
  a blank-looking line inside one block writes a single space. A block is named by its first line's key, or by its
  command where it starts with `/`.
- **Testing a terminal:** pipe lines in for a script; for a real terminal use `script -qfc "<command>" /dev/null` and
  feed it keys with pauses.
- **Testing the web presenter:** start the example server in the background, open it in a browser, and stop it by its
  process ID afterwards.
- **curl's `--retry` repeats a request answered 500,** which looks like a hang or a repeated answer.
- **A Unix socket's path** must be short (about 108 bytes on Linux): use a relative path from a short folder.
- **The showcase uses esbuild** to bundle the React entry points. pnpm may report its build script as skipped.
  Do not approve build scripts without the author.

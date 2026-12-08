# better-claude-desktop

A Claude Code mod for the Claude desktop app. It holds small changes to how the app works.

## Notes from child sessions

When a session that you started from another session (or a fork) ends a turn, the app sends the parent session a note with the child's report, cut to its first 400 characters. If the parent is idle, the app wakes it with that note, and the parent spends a turn on it. Otherwise the note goes before your next prompt.

This mod answers the wake-ups itself, without the model, keeps the notes, and keeps the child's work in the child session:

- Its `prompt.submit` hook removes the app's `<side-sessions-event>` block. If the prompt then holds only `<system-reminder>` blocks, it is a wake-up: the notes go in, and the mod answers that turn.
- Its `turn.step` hook answers the wake-up's turn with one line for each child session's turn, for example `Child task: finished a turn.`, or `Noted.` when no note is on a turn. No model request is sent.
- The notes stay in the session history, and the notes before your own prompt stay too. When you go on in the parent session, it knows how its child sessions got on.
- It removes a note whose whole report is "Prompt dropped by a hook: ...". Such a note comes from a child session that runs an older version of this mod, and it holds nothing.
- After the last note on a child session's turn, it adds one `<system-reminder>`: while a child session is not archived, it owns the work in its report (findings, fixes, branch, pull request). The parent session uses the report as context and folds the child's changes into its later advice. It does not offer that work in its answers, buttons or task cards, and the suggested next prompt (Tab) does not either. It does that work only when you ask for it in the parent session.
- A child session asks you its own questions: on a card, in its answer or in its next-step box. The mod adds a section to the system prompt of every session: you answer such a question in the child session, and the parent session does not ask it again. The parent does not ask it as "Needs your decision", in its next-step box, in buttons or in task cards, and it does not repeat the options or give its own recommendation. It may say in one line that the child session waits for you, with a link. The rule holds also when the parent learns of the question without a note, for example from the child's report file or its state. Exception: when the child session is archived and its question is still open, the parent asks it.
- It clears the unread dot that the app puts in the sidebar after the wake-up's turn. A dot from before the wake-up stays: you have not read the turn before it. The mod uses the app's MCP servers `ccd_sidebar` and `ccd_session_mgmt` for this.

It does not touch the linked-session list, the "archived" and "stopped" notices, or explicit `SendMessage` reports from a child session.

Limits:

- The session shows each wake-up as a message row, with the mod's answer under it.
- The wake-up's turn runs the turn-end (Stop) hooks of your settings.
- In a child session that started sessions of its own, the mod's answer is that turn's report: the app sends it to the parent session as a note.
- While a turn runs, the app reports the session as working, also when it has a dot. So at a wake-up the mod marks the session read, and the app's answer tells whether it had a dot. After the wake-up's turn, the mod puts that dot back.
- The mod knows the app's answer only by its English text (`Marked the session read.`, `The session was already read.`). If the app changes this text, the mod leaves the dot alone.
- After the wake-up's turn, the mod checks the session's state 4 times a second for 5 seconds, and clears the dot when it appears. The dot can show for a moment. A dot that the app sets later stays.
- The rule for child questions is an instruction to the model, not a filter. Like any change to the system prompt, it takes effect in an open session at its next model request, and that request does not use the prompt cache once.
- The child-scope reminder is an instruction to the model, not a filter. The engine makes the suggested next prompt with its own model call on the session history, so the reminder steers that suggestion but cannot block it.

## Install

```sh
claude plugin marketplace add Gems/better-claude-desktop
claude plugin install better-claude-desktop@better-claude-desktop
```

After you install it, start new sessions: a session that is already open does not load it.

To pull a new version by hand:

```sh
claude plugin marketplace update better-claude-desktop
claude plugin update better-claude-desktop@better-claude-desktop
```

## Tested versions

Mods are an early-access API of Claude Code. The mod was tested on Claude Code 2.1.331 (the desktop app's engine) and 2.1.323 (the terminal CLI).

## Tests

From the repository root:

```sh
claude plugin test .
```

## License

The project uses the MIT license. See [LICENSE](LICENSE).

# better-claude-desktop

A Claude Code mod for the Claude desktop app. It holds small changes to how the app works.

## Notes from child sessions

When a session that you started from another session (or a fork) ends a turn, the app sends the parent session a note with the child's report, cut to its first 400 characters. If the parent is idle, the app wakes it with that note, and the parent spends a turn on it. Otherwise the note goes before your next prompt.

This mod answers the wake-ups itself, without the model, keeps the notes, and keeps the child's work in the child session:

- Its `prompt.submit` hook removes the app's `<side-sessions-event>` block. If the prompt then holds only `<system-reminder>` blocks, it is a wake-up: the notes go in, and the mod answers that turn.
- Its `turn.step` hook answers the wake-up's turn with no text, so the session gets no new row. No model request is sent.
- After a step with no text, the engine adds a note that asks the model to continue, and starts one more step. The mod answers that step with no text too. Its `session.append` hook replaces the note's text with a short reminder: the notes need no answer.
- The notes stay in the session history, and the notes before your own prompt stay too. When you go on in the parent session, it knows how its child sessions got on.
- It removes a note whose whole report is "Prompt dropped by a hook: ...". Such a note comes from a child session that runs an older version of this mod, and it holds nothing.
- After the last note on a child session's turn, it adds one `<system-reminder>`: while a child session is not archived, it owns the work in its report (findings, fixes, branch, pull request). The parent session uses the report as context and folds the child's changes into its later advice. It does not offer that work in its answers, buttons or task cards, and the suggested next prompt (Tab) does not either. It does that work only when you ask for it in the parent session.
- The same reminder says that a question of such a child session stays in that session: the parent session does not ask it. The reminder comes only with a note. A parent session can also learn of the question without a note, for example from the child's report file or its state. For that case, put the rule in your `CLAUDE.md`. A mod cannot add it to the system prompt where the built-in plugin `cc-plugin-sec-default` is on: that plugin passes the event `prompt.compose` past the hooks of user mods.
- It clears the unread dot that the app puts in the sidebar after the wake-up's turn. A dot from before the wake-up stays: you have not read the turn before it. The mod uses the app's MCP servers `ccd_sidebar` and `ccd_session_mgmt` for this.

It does not touch the linked-session list, the "archived" and "stopped" notices, or explicit `SendMessage` reports from a child session.

Limits:

- The app does not show the wake-up's prompt: it holds only reminder blocks.
- The wake-up's turn runs the turn-end (Stop) hooks of your settings.
- In a child session that started sessions of its own, the wake-up's turn has no text. So that turn gives no report to the parent session's note.
- The mod finds the engine's note by its English text (`[Your previous response had no visible output.`). If the engine changes this text, the note stays in the history as it is.
- While a turn runs, the app reports the session as working, also when it has a dot. So at a wake-up the mod marks the session read, and the app's answer tells whether it had a dot. After the wake-up's turn, the mod puts that dot back.
- The mod knows the app's answer only by its English text (`Marked the session read.`, `The session was already read.`). If the app changes this text, the mod leaves the dot alone.
- After the wake-up's turn, the mod checks the session's state 4 times a second for 5 seconds, and clears the dot when it appears. The dot can show for a moment. A dot that the app sets later stays.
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

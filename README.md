# Marginalia

A Socratic margin-note and argument mapper for Plato's Republic, Book I. Read the
exchange between Socrates and Thrasymachus on the left. Turn passages into index
cards on the desk on the right, tag them, and connect them with arrows. Then ask
Socrates to challenge the board.

Built with React, TypeScript and ui-sdk.

## Run it

```bash
bun install
bun run dev
```

| Command             | What it does                     |
| ------------------- | -------------------------------- |
| `bun run dev`       | Starts the app on Vite           |
| `bun run test`      | Runs the Vitest suite            |
| `bun run typecheck` | Runs `tsc -b`                    |
| `bun run lint`      | Runs oxlint                      |
| `bun run build`     | Typechecks and builds to `dist/` |

## Using it

Select words in the reader. A slip opens with two ways to make a card:

- Press **Make card**, or Ctrl+Enter (Cmd+Enter on a Mac).
- Drag the **Drag to board** grip onto the desk to put the card where you drop it.

Drag a card to move it. Drag from the brass grommet on a card's right edge to
another card to draw an arrow. The **Arrow ink** switch picks whether a new
arrow supports, contradicts or implies. Click an arrow's label to change or
remove it.

**Challenge my board** sends Socrates to the desk. He finds the claim with the
least support, pulls a counter-quote from the text, files it as a new card,
draws a red contradicts arrow to that claim, and pins his question in the
margin. The reader scrolls to the passage he quotes. One Undo takes back his
whole move.

### Keys on a card

| Key              | Action                                              |
| ---------------- | --------------------------------------------------- |
| Arrows           | Next card on the desk, by position                  |
| Alt + Arrows     | Slide the card (add Shift for a bigger step)        |
| `]` / `[`        | Follow an arrow forward or back                     |
| `C`              | Draw an arrow: Arrows pick the target, Enter draws  |
| `T`              | Change the tag                                      |
| Space            | Add to or take out of the selection                 |
| Enter            | Card menu: tag, draw an arrow, file, remove         |
| Delete           | Remove the card                                     |
| Ctrl+Z / Ctrl+Shift+Z | Undo and redo, for your moves and Socrates's   |

Arrow labels are buttons too: Tab to them, move between them with the arrow
keys, and press Enter for the arrow menu.

## How it fits together

- `src/domain` holds the board as plain data and one pure `apply(board, command)`
  reducer. Every change, from a person or from the agent, is a command.
- `src/board/primitive.ts` is a ui-sdk primitive. It owns drag, connect, roving
  focus and selection, and exposes its API to agents through `createAgent`.
- `src/board/useHistory.ts` keeps the undo stack. An agent run is grouped into
  one entry.
- `src/agent` holds the two Socrates runners. Both act only through the agent
  bridge, with the same methods the UI calls.

### The live runner

With no key, Socrates is scripted: he picks from verbatim counter-quotes in
`src/agent/counterQuotes.ts`. To let a model choose instead, set a key in
`.env.local`:

```bash
VITE_ANTHROPIC_API_KEY=sk-ant-...
```

The live runner uses the AI SDK's `ToolLoopAgent` with the board's agent tools.
It calls the Anthropic API from the browser, so the key ships in the bundle.
Use it only on your own machine. A card Socrates adds must quote the text
verbatim, or the board rejects it.

## The text

The excerpt is Benjamin Jowett's translation from Project Gutenberg (ebook
1497), Republic Book I from 336b to the end of the book.
`scripts/extract-passages.py` builds `src/domain/passages.json` from it. The
Stephanus numbers in the margin are approximate: they come from a few landmark
passages, not from a numbered edition.

## License

MIT, in `LICENSE`. The Geist fonts are under the SIL Open Font License, in
`src/fonts/GEIST-LICENSE.txt`. Jowett's translation is in the public domain.

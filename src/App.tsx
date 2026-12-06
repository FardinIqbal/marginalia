import { Button } from "@ui-sdk/react/button"
import { createMenuController, Menu, MenuContent, MenuGroupLabel, MenuItem, MenuItemIndicator, MenuRadioGroup, MenuRadioItem, MenuSeparator } from "@ui-sdk/react/menu"
import { Resizable, ResizableHandle, ResizablePanel } from "@ui-sdk/react/resizable"
import { SegmentedControl, SegmentedControlIndicator, SegmentedControlItem } from "@ui-sdk/react/segmented-control"
import { useShortcut, useShortcutHint } from "@ui-sdk/react/shortcuts"
import { Switch, SwitchThumb } from "@ui-sdk/react/switch"
import { Toolbar, ToolbarButton, ToolbarSeparator } from "@ui-sdk/react/toolbar"
import { useEffect, useRef, useState } from "react"
import { agent } from "./agent/bridge"
import { pickRunner } from "./agent/pick"
import type { SocraticRunner } from "./agent/runner"
import { Board, type BoardApi } from "./board/Board"
import { scrollBehavior, useMediaQuery } from "./motion"
import { TAG_LABELS } from "./board/labels"
import { freeSpot } from "./board/geometry"
import { useHistory } from "./board/useHistory"
import { republic } from "./books/republic"
import { apply } from "./domain/apply"
import { indexBook } from "./domain/book"
import { CARD_WIDTH, emptyBoard, RELATIONS, TAGS, type Board as BoardValue, type Relation, type Tag } from "./domain/model"
import { parseBoard } from "./domain/validate"
import { DataToggle } from "./dev/DataToggle"
import { datasetFromUrl, fixture } from "./dev/fixtures"
import { Reader, type Pending } from "./reader/Reader"
import { cueFor, play, setMuted } from "./sound/sound"

const STORAGE = "marginalia:board:v1"
const text = indexBook(republic)
const thesis = text.locate("justice is nothing else than the interest of the stronger")!
const premise = text.locate("the different forms of government make laws democratical, aristocratical, tyrannical, with a view to their several interests")!

const starter = [
  { type: "addCard" as const, card: { quote: text.quoteOf(thesis), span: thesis, x: 520, y: 140 } },
  { type: "addCard" as const, card: { quote: text.quoteOf(premise), span: premise, x: 120, y: 380, tag: "assumption" as const } },
  { type: "connect" as const, from: "c2", to: "c1", relation: "supports" as const },
].reduce(apply, emptyBoard)

function stored(key: string) {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function store(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {
    // Private mode or a full quota: the desk still works, it just isn't saved.
  }
}

const dataset = datasetFromUrl()

function loadBoard(): BoardValue {
  if (dataset !== "demo") return fixture(dataset, text)
  try {
    const saved = stored(STORAGE)
    return (saved && parseBoard(JSON.parse(saved), text)) || starter
  } catch {
    return starter
  }
}

const initial = loadBoard()

export function App() {
  const api = useRef<BoardApi>(null)
  const history = useHistory(initial, api)
  const board = history.board
  const [relation, setRelation] = useState<Relation>("supports")
  const [muted, setMutedState] = useState(() => stored("marginalia:muted") === "1")
  const [activeCard, setActiveCard] = useState<string | null>(null)
  const [runner, setRunner] = useState<SocraticRunner | null>(null)
  const [thinking, setThinking] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  // Holds the question that was folded, so a new question always arrives open.
  const [foldedQuestion, setFoldedQuestion] = useState<string | null>(null)
  const narrow = useMediaQuery("(max-width: 820px)")
  const [cardMenu] = useState(() => createMenuController<{ id: string }>())
  const [edgeMenu] = useState(() => createMenuController<{ id: string }>())
  const undoHint = useShortcutHint("mod+z")
  const redoHint = useShortcutHint("mod+shift+z")

  useEffect(() => {
    pickRunner(agent)
      .then(setRunner)
      .catch((error: unknown) => setNotice(`Socrates could not start: ${error instanceof Error ? error.message : String(error)}`))
  }, [])
  useEffect(() => {
    if (dataset === "demo") store(STORAGE, JSON.stringify(board))
  }, [board])
  useEffect(() => {
    setMuted(muted)
    store("marginalia:muted", muted ? "1" : "0")
  }, [muted])

  const onValueChange: typeof history.onValueChange = (next, details) => {
    if (details.source !== "agent" && busy()) return details.cancel()
    history.onValueChange(next, details)
    const cue = cueFor(details.reason)
    if (cue) play(cue)
  }

  const running = useRef(false)
  const busy = () => {
    if (running.current) setNotice("Socrates is at the desk. Wait for his question.")
    return running.current
  }
  const undo = () => void (busy() || history.undo())
  const redo = () => void (busy() || history.redo())
  useShortcut("mod+z", undo, { description: "Undo" })
  useShortcut("mod+shift+z", redo, { description: "Redo" })

  const boardScroll = () => document.querySelector<HTMLElement>(".board-scroll")

  const makeCard = (pending: Pending) => {
    if (busy()) return
    const scroll = boardScroll()
    const near = { x: (scroll?.scrollLeft ?? 0) + 80, y: (scroll?.scrollTop ?? 0) + 120 }
    const spot = freeSpot(board, near)
    const id = api.current?.addCard({ quote: pending.quote, span: pending.span, ...spot })
    if (id) setActiveCard(id)
  }

  const dropCard = (pending: Pending, clientX: number, clientY: number) => {
    if (busy()) return false
    const rect = boardScroll()?.getBoundingClientRect()
    if (!rect || clientX < rect.left || clientX > rect.right || clientY < rect.top || clientY > rect.bottom) return false
    const at = api.current!.toSurface(clientX, clientY)
    const id = api.current!.addCard({ quote: pending.quote, span: pending.span, x: Math.max(0, at.x - CARD_WIDTH / 2), y: Math.max(0, at.y - 24) })
    if (id) setActiveCard(id)
    return Boolean(id)
  }

  const groupSelected = () => {
    const ids = api.current?.selected() ?? []
    if (ids.length < 2) {
      setNotice("Select two or more cards first: shift-click them, or press Space on each.")
      return
    }
    api.current?.group(ids, `Folder ${Object.keys(board.groups).length + 1}`)
    api.current?.clearSelection()
  }

  const ungroupFocused = (id: string | null) => {
    const groupId = id ? board.cards[id]?.groupId : null
    if (groupId) api.current?.ungroup(groupId)
  }

  const challenge = async () => {
    if (!runner || running.current) return
    play("stamp")
    running.current = true
    setThinking(true)
    setNotice(null)
    try {
      const report = await history.asAgentRun(() => runner.challenge())
      setActiveCard(report.cardId)
      requestAnimationFrame(() =>
        document.querySelector(`[data-card="${report.targetId}"]`)?.scrollIntoView({ block: "nearest", inline: "nearest", behavior: scrollBehavior() }),
      )
    } catch (error) {
      setNotice(error instanceof Error ? error.message : String(error))
    } finally {
      running.current = false
      setThinking(false)
    }
  }

  const tension = board.tension
  const target = tension ? board.cards[tension.targetId] : null
  const folded = tension !== null && foldedQuestion === tension.question

  return (
    <div className="desk">
      <header className="rail">
        <div className="nameplate">
          <span className="nameplate-title">Marginalia</span>
          <span className="nameplate-sub">A Socratic card catalog</span>
        </div>

        <Toolbar aria-label="Desk keys" className="keys" disabled={thinking}>
          <ToolbarButton className="key" onClick={undo} disabled={!history.canUndo} aria-keyshortcuts={undoHint.ariaKeyshortcuts} onPointerDown={() => play("click")}>
            Undo <kbd aria-hidden="true">{undoHint.text}</kbd>
          </ToolbarButton>
          <ToolbarButton className="key" onClick={redo} disabled={!history.canRedo} aria-keyshortcuts={redoHint.ariaKeyshortcuts} onPointerDown={() => play("click")}>
            Redo <kbd aria-hidden="true">{redoHint.text}</kbd>
          </ToolbarButton>
          <ToolbarSeparator className="key-gap" />
          <ToolbarButton className="key" onClick={groupSelected} onPointerDown={() => play("click")}>
            File in folder
          </ToolbarButton>
          <ToolbarButton
            className="key"
            data-agent-confirm="Clears every card, arrow and folder from the desk"
            onPointerDown={() => play("click")}
            onClick={() => {
              api.current?.restore(emptyBoard, "clear")
              setNotice(null)
            }}
          >
            Clear desk
          </ToolbarButton>
        </Toolbar>

        <div className="ink-well">
          <span className="ink-label" id="ink-label">
            Arrow ink
          </span>
          <SegmentedControl aria-labelledby="ink-label" value={relation} onValueChange={(value) => { setRelation(value as Relation); play("click") }} className="ink-switch">
            <SegmentedControlIndicator className="ink-indicator" />
            {RELATIONS.map((kind) => (
              <SegmentedControlItem key={kind} value={kind} className="ink-option" data-relation={kind}>
                {kind}
              </SegmentedControlItem>
            ))}
          </SegmentedControl>
        </div>

        <div className="socrates-bay">
          {/* The run is not returned: an agent's press would wait on it while the run's own agent.act waits behind that press. */}
          <Button className="key key-challenge" onClick={() => void challenge()} onPointerDown={() => play("click")} disabled={!runner || thinking} aria-busy={thinking || undefined}>
            <span className="key-swap">
              <span data-visible={!thinking || undefined} aria-hidden={thinking || undefined}>Challenge my board</span>
              <span data-visible={thinking || undefined} aria-hidden={!thinking || undefined}>Socrates is reading…</span>
            </span>
          </Button>
          <span className="runner-plate" title={runner?.name === "live" ? "Claude Opus 5.5 through the AI SDK" : "Deterministic counter-quotes, no API key"}>
            {runner?.name === "live" ? "Live Socrates" : "Scripted Socrates"}
          </span>
        </div>

        <label className="lever">
          <span className="lever-label">Sound</span>
          <Switch checked={!muted} onCheckedChange={(on) => setMutedState(!on)} className="lever-switch">
            <SwitchThumb className="lever-thumb" />
          </Switch>
        </label>
      </header>

      <Resizable className="workbench" orientation={narrow ? "vertical" : "horizontal"}>
        <ResizablePanel defaultSize={42} minSize={24} className="pane pane-reader">
          <Reader
            board={board}
            text={text}
            activeCard={activeCard}
            onMakeCard={makeCard}
            onDropCard={dropCard}
            onMarkPress={(id) => {
              setActiveCard(id)
              api.current?.focusCard(id)
            }}
            onClick={() => setNotice(null)}
          />
        </ResizablePanel>
        <ResizableHandle aria-label="Resize the reader and the board" className="splitter" />
        <ResizablePanel minSize={30} className="pane pane-board" aria-busy={thinking || undefined}>
          <Board
            aria-label="Argument board"
            className="board"
            apiRef={api}
            board={board}
            text={text}
            defaultValue={initial}
            onValueChange={onValueChange}
            relation={relation}
            onCardFocus={setActiveCard}
            onCardMenu={(id, el) => void cardMenu.open({ payload: { id }, anchor: el })}
            onEdgeMenu={(id, el) => void edgeMenu.open({ payload: { id }, anchor: el })}
          />

          {tension && target && (
            <aside className="margin-slip" aria-label="Socrates asks" data-folded={folded || undefined}>
              <div className="slip-head">
                <p className="slip-from">Socrates, against card {target.id}</p>
                <Button
                  className="slip-fold"
                  aria-expanded={!folded}
                  aria-controls="slip-body"
                  onClick={() => setFoldedQuestion(folded ? null : tension.question)}
                >
                  {folded ? "Unfold" : "Fold"}
                </Button>
              </div>
              <div id="slip-body" hidden={folded}>
                <p className="slip-question">{tension.question}</p>
                {target.tag === "refuted" && <p className="slip-from">Conceded. Card {target.id} is marked refuted.</p>}
                <div className="slip-buttons">
                  {target.tag !== "refuted" && (
                    <Button className="key key-small" onPointerDown={() => play("click")} onClick={() => api.current?.tagCard(target.id, "refuted")}>
                      Concede: mark {target.id} refuted
                    </Button>
                  )}
                  <Button className="key key-small" onPointerDown={() => play("click")} onClick={() => api.current?.clearTension()}>
                    {target.tag === "refuted" ? "Close the note" : "Set aside"}
                  </Button>
                </div>
              </div>
            </aside>
          )}

          {/* A live region must be on the page before its text changes, or screen readers skip it. */}
          <p className="sr-only" role="status">
            {notice ?? (tension ? `Socrates asks: ${tension.question}` : "")}
          </p>
          {notice && (
            <p className="notice" aria-hidden="true">
              {notice}
            </p>
          )}

          <details className="legend" open={!narrow}>
            <summary className="legend-title">Keys on a card</summary>
            <dl>
              <dt>Arrows</dt>
              <dd>next card on the desk</dd>
              <dt>Alt + Arrows</dt>
              <dd>slide the card</dd>
              <dt>] / [</dt>
              <dd>follow an arrow forward / back</dd>
              <dt>C</dt>
              <dd>draw an arrow, then Arrows and Enter</dd>
              <dt>T</dt>
              <dd>change the tag</dd>
              <dt>Space</dt>
              <dd>add to the selection</dd>
              <dt>Enter</dt>
              <dd>card menu</dd>
              <dt>Delete</dt>
              <dd>remove</dd>
            </dl>
          </details>
        </ResizablePanel>
      </Resizable>

      <Menu
        controller={cardMenu}
        onAction={(action) => {
          const id = cardMenu.getPayload()?.id
          if (!id) return
          if (action === "connect") setTimeout(() => api.current?.startConnect(id))
          if (action === "select") api.current?.select(id, true)
          if (action === "group") groupSelected()
          if (action === "ungroup") ungroupFocused(id)
          if (action === "delete") setTimeout(() => api.current?.discard(id))
        }}
      >
        <MenuContent<{ id: string }> className="drawer-menu" align="start">
          {(state) => {
            const card = state.payload ? board.cards[state.payload.id] : null
            if (!card) return null
            return (
              <>
                <MenuRadioGroup value={card.tag} onValueChange={(tag) => api.current?.tagCard(card.id, tag as Tag)}>
                  <MenuGroupLabel className="drawer-label">Tag card {card.id}</MenuGroupLabel>
                  {TAGS.map((tag) => (
                    <MenuRadioItem key={tag} value={tag} closeOnSelect className="drawer-item" data-tag={tag}>
                      <MenuItemIndicator className="drawer-check" />
                      {TAG_LABELS[tag]}
                    </MenuRadioItem>
                  ))}
                </MenuRadioGroup>
                <MenuSeparator className="drawer-rule" />
                <MenuItem value="connect" className="drawer-item">Draw an arrow from here</MenuItem>
                <MenuItem value="select" className="drawer-item">Add to selection</MenuItem>
                <MenuItem value="group" className="drawer-item">File selection in a folder</MenuItem>
                {card.groupId && <MenuItem value="ungroup" className="drawer-item">Empty the folder</MenuItem>}
                <MenuSeparator className="drawer-rule" />
                <MenuItem value="delete" className="drawer-item">Remove card</MenuItem>
              </>
            )
          }}
        </MenuContent>
      </Menu>

      <Menu
        controller={edgeMenu}
        onAction={(action) => {
          const id = edgeMenu.getPayload()?.id
          if (id && action === "remove") api.current?.removeEdge(id)
        }}
      >
        <MenuContent<{ id: string }> className="drawer-menu" align="center">
          {(state) => {
            const edge = state.payload ? board.edges[state.payload.id] : null
            if (!edge) return null
            return (
              <>
                <MenuRadioGroup value={edge.relation} onValueChange={(kind) => api.current?.relabelEdge(edge.id, kind as Relation)}>
                  <MenuGroupLabel className="drawer-label">
                    Arrow {edge.from} to {edge.to}
                  </MenuGroupLabel>
                  {RELATIONS.map((kind) => (
                    <MenuRadioItem key={kind} value={kind} closeOnSelect className="drawer-item" data-relation={kind}>
                      <MenuItemIndicator className="drawer-check" />
                      {kind}
                    </MenuRadioItem>
                  ))}
                </MenuRadioGroup>
                <MenuSeparator className="drawer-rule" />
                <MenuItem value="remove" className="drawer-item">Remove arrow</MenuItem>
              </>
            )
          }}
        </MenuContent>
      </Menu>
      {import.meta.env.DEV && <DataToggle current={dataset} />}
    </div>
  )
}


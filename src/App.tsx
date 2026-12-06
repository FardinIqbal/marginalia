import { Button } from "@ui-sdk/react/button"
import { createMenuController, Menu, MenuContent, MenuGroupLabel, MenuItem, MenuItemIndicator, MenuRadioGroup, MenuRadioItem, MenuSeparator } from "@ui-sdk/react/menu"
import { createResizableController, Resizable, ResizableHandle, ResizablePanel } from "@ui-sdk/react/resizable"
import { SegmentedControl, SegmentedControlIndicator, SegmentedControlItem } from "@ui-sdk/react/segmented-control"
import { useShortcut } from "@ui-sdk/react/shortcuts"
import { Toggle } from "@ui-sdk/react/toggle"
import { Toolbar, ToolbarButton, ToolbarSeparator } from "@ui-sdk/react/toolbar"
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { ChevronLeft, Eraser, FolderPlus, Headphones, PanelRight, Pause, Play, Redo2, Undo2, Volume2, VolumeX } from "lucide-react"
import { agent } from "./agent/bridge"
import { pickRunner } from "./agent/pick"
import type { SocraticRunner } from "./agent/runner"
import { Board, type BoardApi } from "./board/Board"
import { Contents } from "./chrome/Contents"
import { Hint } from "./chrome/Hint"
import "./chrome/chrome.css"
import { scrollBehavior, useMediaQuery } from "./motion"
import { TAG_LABELS } from "./board/labels"
import { freeSpot } from "./board/geometry"
import { useHistory } from "./board/useHistory"
import { republic, REPUBLIC_ID } from "./books/republic"
import { apply } from "./domain/apply"
import { indexBook, type Book, type BookId, type BookText } from "./domain/book"
import { CARD_WIDTH, emptyBoard, RELATIONS, TAGS, type Board as BoardValue, type Relation, type Tag } from "./domain/model"
import { parseBoard } from "./domain/validate"
import { DataToggle } from "./dev/DataToggle"
import { ExportMenu } from "./export/ExportMenu"
import { datasetFromUrl, fixture } from "./dev/fixtures"
import { Home } from "./library/Home"
import { Toasts } from "./library/Toasts"
import { leaveBook, routeHref, useRoute } from "./library/route"
import { boardKey, loadBook, patchBook, percentAt, positionKey } from "./library/store"
import { useObjectUrls } from "./library/useObjectUrls"
import { useReadAloud } from "./reader/readAloud"
import { Reader, type Pending, type ReaderApi } from "./reader/Reader"
import { SettingsPanel } from "./reader/SettingsPanel"
import { applyTheme, readingStyle, useReadingSettings } from "./reader/settings"
import { cueFor, play, setMuted } from "./sound/sound"

function starterBoard(text: BookText): BoardValue {
  const thesis = text.locate("justice is nothing else than the interest of the stronger")!
  const premise = text.locate("the different forms of government make laws democratical, aristocratical, tyrannical, with a view to their several interests")!
  return [
    { type: "addCard" as const, card: { quote: text.quoteOf(thesis), span: thesis, x: 520, y: 140 } },
    { type: "addCard" as const, card: { quote: text.quoteOf(premise), span: premise, x: 120, y: 380, tag: "assumption" as const } },
    { type: "connect" as const, from: "c2", to: "c1", relation: "supports" as const },
  ].reduce(apply, emptyBoard)
}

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

// IndexedDB can be missing or full too: the book still reads, the library just doesn't hear about it.
const quietly = (work: Promise<unknown>) => void work.catch(() => {})

const dataset = datasetFromUrl()

// The dev data sets are cards on the Republic; every other book keeps its own saved board.
const usesFixture = (book: Book) => book.id === REPUBLIC_ID && dataset !== "demo"

function loadBoard(book: Book, text: BookText): BoardValue {
  if (book.id === REPUBLIC_ID && dataset !== "demo") return fixture(dataset, text)
  const fresh = () => (book.id === REPUBLIC_ID ? starterBoard(text) : emptyBoard)
  try {
    const saved = stored(boardKey(book.id))
    return (saved && parseBoard(JSON.parse(saved), text)) || fresh()
  } catch {
    return fresh()
  }
}

const DESK = "marginalia:desk"

type Props = { book: Book; assetUrl?: (asset: string) => string | undefined }

function ReadingDesk({ book, assetUrl }: Props) {
  const text = useMemo(() => indexBook(book), [book])
  const [initial] = useState(() => loadBoard(book, text))
  const isRepublic = book.id === REPUBLIC_ID
  const positionSlot = positionKey(book.id)
  const boardSlot = boardKey(book.id)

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
  const [desk] = useState(createResizableController)
  // A board with cards opens on the desk; an empty one opens on the book.
  const [deskOpen, setDeskOpen] = useState(() => (stored(DESK) ?? (initial.order.length ? "open" : "closed")) === "open")
  const startAt = useState(() => stored(positionSlot))[0]
  const savePosition = useCallback(
    (blockId: string) => {
      store(positionSlot, blockId)
      quietly(patchBook(book.id, { progress: { blockId, percent: percentAt(text, blockId) } }))
    },
    [positionSlot, book.id, text],
  )
  const [reading, setReading] = useReadingSettings()
  const reader = useRef<ReaderApi>(null)
  const { aloud, controls: speech } = useReadAloud(book.language)
  const listen = (on: boolean) => {
    if (!speech) return
    if (!on) return speech.pause()
    if (aloud.status === "paused") return speech.resume()
    const from = reader.current?.passagesFromHere()
    if (from?.passages.length) speech.play(from.passages, from.offset)
  }
  const [goTo, setGoTo] = useState<{ section: number } | null>(null)
  useEffect(() => applyTheme(reading.theme), [reading.theme])

  useEffect(() => {
    pickRunner(agent, text)
      .then(setRunner)
      .catch((error: unknown) => setNotice(`Socrates could not start: ${error instanceof Error ? error.message : String(error)}`))
  }, [text])
  useEffect(() => {
    if (!usesFixture(book)) store(boardSlot, JSON.stringify(board))
  }, [board, book, boardSlot])
  useLayoutEffect(() => {
    if (!deskOpen) desk.collapse("desk")
    // Only the first layout follows the saved state; after that the panel itself is the truth.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => store(DESK, deskOpen ? "open" : "closed"), [deskOpen])
  const toggleDesk = () => (deskOpen ? desk.collapse("desk") : desk.expand("desk"))
  const openDesk = () => {
    if (!desk.isCollapsed("desk")) return true
    desk.expand("desk")
    return false
  }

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
      <header className="bar">
        <Toolbar aria-label="Book tools" className="pill">
          <Hint label="Library">
            <ToolbarButton className="pill-btn" aria-label="Library" onClick={leaveBook}>
              <ChevronLeft aria-hidden="true" />
            </ToolbarButton>
          </Hint>
          <Contents sections={text.book.sections} current={text.sectionOf(stored(positionSlot) ?? "")?.id} onPick={(section) => setGoTo({ section })} />
          <Hint label={deskOpen ? "Close desk" : "Open desk"}>
            <ToolbarButton className="pill-btn" aria-label="Desk" aria-expanded={deskOpen} aria-controls="desk" onClick={toggleDesk}>
              <PanelRight aria-hidden="true" />
            </ToolbarButton>
          </Hint>
        </Toolbar>

        <p className="bar-title">{text.book.title}</p>

        <div className="pill">
          {speech && (
            <Hint label={aloud.status === "playing" ? "Pause reading" : aloud.status === "paused" ? "Resume reading" : "Read aloud"}>
              <Toggle className="pill-btn" aria-label="Read aloud" pressed={aloud.status === "playing"} onPressedChange={listen}>
                {aloud.status === "playing" ? <Pause aria-hidden="true" /> : aloud.status === "paused" ? <Play aria-hidden="true" /> : <Headphones aria-hidden="true" />}
              </Toggle>
            </Hint>
          )}
          <SettingsPanel settings={reading} onChange={setReading} />
          <Hint label={muted ? "Sound off" : "Sound on"}>
            <Toggle className="pill-btn" aria-label="Sound" pressed={!muted} onPressedChange={(on) => setMutedState(!on)}>
              {muted ? <VolumeX aria-hidden="true" /> : <Volume2 aria-hidden="true" />}
            </Toggle>
          </Hint>
        </div>
      </header>

      <Resizable
        className="workbench"
        orientation={narrow ? "vertical" : "horizontal"}
        controller={desk}
        onLayoutChange={() => setDeskOpen(!desk.isCollapsed("desk"))}
        data-desk={deskOpen ? "open" : "closed"}
      >
        <ResizablePanel defaultSize={50} minSize={28} className="pane pane-reader">
          <Reader
            ref={reader}
            aloud={aloud}
            onNavigate={speech?.stop}
            board={board}
            text={text}
            activeCard={activeCard}
            layout={reading.layout}
            style={readingStyle(reading)}
            relayoutKey={JSON.stringify(reading)}
            assetUrl={assetUrl}
            goTo={goTo}
            startAt={startAt}
            onPosition={savePosition}
            onMakeCard={makeCard}
            onDropCard={dropCard}
            onMarkPress={(id) => {
              setActiveCard(id)
              if (openDesk()) api.current?.focusCard(id)
              else requestAnimationFrame(() => requestAnimationFrame(() => api.current?.focusCard(id)))
            }}
            onClick={() => setNotice(null)}
          />
        </ResizablePanel>
        <ResizableHandle aria-label="Resize the reader and the board" className="splitter" />
        <ResizablePanel id="desk" defaultSize={50} minSize={30} collapsible className="pane pane-board" aria-busy={thinking || undefined}>
          <div className="desk-bar">
            <Toolbar aria-label="Desk keys" className="pill" disabled={thinking}>
              <Hint label="Undo" shortcut="mod+z">
                <ToolbarButton className="pill-btn" aria-label="Undo" onClick={undo} disabled={!history.canUndo} onPointerDown={() => play("click")}>
                  <Undo2 aria-hidden="true" />
                </ToolbarButton>
              </Hint>
              <Hint label="Redo" shortcut="mod+shift+z">
                <ToolbarButton className="pill-btn" aria-label="Redo" onClick={redo} disabled={!history.canRedo} onPointerDown={() => play("click")}>
                  <Redo2 aria-hidden="true" />
                </ToolbarButton>
              </Hint>
              <ToolbarSeparator className="pill-rule" />
              <Hint label="File the selection in a folder">
                <ToolbarButton className="pill-btn" aria-label="File in folder" onClick={groupSelected} onPointerDown={() => play("click")}>
                  <FolderPlus aria-hidden="true" />
                </ToolbarButton>
              </Hint>
              <Hint label="Clear the desk">
                <ToolbarButton
                  className="pill-btn"
                  aria-label="Clear desk"
                  data-agent-confirm="Clears every card, arrow and folder from the desk"
                  onPointerDown={() => play("click")}
                  onClick={() => {
                    api.current?.restore(emptyBoard, "clear")
                    setNotice(null)
                  }}
                >
                  <Eraser aria-hidden="true" />
                </ToolbarButton>
              </Hint>
              <ExportMenu text={text} board={board} />
            </Toolbar>

            <div className="pill pill-ink">
              <span className="sr-only" id="ink-label">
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

            {/* The run is not returned: an agent's press would wait on it while the run's own agent.act waits behind that press. */}
            <Hint label={runner?.name === "live" ? "Live Socrates: Claude Opus 5.5" : "Scripted Socrates: counter-quotes from the text"}>
              <Button className="pill-cta" onClick={() => void challenge()} onPointerDown={() => play("click")} disabled={!runner || thinking} focusableWhenDisabled aria-busy={thinking || undefined}>
                <span className="key-swap">
                  <span data-visible={!thinking || undefined} aria-hidden={thinking || undefined}>Challenge my board</span>
                  <span data-visible={thinking || undefined} aria-hidden={!thinking || undefined}>Socrates is reading…</span>
                </span>
              </Button>
            </Hint>
          </div>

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
      {import.meta.env.DEV && isRepublic && <DataToggle current={dataset} />}
    </div>
  )
}

const NO_ASSETS = new Map<string, Blob>()
type Loaded = { book: Book; assets: Map<string, Blob> }

function BookRoute({ id }: { id: BookId }) {
  const [loaded, setLoaded] = useState<Loaded | "missing" | null>(() => (id === REPUBLIC_ID ? { book: republic, assets: NO_ASSETS } : null))
  useEffect(() => {
    if (loaded) return
    let live = true
    loadBook(id)
      .then((found) => live && setLoaded(found ?? "missing"))
      .catch(() => live && setLoaded("missing"))
    return () => {
      live = false
    }
  }, [id, loaded])
  useEffect(() => quietly(patchBook(id, { openedAt: Date.now() })), [id])
  const urls = useObjectUrls(loaded && loaded !== "missing" ? loaded.assets : NO_ASSETS)

  if (loaded === "missing") {
    return (
      <main className="missing">
        <h1 className="missing-title">This book isn’t in your library</h1>
        <p className="missing-text">It may have been removed on this device.</p>
        <Button className="pill-cta" render={<a href={routeHref({ view: "library", section: "home" })} />}>
          Go to library
        </Button>
      </main>
    )
  }
  if (!loaded) return <div className="desk" aria-busy="true" />
  return <ReadingDesk book={loaded.book} assetUrl={(asset) => urls.get(asset)} />
}

export function App() {
  const route = useRoute()
  return (
    <>
      {route.view === "read" ? <BookRoute key={route.bookId} id={route.bookId} /> : <Home section={route.section} />}
      <Toasts />
    </>
  )
}


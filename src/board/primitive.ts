import type { ChangeDetails } from "@ui-sdk/core"
import {
  createChange,
  createConnect,
  createMove,
  createRovingFocus,
  css,
  definePrimitive,
  live,
  selects,
  spatialMove,
  type ConnectDraft,
  type MoveDraft,
  type MovePoint,
} from "@ui-sdk/core"
import { apply } from "../domain/apply"
import { CARD_HEIGHT, CARD_WIDTH, emptyBoard, nextTag, type Board, type Command, type NewCard, type Relation, type Tag, type Tension } from "../domain/model"
import type { BookText, Locator } from "../domain/book"
import { curve, edgeEnds, edgeLabelSpot, folderBox, link, linkToPoint, placed, SURFACE_HEIGHT, SURFACE_WIDTH } from "./geometry"
import { startPan } from "./pan"

export type BoardChangeDetails = ChangeDetails

export type BoardOptions = {
  value?: Board
  defaultValue?: Board
  onValueChange?: (value: Board, details: BoardChangeDetails) => void
  relation?: Relation
  onCardMenu?: (id: string, el: HTMLElement) => void
  onEdgeMenu?: (id: string, el: HTMLElement) => void
  onCardFocus?: (id: string) => void
  describe?: (id: string) => string
  text: BookText
}

type BoardState = {
  value: Board
  positions: Record<string, MovePoint>
  moving: MoveDraft | null
  connecting: ConnectDraft | null
  focused: string | null
  edgeFocused: string | null
  selected: string[]
  folderDrag: string | null
}

type Item = { value: string }

const positionsOf = (board: Board): Record<string, MovePoint> =>
  Object.fromEntries(board.order.map((id) => [id, { x: board.cards[id].x, y: board.cards[id].y }]))

const cardOfPort = (port: string) => port.slice(0, port.lastIndexOf(":"))

// The boundary for cards from the reader and the agent: a card's span must hold its quote in this book.
const sourceOf = (text: BookText, span: NewCard["span"], quote: string): Locator => {
  if (span == null) {
    const found = text.locate(quote)
    if (!found) throw new Error("A card must quote the text verbatim, three words or more. That quote is not in the text.")
    return found
  }
  const { blockId, start, end } = span
  if (!text.block(blockId) || !Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end <= start || text.quoteOf(span) !== quote)
    throw new Error(`That span does not hold the quote "${quote}". Pass the quote alone and the board finds it in the text.`)
  return text.locatorAt(blockId, start, end)
}

const linked = (board: Board, id: string, direction: "out" | "in") => {
  const edges = Object.values(board.edges).filter((e) => (direction === "out" ? e.from === id : e.to === id))
  const other = (e: (typeof edges)[number]) => (direction === "out" ? e.to : e.from)
  return edges.sort((a, b) => board.cards[other(a)].y - board.cards[other(b)].y).map(other)
}

export const argumentBoard = definePrimitive({
  name: "argument-board",
  options: {
    value: "value",
    defaultValue: "value",
    onValueChange: "callback",
    relation: "string",
    onCardMenu: "callback",
    onEdgeMenu: "callback",
    onCardFocus: "callback",
    describe: "value",
    text: "value",
  },
  controlled: ["value"],
  live: ["moving", "connecting"],
  state: (options: BoardOptions): BoardState => {
    const value = options.value ?? options.defaultValue ?? emptyBoard
    return {
      value,
      positions: positionsOf(value),
      moving: null,
      connecting: null,
      focused: null,
      edgeFocused: null,
      selected: [],
      folderDrag: null,
    }
  },
  sync: (options) => (options.value ? { value: options.value, positions: positionsOf(options.value) } : {}),
  api: (context) => {
    const change = createChange(context)
    const board = () => context.store.get().value

    const run = (command: Command, details: { reason: string; event?: Event }) => {
      const before = board()
      const next = apply(before, command)
      if (next === before) return true
      const ok = change("value", next, details)
      const now = board()
      if (ok && now === next) {
        const { selected, focused } = context.store.get()
        context.store.set({
          positions: positionsOf(now),
          selected: selected.filter((id) => now.cards[id]),
          focused: focused && now.cards[focused] ? focused : null,
        })
      }
      return ok
    }

    const toSurface = (clientX: number, clientY: number) => {
      const surface = context.element("surface")
      const rect = surface?.getBoundingClientRect()
      return rect ? { x: clientX - rect.left, y: clientY - rect.top } : { x: clientX, y: clientY }
    }

    const nameOf = (id: string) => context.options().describe?.(id) ?? id

    const mover = createMove<BoardState>(context, {
      key: "positions",
      draft: "moving",
      set: (positions, details) => run({ type: "moveCards", positions }, details),
      group: (key) => {
        const { folderDrag, selected, value } = context.store.get()
        if (folderDrag) return value.order.filter((id) => value.cards[id].groupId === folderDrag)
        return selected.includes(key) ? selected : [key]
      },
      bounds: () => ({ minX: 0, minY: 0, maxX: SURFACE_WIDTH - CARD_WIDTH, maxY: SURFACE_HEIGHT - CARD_HEIGHT }),
      step: () => 4,
      largeStep: () => 40,
      onDraftChange: (draft) => {
        if (!draft) context.store.set({ folderDrag: null })
      },
      label: nameOf,
    })

    const wire = createConnect<BoardState>(context, {
      slot: "port",
      draft: "connecting",
      canConnect: (from, to) => cardOfPort(from) !== cardOfPort(to),
      point: toSurface,
      radius: () => 44,
      connect: (from, to, details) =>
        run(
          { type: "connect", from: cardOfPort(from), to: cardOfPort(to), relation: context.options().relation ?? "supports" },
          { ...details, reason: `connect-${details.reason}` },
        ),
      label: (port) => nameOf(cardOfPort(port)),
    })

    const roving = createRovingFocus<BoardState, Item>(context, { slot: "card", key: "focused", move: spatialMove() })
    const edgeRoving = createRovingFocus<BoardState, Item>(context, { slot: "edgeLabel", key: "edgeFocused", move: spatialMove() })

    const select = (id: string, additive: boolean) => {
      const { selected } = context.store.get()
      if (!additive) context.store.set({ selected: [id] })
      else context.store.set({ selected: selected.includes(id) ? selected.filter((s) => s !== id) : [...selected, id] })
    }

    const follow = (id: string, direction: "out" | "in") => {
      const [next] = linked(board(), id, direction)
      if (next) roving.focus(next)
      return Boolean(next)
    }

    return {
      addCard: (card: NewCard) => {
        const before = board()
        const { text } = context.options()
        const quote = typeof card.quote === "string" ? card.quote.trim() : ""
        const span = quote ? sourceOf(text, card.span, quote) : null
        run({ type: "addCard", card: span ? { ...card, quote: text.quoteOf(span), span } : card }, { reason: "add-card" })
        return board().order.find((id) => !before.cards[id]) ?? null
      },
      moveCard: (id: string, x: number, y: number) => run({ type: "moveCards", positions: { [id]: { x, y } } }, { reason: "imperative" }),
      tagCard: (id: string, tag: Tag) => run({ type: "tagCard", id, tag }, { reason: "tag" }),
      removeCard: (id: string) => run({ type: "removeCard", id }, { reason: "remove-card" }),
      discard: (id: string) => {
        const { order } = board()
        const at = (order as string[]).indexOf(id)
        const next = order[at + 1] ?? order[at - 1]
        const ok = run({ type: "removeCard", id }, { reason: "remove-card" })
        if (ok && next) roving.focus(next)
        return ok
      },
      connect: (from: string, to: string, relation: Relation, author: "reader" | "socrates" = "reader", id?: string) =>
        run({ type: "connect", from, to, relation, author, id }, { reason: "connect" }),
      relabelEdge: (id: string, relation: Relation) => run({ type: "relabelEdge", id, relation }, { reason: "relabel" }),
      removeEdge: (id: string) => run({ type: "removeEdge", id }, { reason: "remove-edge" }),
      group: (ids: string[], label: string) => run({ type: "group", ids, label }, { reason: "group" }),
      ungroup: (id: string) => run({ type: "ungroup", id }, { reason: "ungroup" }),
      markTension: (tension: Omit<Tension, "edgeId" | "blockId"> & Partial<Pick<Tension, "edgeId" | "blockId">>) => {
        const current = board()
        const edgeId = tension.edgeId ?? Object.values(current.edges).find((e) => e.from === tension.cardId && e.to === tension.targetId)?.id
        const blockId = tension.blockId ?? current.cards[tension.cardId]?.span?.blockId
        if (!edgeId) throw new Error(`No arrow from ${tension.cardId} to ${tension.targetId}. Connect them first.`)
        if (!blockId) throw new Error(`Card ${tension.cardId} has no source passage.`)
        if (!context.options().text.block(blockId)) throw new Error(`No passage "${blockId}".`)
        return run({ type: "markTension", tension: { ...tension, edgeId, blockId } }, { reason: "tension" })
      },
      clearTension: () => run({ type: "clearTension" }, { reason: "clear-tension" }),
      restore: (snapshot: Board, reason: "undo" | "redo" | "clear") => {
        wire.cancel()
        return run({ type: "restore", board: snapshot }, { reason })
      },
      cycleTag: (id: string) => {
        const card = board().cards[id]
        return card ? run({ type: "tagCard", id, tag: nextTag(card.tag) }, { reason: "tag" }) : false
      },
      openCardMenu: (id: string, el: HTMLElement) => context.options().onCardMenu?.(id, el),
      openEdgeMenu: (id: string, el: HTMLElement) => context.options().onEdgeMenu?.(id, el),
      cardFocused: (id: string) => context.options().onCardFocus?.(id),
      selected: () => context.store.get().selected,
      clearSelection: () => context.store.set({ selected: [] }),
      select,
      follow,
      focusCard: (id: string) => roving.focus(id),
      startConnect: (id: string) => wire.start(`${id}:right`),
      toSurface,
      mover,
      wire,
      roving,
      edgeRoving,
    }
  },
  agent: {
    actions: ["addCard", "moveCard", "tagCard", "removeCard", "connect", "relabelEdge", "removeEdge", "group", "ungroup", "markTension", "clearTension"],
  },
  slots: (slot) => ({
    root: slot({
      role: "group",
      attrs: () => ({ "aria-roledescription": "argument board" }),
    }),
    surface: slot({
      attrs: () => ({ style: css({ width: `${SURFACE_WIDTH}px`, height: `${SURFACE_HEIGHT}px` }) }),
      on: {
        pointerdown: (event, { el, api }) => {
          if (event.target !== el) return
          api.clearSelection()
          if (el?.parentElement) startPan(event as PointerEvent, el.parentElement)
        },
      },
    }),
    card: slot<Item>({
      props: { value: "string" },
      role: "button",
      focus: "roving",
      selects: selects({ focused: ({ key }) => [key, null] }),
      press: ({ api, key }, event) => {
        if (event instanceof MouseEvent && event.detail > 0) return
        api.select(key, true)
      },
      attrs: (state, part) => {
        const card = state.value.cards[part.key]
        const tension = state.value.tension
        return {
          tabindex: part.api.roving.tabIndex(state, part),
          "aria-pressed": String(state.selected.includes(part.key)),
          "aria-roledescription": "premise card",
          "aria-keyshortcuts": "Enter Space T C Delete [ ]",
          "data-tag": card?.tag,
          "data-author": card?.author,
          "data-selected": state.selected.includes(part.key) ? "" : undefined,
          "data-tension": tension && (tension.cardId === part.key || tension.targetId === part.key) ? (tension.cardId === part.key ? "source" : "target") : undefined,
          style: css({ "--x": `${card?.x ?? 0}px`, "--y": `${card?.y ?? 0}px`, "touch-action": "none" }),
        }
      },
      live: live((state, { api, key }) => ({
        "data-dragging": api.mover.dragging(state, key) ? "" : undefined,
        style: api.mover.style(state, key),
      })),
      on: {
        keydown: (event, { el, api, key }) => {
          const e = event as KeyboardEvent
          if (api.wire.keydown(e)) return
          if (api.mover.keydown(e, key)) return
          if (e.altKey || e.ctrlKey || e.metaKey) return
          const actions: Record<string, () => unknown> = {
            Enter: () => api.openCardMenu(key, el!),
            " ": () => api.select(key, true),
            t: () => api.cycleTag(key),
            T: () => api.cycleTag(key),
            c: () => api.startConnect(key),
            C: () => api.startConnect(key),
            Delete: () => api.discard(key),
            Backspace: () => api.discard(key),
            "]": () => api.follow(key, "out"),
            "[": () => api.follow(key, "in"),
          }
          const action = actions[e.key]
          if (action) {
            e.preventDefault()
            action()
            return
          }
          api.roving.keydown(e, el!)
        },
        pointerdown: (event, { el, api, key, store }) => {
          const e = event as PointerEvent
          const { selected } = store.get()
          if (e.shiftKey) api.select(key, true)
          else if (!selected.includes(key)) api.select(key, false)
          api.mover.pointerdown(e, key, el!)
        },
      },
      bind: (el, part) => {
        const leave = part.api.roving.bind(el, part)
        const onFocus = () => part.api.cardFocused(part.key)
        el.addEventListener("focus", onFocus)
        return () => {
          leave()
          el.removeEventListener("focus", onFocus)
        }
      },
    }),
    port: slot<Item>({
      props: { value: "string" },
      attrs: (_state, { key }) => ({
        "aria-hidden": "true",
        "data-side": key.endsWith(":right") ? "right" : "left",
        style: css({ "touch-action": "none" }),
      }),
      live: live((state, { api, key }) => ({ "data-connect": api.wire.role(state, key) })),
      on: {
        pointerdown: (event, { el, api, key }) => api.wire.pointerdown(event as PointerEvent, key, el!),
      },
    }),
    edge: slot<Item>({
      props: { value: "string" },
      attrs: (state, { key }) => {
        const edge = state.value.edges[key]
        return {
          "aria-hidden": "true",
          "data-relation": edge?.relation,
          "data-author": edge?.author,
          "data-tension": state.value.tension?.edgeId === key ? "" : undefined,
        }
      },
      live: live((state, { key }) => {
        const ends = edgeEnds(state.value, state.moving, key)
        return { d: ends ? curve(...ends) : "" }
      }),
    }),
    edgeLabel: slot<Item>({
      props: { value: "string" },
      role: "button",
      focus: "roving",
      selects: selects({ edgeFocused: ({ key }) => [key, null] }),
      press: ({ api, key, el }) => {
        if (el) api.openEdgeMenu(key, el)
      },
      attrs: (state, part) => {
        const edge = state.value.edges[part.key]
        return {
          type: "button",
          tabindex: part.api.edgeRoving.tabIndex(state, part),
          "data-relation": edge?.relation,
          "data-author": edge?.author,
          "data-tension": state.value.tension?.edgeId === part.key ? "" : undefined,
        }
      },
      live: live((state, { key }) => {
        const spot = edgeLabelSpot(state.value, state.moving, key) ?? { x: 0, y: 0 }
        return { style: css({ "--mx": `${spot.x}px`, "--my": `${spot.y}px` }) }
      }),
      on: { keydown: (event, { el, api }) => void api.edgeRoving.keydown(event as KeyboardEvent, el!) },
      bind: (el, part) => part.api.edgeRoving.bind(el, part),
    }),
    draftLine: slot({
      attrs: () => ({ "aria-hidden": "true" }),
      live: live((state) => {
        const draft = state.connecting
        if (!draft) return { d: "", "data-active": undefined }
        const from = placed(state.value, state.moving, cardOfPort(draft.from))
        const ends = draft.to ? link(from, placed(state.value, state.moving, cardOfPort(draft.to))) : linkToPoint(from, draft.x, draft.y)
        return { d: curve(...ends), "data-active": "" }
      }),
    }),
    folder: slot<Item>({
      props: { value: "string" },
      attrs: () => ({ "aria-hidden": "true" }),
      live: live((state, { key }) => {
        const box = folderBox(state.value, state.moving, key)
        return {
          hidden: box ? undefined : "",
          style: box
            ? css({ "--fx": `${box.left}px`, "--fy": `${box.top}px`, "--fw": `${box.width}px`, "--fh": `${box.height}px` })
            : undefined,
        }
      }),
    }),
    folderTab: slot<Item>({
      props: { value: "string" },
      attrs: () => ({ style: css({ "touch-action": "none" }) }),
      on: {
        pointerdown: (event, { el, api, key, store }) => {
          const { value } = store.get()
          const first = value.order.find((id) => value.cards[id].groupId === key)
          if (!first) return
          store.set({ folderDrag: key })
          api.mover.pointerdown(event as PointerEvent, first, el!)
          const disarm = () => {
            store.set({ folderDrag: null })
            window.removeEventListener("pointerup", disarm)
            window.removeEventListener("pointercancel", disarm)
          }
          window.addEventListener("pointerup", disarm)
          window.addEventListener("pointercancel", disarm)
        },
      },
    }),
  }),
})

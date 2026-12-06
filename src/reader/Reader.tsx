import { bindDrag, bindDragPreview, dragThreshold } from "@ui-sdk/core"
import { Button } from "@ui-sdk/react/button"
import { Popover, PopoverContent, PopoverDescription, PopoverTitle } from "@ui-sdk/react/popover"
import { useShortcut, useShortcutHint } from "@ui-sdk/react/shortcuts"
import {
  memo,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type Ref,
  type WheelEvent as ReactWheelEvent,
} from "react"
import type { Block, BookText, Locator, Run, Section, TextBlock } from "../domain/book"
import type { Board } from "../domain/model"
import { scrollBehavior } from "../motion"
import { scrollToward, usePagination, type Layout, type Pages, type Target } from "./pagination"
import type { Aloud, Passage } from "./readAloud"
import "./reader.css"

export type Pending = { span: Locator; quote: string; range: Range }

type Mark = { id: string; start: number; end: number; socratic: boolean }

export type ReaderApi = {
  /** The text from the top of the page onward, with the offset of the first word on the page. */
  passagesFromHere(): { passages: Passage[]; offset: number }
}

type Props = {
  board: Board
  text: BookText
  activeCard: string | null
  layout: Layout
  style?: CSSProperties
  /** Changes whenever a reading setting changes, so the pages are laid out again. */
  relayoutKey: string
  startAt?: string | null
  /** A new object jumps to the start of that section. */
  goTo?: { section: number } | null
  onPosition?: (blockId: string) => void
  /** Runs when the reader moves the page themselves. */
  onNavigate?: () => void
  aloud?: Aloud
  ref?: Ref<ReaderApi>
  assetUrl?: (asset: string) => string | undefined
  onMakeCard: (pending: Pending) => void
  onDropCard: (pending: Pending, clientX: number, clientY: number) => boolean
  onMarkPress: (cardId: string) => void
  onClick: () => void
}

function offsetWithin(root: Element, node: Node, offset: number) {
  const range = document.createRange()
  range.selectNodeContents(root)
  range.setEnd(node, offset)
  return range.toString().length
}

function rangeAt(root: Element, offset: number): Range | null {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  let left = offset
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const length = node.textContent?.length ?? 0
    if (left < length) {
      const range = document.createRange()
      range.setStart(node, left)
      range.setEnd(node, left + 1)
      return range
    }
    left -= length
  }
  return null
}

function caretAt(x: number, y: number): { node: Node; offset: number } | null {
  if (document.caretPositionFromPoint) {
    const at = document.caretPositionFromPoint(x, y)
    return at && { node: at.offsetNode, offset: at.offset }
  }
  const range = document.caretRangeFromPoint?.(x, y)
  return range ? { node: range.startContainer, offset: range.startOffset } : null
}

function readSelection(container: HTMLElement, book: BookText): Pending | null {
  const selection = window.getSelection()
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) return null
  const range = selection.getRangeAt(0)
  const startEl = (range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement)?.closest<HTMLElement>("[data-block-text]")
  if (!startEl || !container.contains(startEl)) return null
  const blockId = startEl.dataset.blockText!
  const text = book.block(blockId)?.text
  if (text === undefined) return null
  let start = offsetWithin(startEl, range.startContainer, range.startOffset)
  let end = startEl.contains(range.endContainer) ? offsetWithin(startEl, range.endContainer, range.endOffset) : text.length
  while (start < end && /\s/.test(text[start])) start += 1
  while (end > start && /\s/.test(text[end - 1])) end -= 1
  if (end - start < 3) return null
  return { span: book.locatorAt(blockId, start, end), quote: text.slice(start, end), range: range.cloneRange() }
}

// Cuts a block's text wherever a run of emphasis or a highlight starts or ends.
function pieces(block: TextBlock, marks: Mark[]) {
  const cuts = new Set([0, block.text.length])
  const runs: { start: number; end: number; run: Run }[] = []
  let at = 0
  for (const run of block.runs) {
    runs.push({ start: at, end: at + run.text.length, run })
    cuts.add(at)
    at += run.text.length
  }
  for (const m of marks) {
    cuts.add(Math.max(0, m.start))
    cuts.add(Math.min(block.text.length, m.end))
  }
  const points = [...cuts].sort((a, b) => a - b)
  return points.slice(0, -1).map((start, i) => {
    const end = points[i + 1]
    const run = runs.find((r) => r.start <= start && r.end > start)?.run
    return { start, end, run, cards: marks.filter((m) => m.start < end && m.end > start).map((m) => m.id) }
  })
}

const HEADINGS = { 1: "h2", 2: "h3", 3: "h4" } as const

// Safari has no requestIdleCallback.
const idle = (run: () => void): number => (window.requestIdleCallback ? window.requestIdleCallback(run, { timeout: 500 }) : window.setTimeout(run, 50))
const cancelIdle = (id: number) => (window.cancelIdleCallback ? window.cancelIdleCallback(id) : window.clearTimeout(id))

// A rough height for a section that hasn't been laid out yet, so the scrollbar and progress start close to true.
function sectionEstimate(section: Section) {
  let lines = 0
  for (const block of section.blocks) lines += block.kind === "text" ? Math.ceil(block.text.length / 64) + 0.5 : 12
  return `${Math.round(lines * 1.65)}em`
}

type BlockViewProps = {
  block: Block
  marks: Mark[] | undefined
  activeCard: string | null
  tensionCard: string | null
  tensionBlock: boolean
  reading: Aloud["status"] | undefined
  src: string | undefined
  onMarkPress: (cardId: string) => void
}

// A scrolled reader renders every block in the book, so each one re-renders only when what it shows changes.
const BlockView = memo(function BlockView({ block, marks, activeCard, tensionCard, tensionBlock, reading, src, onMarkPress }: BlockViewProps) {
  if (block.kind === "image") {
    return src ? (
      <figure className="block block-image" data-block={block.id}>
        <img src={src} alt={block.alt} />
      </figure>
    ) : null
  }
  const Tag = block.role === "heading" ? HEADINGS[block.level ?? 1] : block.role === "quote" ? "blockquote" : "p"
  return (
    <Tag className="block" data-block={block.id} data-role={block.role} data-speaker={block.speaker} data-tension={tensionBlock ? "" : undefined} data-reading={reading}>
      {block.margin && (
        <span className="margin-ref" aria-label={`Stephanus ${block.margin}`}>
          {block.margin}
        </span>
      )}
      {block.speaker && <span className="speaker">{block.speaker}</span>}
      <span className="block-text" data-block-text={block.id}>
        {pieces(block, marks ?? []).map((piece) => {
          let node: ReactNode = block.text.slice(piece.start, piece.end)
          if (piece.run?.em) node = <em>{node}</em>
          if (piece.run?.strong) node = <strong>{node}</strong>
          if (!piece.cards.length) return <span key={piece.start}>{node}</span>
          const socratic = marks?.some((m) => m.socratic && piece.cards.includes(m.id))
          return (
            <mark
              key={piece.start}
              data-cards={piece.cards.join(" ")}
              data-author={socratic ? "socrates" : "reader"}
              data-active={activeCard && piece.cards.includes(activeCard) ? "" : undefined}
              data-tension={tensionCard && piece.cards.includes(tensionCard) ? "" : undefined}
              onClick={(e) => {
                if (!window.getSelection()?.isCollapsed) return
                e.stopPropagation()
                onMarkPress(piece.cards[0])
              }}
            >
              {node}
            </mark>
          )
        })}
      </span>
    </Tag>
  )
}, sameBlockView)

type MarkProps = {
  marks: Map<string, Mark[]>
  activeCard: string | null
  activeBlock: string | null
  tensionCard: string | null
  tensionBlock: string | null
  readingId: string | null
  readingStatus: Aloud["status"] | undefined
  assetUrl: ((asset: string) => string | undefined) | undefined
  onMarkPress: (cardId: string) => void
}

type SectionViewProps = MarkProps & { section: Section; wrap: boolean; pending: boolean }

function SectionBlocks({ section, marks, activeCard, tensionCard, tensionBlock, readingId, readingStatus, assetUrl, onMarkPress }: SectionViewProps) {
  return section.blocks.map((block) => {
    const list = marks.get(block.id)
    const has = (id: string | null) => (id && list?.some((m) => m.id === id) ? id : null)
    return (
      <BlockView
        key={block.id}
        block={block}
        marks={list}
        activeCard={has(activeCard)}
        tensionCard={has(tensionCard)}
        tensionBlock={tensionBlock === block.id}
        reading={readingId === block.id ? readingStatus : undefined}
        src={block.kind === "image" ? assetUrl?.(block.asset) : undefined}
        onMarkPress={onMarkPress}
      />
    )
  })
}

// A section not mounted yet holds its estimated height, so mounting it later doesn't move the text on screen.
const SectionView = memo(function SectionView(props: SectionViewProps) {
  if (!props.wrap) return <SectionBlocks {...props} />
  return (
    <section className="reader-section" data-section={props.section.id} data-pending={props.pending || undefined} style={{ "--estimate": sectionEstimate(props.section) } as CSSProperties}>
      {!props.pending && <SectionBlocks {...props} />}
    </section>
  )
}, sameSectionView)

const blockIds = new WeakMap<Section, Set<string>>()
const holds = (section: Section, id: string | null) => {
  if (!id) return false
  if (!blockIds.has(section)) blockIds.set(section, new Set(section.blocks.map((b) => b.id as string)))
  return blockIds.get(section)!.has(id)
}

// A long book has hundreds of sections; one only re-renders when a change touches a block inside it.
function sameSectionView(a: SectionViewProps, b: SectionViewProps) {
  const s = b.section
  const untouched = (x: string | null, y: string | null, same: boolean) => same || (!holds(s, x) && !holds(s, y))
  return (
    a.section === s &&
    a.wrap === b.wrap &&
    a.pending === b.pending &&
    a.assetUrl === b.assetUrl &&
    a.onMarkPress === b.onMarkPress &&
    (b.pending || a.marks === b.marks || s.blocks.every((block) => sameMarks(a.marks.get(block.id), b.marks.get(block.id)))) &&
    untouched(a.activeBlock, b.activeBlock, a.activeCard === b.activeCard && a.activeBlock === b.activeBlock) &&
    untouched(a.tensionBlock, b.tensionBlock, a.tensionCard === b.tensionCard && a.tensionBlock === b.tensionBlock) &&
    untouched(a.readingId, b.readingId, a.readingId === b.readingId && a.readingStatus === b.readingStatus)
  )
}

const sameMarks = (a: Mark[] | undefined, b: Mark[] | undefined) =>
  a === b || (!!a && !!b && a.length === b.length && a.every((m, i) => m.id === b[i].id && m.start === b[i].start && m.end === b[i].end && m.socratic === b[i].socratic))

// Every board edit rebuilds the marks, so they compare by value; moving a card on the desk must not re-render the book.
function sameBlockView(a: BlockViewProps, b: BlockViewProps) {
  return (
    a.block === b.block &&
    sameMarks(a.marks, b.marks) &&
    a.activeCard === b.activeCard &&
    a.tensionCard === b.tensionCard &&
    a.tensionBlock === b.tensionBlock &&
    a.reading === b.reading &&
    a.src === b.src &&
    a.onMarkPress === b.onMarkPress
  )
}

export function Reader({
  board,
  text: book,
  activeCard,
  layout,
  style,
  relayoutKey,
  startAt,
  goTo,
  onPosition,
  onNavigate,
  aloud,
  ref,
  assetUrl,
  onMakeCard,
  onDropCard,
  onMarkPress,
  onClick,
}: Props) {
  const container = useRef<HTMLElement>(null)
  const viewport = useRef<HTMLDivElement>(null)
  const measure = useRef<HTMLSpanElement>(null)
  const [pending, setPending] = useState<Pending | null>(null)
  const makeHint = useShortcutHint("mod+enter")
  const sections = book.book.sections
  const [sectionIndex, setSectionIndex] = useState(() => {
    const at = startAt ? sections.indexOf(book.sectionOf(startAt)!) : 0
    return Math.max(0, at)
  })
  const section = sections[sectionIndex]
  const sectionIndexRef = useRef(sectionIndex)
  useLayoutEffect(() => {
    sectionIndexRef.current = sectionIndex
  })
  // Scroll holds the whole book in one flow; Pages lays out one section at a time.
  const continuous = layout === "scrolled"
  const keep = useRef<string | number | "last" | null>(startAt ? `[data-block="${CSS.escape(startAt)}"]` : null)

  const pagesRef = useRef<Pages | null>(null)
  const pages = usePagination(viewport, measure, layout, continuous ? relayoutKey : `${relayoutKey}|${section.id}`, (): Target => {
    const wanted = keep.current
    keep.current = null
    if (wanted == null) return pagesRef.current?.firstVisible() ?? null
    return typeof wanted === "string" ? container.current?.querySelector(wanted) ?? null : wanted
  })
  useLayoutEffect(() => {
    pagesRef.current = pages
  })

  const marksByBlock = useMemo(() => {
    const map = new Map<string, Mark[]>()
    for (const id of board.order) {
      const card = board.cards[id]
      if (!card.span) continue
      const list = map.get(card.span.blockId) ?? []
      list.push({ id, start: card.span.start, end: card.span.end, socratic: card.author === "socrates" })
      map.set(card.span.blockId, list)
    }
    return map
  }, [board])

  const progress = useMemo(() => {
    const before: number[] = []
    let total = 0
    for (const b of book.textBlocks) {
      before.push(total)
      total += b.text.length
    }
    const at = new Map(book.textBlocks.map((b, i) => [b.id as string, before[i]]))
    return { total: Math.max(1, total), at }
  }, [book])
  const [percent, setPercent] = useState(0)

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const first = pagesRef.current?.firstVisible()?.dataset.block
      if (!first) return
      setPercent(Math.round(((progress.at.get(first) ?? 0) / progress.total) * 100))
      onPosition?.(first)
    })
    return () => cancelAnimationFrame(frame)
  }, [pages.page, sectionIndex, progress, onPosition])

  const lastPosition = useRef<string | null>(null)
  useEffect(() => {
    const el = viewport.current
    if (!continuous || !el) return
    let frame = 0
    const update = () => {
      frame = 0
      const first = pagesRef.current?.firstVisible()?.dataset.block
      if (!first) return
      setPercent(Math.round(((progress.at.get(first) ?? 0) / progress.total) * 100))
      const owner = book.sectionOf(first)
      if (owner) setSectionIndex(sections.indexOf(owner))
      if (first === lastPosition.current) return
      lastPosition.current = first
      onPosition?.(first)
    }
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update)
    }
    el.addEventListener("scroll", onScroll, { passive: true })
    return () => {
      el.removeEventListener("scroll", onScroll)
      cancelAnimationFrame(frame)
    }
  }, [book, continuous, onPosition, progress, sections])

  // Mounting a whole long book at once takes seconds, so the sections around the reader mount first and the rest follow in idle time.
  const [mounted, setMounted] = useState(() => new Set([sectionIndex - 1, sectionIndex, sectionIndex + 1].filter((i) => i >= 0 && i < sections.length)))
  const mountedRef = useRef(mounted)
  const afterMount = useRef<(() => void) | null>(null)
  // Safari has no scroll anchoring, so the reader holds the first visible block in place itself as sections mount above it.
  const anchor = useRef<{ el: Element; top: number } | null>(null)
  const holdAnchor = useCallback(() => {
    const el = pagesRef.current?.firstVisible()
    const view = viewport.current
    anchor.current = el && view ? { el, top: el.getBoundingClientRect().top - view.getBoundingClientRect().top } : null
  }, [])
  const mount = useCallback(
    (update: (current: Set<number>) => Set<number>) => {
      holdAnchor()
      setMounted(update)
    },
    [holdAnchor],
  )
  useLayoutEffect(() => {
    mountedRef.current = mounted
    const held = anchor.current
    const view = viewport.current
    if (held && view && held.el.isConnected) {
      const moved = held.el.getBoundingClientRect().top - view.getBoundingClientRect().top - held.top
      if (Math.abs(moved) > 0.5) view.scrollTop += moved
    }
    const run = afterMount.current
    afterMount.current = null
    if (run) requestAnimationFrame(run)
  }, [mounted])

  useEffect(() => {
    if (!continuous || mounted.size >= sections.length) return
    const id = idle(() =>
      mount((current) => {
        const next = new Set(current)
        let budget = 400
        const at = sectionIndexRef.current
        for (let d = 0; budget > 0 && d < sections.length; d++) {
          for (const i of [at + d, at - d]) {
            if (i < 0 || i >= sections.length || next.has(i)) continue
            next.add(i)
            budget -= sections[i].blocks.length
          }
        }
        return next
      }),
    )
    return () => cancelIdle(id)
  }, [continuous, mount, mounted, sections])

  useEffect(() => {
    const root = viewport.current
    if (!continuous || !root || typeof IntersectionObserver === "undefined") return
    const observer = new IntersectionObserver(
      (entries) => {
        const near = entries.filter((e) => e.isIntersecting).map((e) => sections.findIndex((s) => s.id === (e.target as HTMLElement).dataset.section))
        if (near.length) mount((current) => (near.every((i) => current.has(i)) ? current : new Set([...current, ...near])))
      },
      { root, rootMargin: "150% 0px" },
    )
    for (const el of root.querySelectorAll(".reader-section[data-pending]")) observer.observe(el)
    return () => observer.disconnect()
  }, [continuous, mount, mounted, sections])

  const reveal = useCallback(
    (index: number, run: () => void) => {
      if (mountedRef.current.has(index)) return run()
      afterMount.current = run
      mount((current) => new Set(current).add(index))
    },
    [mount],
  )

  const goToSection = useCallback(
    function go(index: number, target: string | number | "last") {
      if (continuous && !mountedRef.current.has(index)) return reveal(index, () => go(index, target))
      if (continuous) {
        const el = typeof target === "string" ? container.current?.querySelector(target) : container.current?.querySelector(`[data-section="${CSS.escape(sections[index].id)}"]`)
        if (el && viewport.current) scrollToward(el, viewport.current, typeof target === "string" ? "center" : "start")
        return
      }
      keep.current = target
      setSectionIndex(index)
    },
    [continuous, reveal, sections],
  )

  const turn = useCallback(
    (by: 1 | -1) => {
      onNavigate?.()
      setPending(null)
      const result = pagesRef.current?.turn(by)
      if (result === "end" && sectionIndex < sections.length - 1) goToSection(sectionIndex + 1, 0)
      if (result === "start" && sectionIndex > 0) goToSection(sectionIndex - 1, "last")
    },
    [goToSection, onNavigate, sectionIndex, sections.length],
  )

  const showBlock = useCallback(
    function show(blockId: string, selector: string) {
      const owner = book.sectionOf(blockId)
      const index = owner ? sections.indexOf(owner) : -1
      if (index < 0) return
      if (!continuous && index !== sectionIndex) return goToSection(index, selector)
      if (continuous && !mountedRef.current.has(index)) return reveal(index, () => show(blockId, selector))
      const el = container.current?.querySelector(selector)
      if (el) pagesRef.current?.show(el)
    },
    [book, continuous, goToSection, reveal, sectionIndex, sections],
  )

  useEffect(() => {
    if (!goTo) return
    onNavigate?.()
    const frame = requestAnimationFrame(() => {
      if (continuous) goToSection(goTo.section, 0)
      else if (goTo.section === sectionIndex) {
        const first = container.current?.querySelector("[data-block]")
        if (first) pagesRef.current?.show(first)
      } else goToSection(goTo.section, 0)
    })
    return () => cancelAnimationFrame(frame)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [goTo])

  // Starts at the first word on the page, not the start of a paragraph carried over from the page before.
  useImperativeHandle(
    ref,
    () => ({
      passagesFromHere() {
        const view = viewport.current
        const first = pagesRef.current?.firstVisible() ?? container.current?.querySelector<HTMLElement>("[data-block]")
        const blocks = continuous ? sections.flatMap((s) => s.blocks) : section.blocks
        const shown = blocks.findIndex((b) => b.id === first?.dataset.block)
        const start = blocks.slice(Math.max(0, shown)).find((b): b is TextBlock => b.kind === "text")
        const at = start ? book.textBlocks.indexOf(start) : -1
        if (at < 0 || !view) return { passages: [], offset: 0 }
        const passages = book.textBlocks.slice(at).filter((b) => b.text.trim()).map((b) => ({ blockId: b.id as string, text: b.text }))
        const textEl = container.current?.querySelector(`[data-block-text="${CSS.escape(start!.id)}"]`)
        const box = view.getBoundingClientRect()
        const r = textEl?.getBoundingClientRect()
        const carried = r && (layout === "paged" ? r.left < box.left - 1 : r.top < box.top - 1)
        const caret = carried ? caretAt(layout === "paged" ? box.left + 4 : r.left + 4, box.top + 8) : null
        if (!textEl || !caret || !textEl.contains(caret.node) || passages[0]?.blockId !== start!.id) return { passages, offset: 0 }
        const offset = offsetWithin(textEl, caret.node, caret.offset)
        return { passages, offset: offset - (start!.text.slice(0, offset).match(/\S*$/)?.[0].length ?? 0) }
      },
    }),
    [book, continuous, layout, section, sections],
  )

  const reading = aloud && aloud.status !== "idle" ? aloud : null
  useEffect(() => {
    if (reading?.status !== "playing") return
    const { blockId, offset } = reading
    const owner = book.sectionOf(blockId)
    const index = owner ? sections.indexOf(owner) : -1
    if (index < 0) return
    const frame = requestAnimationFrame(() => {
      if ((!continuous && index !== sectionIndex) || (continuous && !mountedRef.current.has(index))) return goToSection(index, `[data-block="${CSS.escape(blockId)}"]`)
      const textEl = container.current?.querySelector(`[data-block-text="${CSS.escape(blockId)}"]`)
      const view = viewport.current
      if (!textEl || !view) return
      const target = rangeAt(textEl, offset) ?? textEl
      const r = target.getBoundingClientRect()
      const box = view.getBoundingClientRect()
      if (r.left < box.left - 1 || r.right > box.right + 1 || r.top < box.top - 1 || r.bottom > box.bottom + 1) pagesRef.current?.show(target)
    })
    return () => cancelAnimationFrame(frame)
    // Follows the voice only: a relayout or a section change must not pull the page back by itself.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reading?.status, reading?.blockId, reading?.offset])

  const tension = board.tension
  useEffect(() => {
    const span = activeCard ? board.cards[activeCard]?.span : null
    if (!activeCard || !span) return
    const frame = requestAnimationFrame(() => showBlock(span.blockId, `mark[data-cards~="${CSS.escape(activeCard)}"]`))
    return () => cancelAnimationFrame(frame)
    // Only a new active card moves the page, not every board edit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeCard])
  useEffect(() => {
    if (!tension) return
    const frame = requestAnimationFrame(() => showBlock(tension.blockId, `[data-block="${CSS.escape(tension.blockId)}"]`))
    return () => cancelAnimationFrame(frame)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tension])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return
      const target = event.target as HTMLElement
      // Page keys work from anywhere except where they already mean something: fields, popups and the desk.
      if (target.closest("input, textarea, select, [contenteditable], [role=dialog], [role=menu], [role=listbox], [role=slider], [role=radiogroup], [role=toolbar], [role=tablist], .pane-board")) return
      if (event.key === " " && target.closest("button, a, [role=button]")) return
      const forward = event.key === "ArrowRight" || event.key === "PageDown" || (event.key === " " && !event.shiftKey)
      const back = event.key === "ArrowLeft" || event.key === "PageUp" || (event.key === " " && event.shiftKey)
      if (continuous) {
        const el = viewport.current
        const line = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0
        const screen = event.key === "PageDown" || (event.key === " " && !event.shiftKey) ? 1 : event.key === "PageUp" || (event.key === " " && event.shiftKey) ? -1 : 0
        if (!el || (!line && !screen)) return
        event.preventDefault()
        onNavigate?.()
        // Most of a screen, so the last lines stay in view to read on from.
        const by = screen ? screen * el.clientHeight * 0.85 : line * parseFloat(getComputedStyle(el).fontSize) * 3
        el.scrollBy({ top: by, behavior: scrollBehavior() })
        return
      }
      if (!forward && !back) return
      event.preventDefault()
      turn(forward ? 1 : -1)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [continuous, onNavigate, turn])

  const swipe = useRef<{ x: number; y: number } | null>(null)
  const wheel = useRef({ sum: 0, last: 0, cooldown: 0 })
  const onWheel = (event: ReactWheelEvent) => {
    if (layout !== "paged") return
    const now = performance.now()
    const w = wheel.current
    if (now - w.last > 200) w.sum = 0
    w.last = now
    w.sum += Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY
    if (now < w.cooldown || Math.abs(w.sum) < 60) return
    w.cooldown = now + 450
    turn(w.sum > 0 ? 1 : -1)
    w.sum = 0
  }

  const capture = useCallback(() => {
    if (container.current) setPending(readSelection(container.current, book))
  }, [book])

  const make = useCallback(() => {
    if (!pending) return
    onMakeCard(pending)
    setPending(null)
    window.getSelection()?.removeAllRanges()
  }, [onMakeCard, pending])

  useShortcut(pending ? "mod+enter" : null, make, { description: "Make a premise card from the selection" })
  useShortcut(pending ? "enter" : null, make, { description: "Make a premise card from the selection" })

  const startDrag = (event: ReactPointerEvent<HTMLSpanElement>) => {
    if (!pending) return
    const grabbed = pending
    const handle = event.currentTarget
    let preview: ReturnType<typeof bindDragPreview> | null = null
    bindDrag(handle, event.nativeEvent, {
      threshold: dragThreshold,
      cancelOnEscape: true,
      onStart: () => {
        preview = bindDragPreview(handle, { x: event.clientX, y: event.clientY })
        preview.el.dataset.dragPreview = ""
        document.body.dataset.dragging = "card"
      },
      onMove: ({ x, y }) => preview?.move(x, y),
      onEnd: (end, canceled) => {
        preview?.remove()
        delete document.body.dataset.dragging
        if (canceled || !preview) return
        if (onDropCard(grabbed, end.clientX, end.clientY)) {
          setPending(null)
          window.getSelection()?.removeAllRanges()
        }
      },
    })
  }

  const markPress = useRef(onMarkPress)
  useLayoutEffect(() => {
    markPress.current = onMarkPress
  })
  const pressMark = useCallback((id: string) => markPress.current(id), [])

  const marks: MarkProps = {
    marks: marksByBlock,
    activeCard,
    activeBlock: activeCard ? board.cards[activeCard]?.span?.blockId ?? null : null,
    tensionCard: tension?.cardId ?? null,
    tensionBlock: tension?.blockId ?? null,
    readingId: reading?.blockId ?? null,
    readingStatus: reading?.status,
    assetUrl,
    onMarkPress: pressMark,
  }

  const last = sectionIndex === sections.length - 1
  const atStart = sectionIndex === 0 && pages.page === 0
  const atEnd = last && pages.page >= pages.count - 1

  return (
    <article
      ref={container}
      className="reader"
      data-layout={layout}
      data-columns={pages.columns}
      style={style}
      aria-label={book.book.title}
      lang={book.book.language}
      onPointerUp={capture}
      onKeyUp={(e) => e.shiftKey && capture()}
      onClick={onClick}
    >
      <div className="reader-frame">
        {layout === "paged" && (
          <button type="button" className="page-turn" data-direction="back" aria-label="Previous page" disabled={atStart} onClick={() => turn(-1)} />
        )}
        <div
          ref={viewport}
          className="reader-viewport"
          onWheel={onWheel}
          onPointerDown={(e) => {
            swipe.current = e.pointerType === "touch" ? { x: e.clientX, y: e.clientY } : null
          }}
          onPointerUp={(e) => {
            const from = swipe.current
            swipe.current = null
            if (!from || layout !== "paged" || !window.getSelection()?.isCollapsed) return
            const dx = e.clientX - from.x
            if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(e.clientY - from.y) * 1.5) turn(dx < 0 ? 1 : -1)
          }}
        >
          <div className="reader-flow">
            {(continuous || sectionIndex === 0) && (
              <header className="reader-head">
                <h1 className="reader-title">{book.book.title}</h1>
                <p className="reader-sub">{book.book.author}</p>
              </header>
            )}
            {continuous
              ? sections.map((s, index) => <SectionView key={s.id} section={s} wrap pending={!mounted.has(index)} {...marks} />)
              : <SectionView section={section} wrap={false} pending={false} {...marks} />}
          </div>
        </div>
        {layout === "paged" && (
          <button type="button" className="page-turn" data-direction="forward" aria-label="Next page" disabled={atEnd} onClick={() => turn(1)} />
        )}
        <span ref={measure} className="measure-probe" aria-hidden="true" />
        {continuous && <span className="reader-progress" aria-hidden="true" />}
      </div>

      <footer className="reader-foot">
        <span className="sr-only">{section.title}, </span>
        {layout === "paged" ? (
          <span title={`${percent}% through the book`}>
            {pages.page + 1}
            <span className="foot-of"> of {pages.count}</span>
          </span>
        ) : (
          <span>{percent}%</span>
        )}
      </footer>

      <Popover open={pending !== null} onOpenChange={(open) => !open && setPending(null)}>
        <PopoverContent anchor={pending?.range ?? null} side="top" sideOffset={10} initialFocus="none" finalFocus="none" className="slip-popover">
          <PopoverTitle className="slip-title">Index this passage</PopoverTitle>
          <PopoverDescription className="slip-quote">{pending ? pending.quote : ""}</PopoverDescription>
          <div className="slip-actions">
            <Button className="key key-primary" onClick={make} aria-keyshortcuts={makeHint.ariaKeyshortcuts}>
              Make card <kbd aria-hidden="true">{makeHint.text}</kbd>
            </Button>
            {/* Pointer only: Make card is the keyboard and agent path to the same card. */}
            <span className="key grip" aria-hidden="true" onPointerDown={startDrag}>
              <span className="grip-dots" />
              Drag to board
            </span>
          </div>
        </PopoverContent>
      </Popover>
    </article>
  )
}

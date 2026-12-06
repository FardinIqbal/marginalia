import { bindDrag, bindDragPreview, dragThreshold } from "@ui-sdk/core"
import { Button } from "@ui-sdk/react/button"
import { Popover, PopoverContent, PopoverDescription, PopoverTitle } from "@ui-sdk/react/popover"
import { useShortcut, useShortcutHint } from "@ui-sdk/react/shortcuts"
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react"
import type { BookText, Locator, TextBlock } from "../domain/book"
import type { Board } from "../domain/model"
import { scrollBehavior } from "../motion"

export type Pending = { span: Locator; quote: string; range: Range }

type Props = {
  board: Board
  text: BookText
  activeCard: string | null
  onMakeCard: (pending: Pending) => void
  onDropCard: (pending: Pending, clientX: number, clientY: number) => boolean
  onMarkPress: (cardId: string) => void
  onClick: () => void
}

type Segment = { start: number; end: number; cards: string[] }

function segments(text: string, marks: { id: string; start: number; end: number }[]): Segment[] {
  const cuts = new Set([0, text.length])
  for (const m of marks) {
    cuts.add(Math.max(0, m.start))
    cuts.add(Math.min(text.length, m.end))
  }
  const points = [...cuts].sort((a, b) => a - b)
  return points.slice(0, -1).map((start, i) => {
    const end = points[i + 1]
    return { start, end, cards: marks.filter((m) => m.start < end && m.end > start).map((m) => m.id) }
  })
}

function offsetWithin(root: Element, node: Node, offset: number) {
  const range = document.createRange()
  range.selectNodeContents(root)
  range.setEnd(node, offset)
  return range.toString().length
}

function readSelection(container: HTMLElement, book: BookText): Pending | null {
  const selection = window.getSelection()
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) return null
  const range = selection.getRangeAt(0)
  const startEl = (range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement)?.closest<HTMLElement>("[data-passage-text]")
  if (!startEl || !container.contains(startEl)) return null
  const blockId = startEl.dataset.passageText!
  const text = book.block(blockId)?.text
  if (text === undefined) return null
  let start = offsetWithin(startEl, range.startContainer, range.startOffset)
  let end = startEl.contains(range.endContainer) ? offsetWithin(startEl, range.endContainer, range.endOffset) : text.length
  while (start < end && /\s/.test(text[start])) start += 1
  while (end > start && /\s/.test(text[end - 1])) end -= 1
  if (end - start < 3) return null
  return { span: book.locatorAt(blockId, start, end), quote: text.slice(start, end), range: range.cloneRange() }
}

export function Reader({ board, text: book, activeCard, onMakeCard, onDropCard, onMarkPress, onClick }: Props) {
  const container = useRef<HTMLElement>(null)
  const [pending, setPending] = useState<Pending | null>(null)
  const makeHint = useShortcutHint("mod+enter")

  const marksByBlock = useMemo(() => {
    const map = new Map<string, { id: string; start: number; end: number }[]>()
    for (const id of board.order) {
      const span = board.cards[id].span
      if (!span) continue
      const list = map.get(span.blockId) ?? []
      list.push({ id, start: span.start, end: span.end })
      map.set(span.blockId, list)
    }
    return map
  }, [board])

  const tension = board.tension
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

  useEffect(() => {
    if (!activeCard) return
    const mark = container.current?.querySelector<HTMLElement>(`mark[data-cards~="${activeCard}"]`)
    if (!mark) return
    mark.scrollIntoView({ block: "nearest" })
  }, [activeCard])

  useEffect(() => {
    if (!tension) return
    const el = container.current?.querySelector<HTMLElement>(`[data-passage="${tension.blockId}"]`)
    el?.scrollIntoView({ block: "center", behavior: scrollBehavior() })
  }, [tension])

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

  return (
    <article ref={container} className="reader" aria-label="Republic, Book I" onPointerUp={capture} onKeyUp={(e) => e.shiftKey && capture()} onClick={onClick}>
      <header className="reader-head">
        <h1 className="reader-title">The Republic, Book I</h1>
        <p className="reader-sub">Socrates and Thrasymachus on justice as the interest of the stronger. Plato, translated by Benjamin Jowett.</p>
      </header>
      {book.book.sections.flatMap((section) => section.blocks.filter((b): b is TextBlock => b.kind === "text")).map((p) => {
        const marks = marksByBlock.get(p.id) ?? []
        const parts = segments(p.text, marks)
        return (
          <section key={p.id} className="passage" data-passage={p.id} data-speaker={p.speaker} data-tension={tension?.blockId === p.id ? "" : undefined}>
            {p.margin && (
              <span className="stephanus" aria-label={`Stephanus ${p.margin}`}>
                {p.margin}
              </span>
            )}
            {p.speaker && <span className="speaker">{p.speaker}</span>}
            <p className="passage-text" data-passage-text={p.id}>
              {parts.map((seg) => {
                const text = p.text.slice(seg.start, seg.end)
                if (!seg.cards.length) return <Fragment key={seg.start}>{text}</Fragment>
                const socratic = seg.cards.some((id) => board.cards[id]?.author === "socrates")
                return (
                  <mark
                    key={seg.start}
                    data-cards={seg.cards.join(" ")}
                    data-author={socratic ? "socrates" : "reader"}
                    data-active={activeCard && seg.cards.includes(activeCard) ? "" : undefined}
                    data-tension={tension && seg.cards.includes(tension.cardId) ? "" : undefined}
                    onClick={(e) => {
                      if (!window.getSelection()?.isCollapsed) return
                      e.stopPropagation()
                      onMarkPress(seg.cards[0])
                    }}
                  >
                    {text}
                  </mark>
                )
              })}
            </p>
          </section>
        )
      })}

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

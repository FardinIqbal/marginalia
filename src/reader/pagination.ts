import { useCallback, useLayoutEffect, useRef, useState, type RefObject } from "react"
import { scrollBehavior } from "../motion"

export type Layout = "paged" | "scrolled"

/** What to keep on screen through a relayout: an element, a page number, or the last page. */
export type Target = Element | number | "last" | null

export interface Pages {
  page: number
  count: number
  columns: 1 | 2
  turn(by: 1 | -1): "moved" | "start" | "end"
  show(target: Element | Range): void
  firstVisible(): HTMLElement | null
}

const GAP = 64

// Two pages side by side once the viewport fits two full measures, the way a book opens on a desk.
function columnsFor(viewport: HTMLElement, measure: HTMLElement): 1 | 2 {
  const one = measure.getBoundingClientRect().width
  return one > 0 && viewport.parentElement!.clientWidth >= one * 2 + GAP * 1.5 ? 2 : 1
}

/**
 * Lays a section out in CSS columns that each fill the viewport, and turns pages by scrolling the
 * viewport a whole spread at a time. `anchor` is the block to keep on screen when the layout changes.
 */
export function usePagination(
  viewportRef: RefObject<HTMLElement | null>,
  measureRef: RefObject<HTMLElement | null>,
  layout: Layout,
  relayoutKey: unknown,
  anchor: () => Target,
): Pages {
  const [page, setPage] = useState(0)
  const [count, setCount] = useState(1)
  const [columns, setColumns] = useState<1 | 2>(1)
  const pageRef = useRef(0)

  const scrollTo = useCallback(
    (next: number) => {
      const el = viewportRef.current
      if (!el) return
      if (layout === "paged") el.scrollLeft = next * (el.clientWidth + GAP)
      pageRef.current = next
      setPage(next)
    },
    [layout, viewportRef],
  )

  const pageOf = useCallback(
    (target: Element | Range) => {
      const el = viewportRef.current
      if (!el) return 0
      const left = target.getBoundingClientRect().left - el.getBoundingClientRect().left + el.scrollLeft
      return Math.max(0, Math.floor((left + 1) / (el.clientWidth + GAP)))
    },
    [viewportRef],
  )

  const measureCount = useCallback(() => {
    const el = viewportRef.current
    if (!el || layout !== "paged") return 1
    return Math.max(1, Math.round((el.scrollWidth + GAP) / (el.clientWidth + GAP)))
  }, [layout, viewportRef])

  useLayoutEffect(() => {
    const el = viewportRef.current
    const probe = measureRef.current
    if (!el || !probe) return
    const relayout = () => {
      const keep = anchor()
      // A scrolled reader keeps the anchor at the same height on screen, so a resize doesn't jump the text.
      const before = keep instanceof Element ? keep.getBoundingClientRect().top - el.getBoundingClientRect().top : 0
      const offset = Math.abs(before) < el.clientHeight ? before : 0
      setColumns(layout === "paged" ? columnsFor(el, probe) : 1)
      requestAnimationFrame(() => {
        // A fractional viewport width makes every page turn land a little further off the column edge.
        el.style.width = ""
        if (layout === "paged") el.style.width = `${Math.floor(el.getBoundingClientRect().width)}px`
        const total = measureCount()
        setCount(total)
        const wanted = keep === "last" ? total - 1 : typeof keep === "number" ? keep : keep ? pageOf(keep) : pageRef.current
        const target = Math.max(0, Math.min(wanted, total - 1))
        if (layout === "paged") el.scrollLeft = target * (el.clientWidth + GAP)
        else if (keep instanceof Element) el.scrollTop += keep.getBoundingClientRect().top - el.getBoundingClientRect().top - offset
        else if (keep === 0) el.scrollTop = 0
        pageRef.current = target
        setPage(target)
      })
    }
    relayout()
    const observer = new ResizeObserver(relayout)
    observer.observe(el.parentElement!)
    return () => observer.disconnect()
    // anchor is read fresh on each relayout and must not retrigger it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout, relayoutKey, measureCount, pageOf, viewportRef, measureRef])

  return {
    page,
    count,
    columns,
    turn(by) {
      if (layout !== "paged") return "moved"
      const next = pageRef.current + by
      if (next < 0) return "start"
      if (next >= measureCount()) return "end"
      scrollTo(next)
      return "moved"
    },
    show(target) {
      if (layout === "paged") scrollTo(pageOf(target))
      else {
        const node = target instanceof Range ? target.startContainer.parentElement : target
        if (node && viewportRef.current) scrollToward(node, viewportRef.current, "center")
      }
    },
    firstVisible() {
      const el = viewportRef.current
      if (!el) return null
      const box = el.getBoundingClientRect()
      const blocks = el.querySelectorAll<HTMLElement>("[data-block]")
      if (layout === "paged") {
        for (const block of blocks) {
          const r = block.getBoundingClientRect()
          if (r.right > box.left + 1 && r.left < box.right) return block
        }
        return null
      }
      // A scrolled reader holds the whole book, and this runs on every scroll frame, so it bisects.
      let low = 0
      let high = blocks.length
      while (low < high) {
        const mid = (low + high) >> 1
        if (blocks[mid].getBoundingClientRect().bottom > box.top + 1) high = mid
        else low = mid + 1
      }
      return blocks[low] ?? null
    },
  }
}

export const PAGE_GAP = GAP

/** Glides to a nearby target; a far one is a jump, since a long glide only blurs the text and can overshoot as the page grows. */
export function scrollToward(node: Element, viewport: HTMLElement, block: ScrollLogicalPosition) {
  const far = Math.abs(node.getBoundingClientRect().top - viewport.getBoundingClientRect().top) > viewport.clientHeight * 2
  node.scrollIntoView({ block, behavior: far ? "auto" : scrollBehavior() })
}

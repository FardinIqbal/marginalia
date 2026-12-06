import { useSyncExternalStore } from "react"
import type { BookId } from "../domain/book"

export const SECTIONS = ["home", "catalog", "all", "want", "finished"] as const
export type Section = (typeof SECTIONS)[number]

export type Route = { view: "library"; section: Section } | { view: "read"; bookId: BookId }

const SECTION_PATHS: Record<Section, string> = {
  home: "",
  catalog: "catalog",
  all: "library/all",
  want: "library/want-to-read",
  finished: "library/finished",
}

const HOME: Route = { view: "library", section: "home" }

export function parseRoute(hash: string): Route {
  const path = hash.replace(/^#\/?/, "").replace(/\/+$/, "")
  const read = /^read\/(.+)$/.exec(path)
  if (read) {
    try {
      return { view: "read", bookId: decodeURIComponent(read[1]) as BookId }
    } catch {
      return HOME
    }
  }
  const section = SECTIONS.find((s) => SECTION_PATHS[s] === path)
  return section ? { view: "library", section } : HOME
}

export function routeHref(route: Route): string {
  return route.view === "read" ? `#/read/${encodeURIComponent(route.bookId)}` : `#/${SECTION_PATHS[route.section]}`
}

let previous: Route | null = null
let current: Route | null = null
let lastHash: string | null = null

function read(): Route {
  const hash = window.location.hash
  if (hash !== lastHash) {
    if (lastHash !== null) previous = current
    lastHash = hash
    current = parseRoute(hash)
  }
  return current!
}

function subscribe(onChange: () => void) {
  window.addEventListener("hashchange", onChange)
  return () => window.removeEventListener("hashchange", onChange)
}

export function useRoute(): Route {
  return useSyncExternalStore(subscribe, read, () => HOME)
}

export function navigate(route: Route) {
  window.location.hash = routeHref(route)
}

// A step back in history when the reader was opened from the library, so the button and Back agree.
export function leaveBook() {
  if (previous?.view === "library") window.history.back()
  else navigate(HOME)
}

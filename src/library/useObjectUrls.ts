import { useLayoutEffect, useMemo } from "react"

type Entry = { url: string; users: number; timer?: ReturnType<typeof setTimeout> }

const made = new Map<Blob, Entry>()

function urlOf(blob: Blob) {
  let entry = made.get(blob)
  if (!entry) made.set(blob, (entry = { url: URL.createObjectURL(blob), users: 0 }))
  return entry.url
}

function retain(blob: Blob) {
  const entry = made.get(blob)
  if (!entry) return
  clearTimeout(entry.timer)
  entry.users += 1
}

// Revoking a beat later lets a remount (Strict Mode, or the same book opened again) keep the URL it already rendered.
function release(blob: Blob) {
  const entry = made.get(blob)
  if (!entry || --entry.users > 0) return
  entry.timer = setTimeout(() => {
    URL.revokeObjectURL(entry.url)
    made.delete(blob)
  }, 1000)
}

export function useObjectUrls(blobs: ReadonlyMap<string, Blob>): ReadonlyMap<string, string> {
  const urls = useMemo(() => new Map([...blobs].map(([key, blob]) => [key, urlOf(blob)])), [blobs])
  useLayoutEffect(() => {
    blobs.forEach(retain)
    return () => blobs.forEach(release)
  }, [blobs])
  return urls
}

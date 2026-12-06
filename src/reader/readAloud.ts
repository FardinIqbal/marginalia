import { useEffect, useState } from "react"

export interface Passage {
  blockId: string
  text: string
}

export type Aloud = { status: "idle" } | { status: "playing" | "paused"; blockId: string; offset: number }

export interface ReadAloud {
  play(passages: Passage[], offset?: number): void
  pause(): void
  resume(): void
  stop(): void
}

export const RATE = 1
const CHUNK = 220

export const speechAvailable = () => typeof window !== "undefined" && "speechSynthesis" in window && "SpeechSynthesisUtterance" in window

// Short utterances: Chrome drops an utterance that runs past about fifteen seconds.
function chunkEnd(text: string, from: number) {
  if (text.length - from <= CHUNK) return text.length
  const ahead = text.slice(from, from + CHUNK)
  const sentence = Math.max(...[". ", "? ", "! ", "; ", ": "].map((mark) => ahead.lastIndexOf(mark)))
  if (sentence > CHUNK / 3) return from + sentence + 2
  const space = ahead.lastIndexOf(" ")
  return space > 0 ? from + space + 1 : from + CHUNK
}

export function createReadAloud(synth: SpeechSynthesis, lang: string, onChange: (state: Aloud) => void): ReadAloud {
  let queue: Passage[] = []
  let index = 0
  let heard = 0
  let state: Aloud = { status: "idle" }
  // Each utterance carries the generation it was spoken in, so the events of a cancelled one are ignored.
  let generation = 0

  const set = (next: Aloud) => {
    state = next
    onChange(next)
  }

  const speak = (at: number, offset: number) => {
    let passage = queue[at]
    while (passage && offset >= passage.text.trim().length) {
      at += 1
      offset = 0
      passage = queue[at]
    }
    if (!passage) return set({ status: "idle" })
    while (/\s/.test(passage.text[offset] ?? "")) offset += 1
    const end = chunkEnd(passage.text, offset)
    const mine = ++generation
    index = at
    heard = offset
    const utterance = new SpeechSynthesisUtterance(passage.text.slice(offset, end))
    utterance.lang = lang
    utterance.rate = RATE
    utterance.onboundary = (event) => {
      if (mine === generation && event.name === "word") heard = offset + event.charIndex
    }
    utterance.onend = () => {
      if (mine === generation) speak(at, end)
    }
    utterance.onerror = (event) => {
      if (mine !== generation || event.error === "interrupted" || event.error === "canceled") return
      generation += 1
      set({ status: "idle" })
    }
    set({ status: "playing", blockId: passage.blockId, offset })
    synth.speak(utterance)
  }

  const halt = () => {
    generation += 1
    synth.cancel()
  }

  return {
    play(passages, offset = 0) {
      halt()
      queue = passages
      speak(0, offset)
    },
    // speechSynthesis.pause() is unreliable in Chrome on Linux and Android, so pausing cancels and resume starts again at the last word heard.
    pause() {
      if (state.status !== "playing") return
      halt()
      set({ status: "paused", blockId: state.blockId, offset: heard })
    },
    resume() {
      if (state.status === "paused") speak(index, state.offset)
    },
    stop() {
      halt()
      queue = []
      if (state.status !== "idle") set({ status: "idle" })
    },
  }
}

export function useReadAloud(lang: string): { aloud: Aloud; controls: ReadAloud | null } {
  const [aloud, setAloud] = useState<Aloud>({ status: "idle" })
  const [controls] = useState(() => (speechAvailable() ? createReadAloud(window.speechSynthesis, lang, setAloud) : null))
  useEffect(() => {
    if (!controls) return
    const stop = () => controls.stop()
    window.addEventListener("pagehide", stop)
    return () => {
      window.removeEventListener("pagehide", stop)
      stop()
    }
  }, [controls])
  return { aloud, controls }
}

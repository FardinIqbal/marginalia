import { act, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, test } from "vitest"
import { agent } from "../agent/bridge"
import { republic } from "../books/republic"
import { createReadAloud, type Aloud } from "./readAloud"

class FakeUtterance {
  lang = ""
  rate = 1
  onend: (() => void) | null = null
  onerror: ((event: { error: string }) => void) | null = null
  onboundary: ((event: { name: string; charIndex: number }) => void) | null = null
  text: string
  constructor(text: string) {
    this.text = text
  }
}

// Behaves like the browsers we ship to: cancel fires error and end on the utterance it cuts off.
function fakeSynth() {
  const synth = {
    spoken: [] as FakeUtterance[],
    cancels: 0,
    speaking: null as FakeUtterance | null,
    speak(u: FakeUtterance) {
      synth.spoken.push(u)
      synth.speaking = u
    },
    cancel() {
      synth.cancels += 1
      const cut = synth.speaking
      synth.speaking = null
      cut?.onerror?.({ error: "interrupted" })
      cut?.onend?.()
    },
    finish() {
      const done = synth.speaking!
      synth.speaking = null
      done.onend?.()
    },
  }
  return synth
}

let synth: ReturnType<typeof fakeSynth>
beforeEach(() => {
  synth = fakeSynth()
  Object.assign(globalThis, { SpeechSynthesisUtterance: FakeUtterance })
  Object.defineProperty(window, "speechSynthesis", { value: synth, configurable: true })
})
afterEach(() => {
  delete (window as { speechSynthesis?: unknown }).speechSynthesis
  delete (globalThis as { SpeechSynthesisUtterance?: unknown }).SpeechSynthesisUtterance
})

const passages = [
  { blockId: "a", text: "First block." },
  { blockId: "b", text: "Second block, with a few more words in it." },
  { blockId: "c", text: "Third block." },
]

function controller() {
  const states: Aloud[] = []
  const speech = createReadAloud(synth as unknown as SpeechSynthesis, "en", (s) => states.push(s))
  return { speech, states, last: () => states.at(-1) }
}

describe("read aloud", () => {
  test("speaks block after block in order, then goes idle", () => {
    const { speech, last } = controller()
    speech.play(passages)
    const heard: string[] = []
    while (synth.speaking) {
      heard.push(`${(last() as { blockId: string }).blockId}: ${synth.speaking.text}`)
      synth.finish()
    }
    expect(heard).toEqual(["a: First block.", "b: Second block, with a few more words in it.", "c: Third block."])
    expect(last()).toEqual({ status: "idle" })
  })

  test("pause stops the voice, and resume starts again at the last word heard", () => {
    const { speech, last } = controller()
    speech.play(passages)
    synth.finish()
    const word = passages[1].text.indexOf("a few")
    synth.speaking!.onboundary!({ name: "word", charIndex: word })
    speech.pause()

    expect(synth.speaking).toBeNull()
    expect(last()).toEqual({ status: "paused", blockId: "b", offset: word })
    expect(synth.spoken).toHaveLength(2)

    speech.resume()
    expect(synth.speaking!.text).toBe("a few more words in it.")
    expect(last()).toMatchObject({ status: "playing", blockId: "b" })
    synth.finish()
    expect(synth.speaking!.text).toBe("Third block.")
  })

  test("stop cancels the voice and nothing more is spoken", () => {
    const { speech, last } = controller()
    speech.play(passages)
    speech.stop()
    expect(synth.speaking).toBeNull()
    expect(last()).toEqual({ status: "idle" })
    expect(synth.spoken).toHaveLength(1)
    speech.resume()
    expect(synth.spoken).toHaveLength(1)
  })

  test("splits a long block into short utterances that stay on that block", () => {
    const { speech, states } = controller()
    const long = Array.from({ length: 12 }, (_, i) => `Sentence number ${i + 1} goes on for a little while.`).join(" ")
    speech.play([{ blockId: "long", text: long }])
    const parts: string[] = []
    while (synth.speaking) {
      parts.push(synth.speaking.text)
      synth.finish()
    }
    expect(parts.length).toBeGreaterThan(1)
    expect(parts.every((p) => p.length <= 220)).toBe(true)
    expect(parts.join(" ").replace(/\s+/g, " ").trim()).toBe(long)
    expect(states.filter((s) => s.status === "playing").every((s) => s.status === "playing" && s.blockId === "long")).toBe(true)
  })
})

describe("read aloud in the reader", () => {
  test("highlights each block as it is read, pauses, and stops when the reader turns the page", async () => {
    localStorage.clear()
    window.location.hash = "#/read/republic-1"
    const { App } = await import("../App")
    render(<App />)
    const blocks = republic.sections[0].blocks
    const reading = () => [...document.querySelectorAll("[data-reading]")].map((el) => `${el.getAttribute("data-block")} ${el.getAttribute("data-reading")}`)

    const listen = await screen.findByRole("button", { name: "Read aloud" })
    expect(agent.snapshot().map((entry) => ("label" in entry ? entry.label : null))).toContain("Read aloud")
    fireEvent.click(listen)
    const order = [reading()]
    while (order.length < 3) {
      act(() => synth.finish())
      if (reading()[0] !== order.at(-1)![0]) order.push(reading())
    }
    expect(order).toEqual(blocks.slice(0, 3).map((b) => [`${b.id} playing`]))

    fireEvent.click(listen)
    expect(reading()).toEqual([`${blocks[2].id} paused`])
    expect(synth.speaking).toBeNull()
    fireEvent.click(listen)
    expect(reading()).toEqual([`${blocks[2].id} playing`])

    const spoken = synth.spoken.length
    fireEvent.keyDown(document.body, { key: "ArrowRight" })
    expect(reading()).toEqual([])
    expect(synth.speaking).toBeNull()
    expect(synth.spoken).toHaveLength(spoken)
  })

  test("falls silent when the book closes", async () => {
    window.location.hash = "#/read/republic-1"
    const { App } = await import("../App")
    const view = render(<App />)
    fireEvent.click(await screen.findByRole("button", { name: "Read aloud" }))
    expect(synth.speaking).not.toBeNull()
    const spoken = synth.spoken.length
    view.unmount()
    expect(synth.speaking).toBeNull()
    expect(synth.spoken).toHaveLength(spoken)
  })

  test("is not offered where the browser cannot speak", async () => {
    delete (window as { speechSynthesis?: unknown }).speechSynthesis
    window.location.hash = "#/read/republic-1"
    const { App } = await import("../App")
    render(<App />)
    await screen.findByRole("button", { name: "Reading settings" })
    expect(screen.queryByRole("button", { name: "Read aloud" })).toBeNull()
  })
})

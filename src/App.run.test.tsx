import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { beforeEach, expect, test, vi } from "vitest"
import type { Agent } from "./agent/bridge"
import type { SocraticRunner } from "./agent/runner"

let release = () => {}

vi.mock("./agent/pick", () => ({
  pickRunner: async (agent: Agent): Promise<SocraticRunner> => ({
    name: "scripted",
    async challenge() {
      const ref = "Argument board"
      const quote = "considers his own good in what he prescribes"
      const first = await agent.act({ steps: [{ ref, action: "addCard", args: [{ id: "s1", quote, x: 900, y: 100, tag: "counterexample", author: "socrates" }] }] })
      if (!first.ok) throw new Error(first.error?.message)
      await new Promise<void>((resolve) => (release = resolve))
      const rest = await agent.act({
        steps: [
          { ref, action: "connect", args: ["s1", "c1", "contradicts", "socrates"] },
          { ref, action: "markTension", args: [{ cardId: "s1", targetId: "c1", question: "Does a physician seek his own good?" }] },
        ],
      })
      if (!rest.ok) throw new Error(rest.error?.message)
      return { runner: "scripted", question: "Does a physician seek his own good?", targetId: "c1", cardId: "s1" }
    },
  }),
}))

const { App } = await import("./App")
const saved = () => JSON.parse(localStorage.getItem("marginalia:board:v1")!)

beforeEach(() => {
  localStorage.clear()
  window.location.hash = "#/read/republic-1"
})

test("the desk holds still while Socrates works, so one undo takes back his whole move", async () => {
  render(<App />)
  const before = saved()
  const challenge = await screen.findByRole("button", { name: "Challenge my board" })
  await waitFor(() => expect(challenge.hasAttribute("disabled")).toBe(false))
  fireEvent.click(challenge)

  await waitFor(() => expect(Object.keys(saved().cards)).toContain("s1"))
  expect(document.querySelector(".pane-board")!.getAttribute("aria-busy")).toBe("true")
  expect(screen.getByRole("button", { name: "Undo" }).getAttribute("aria-disabled")).toBe("true")
  fireEvent.keyDown(document.body, { key: "z", code: "KeyZ", ctrlKey: true, metaKey: true })
  const c2 = screen.getByRole("button", { name: /^Assumption c2/ })
  fireEvent.keyDown(c2, { key: "t" })
  expect(Object.keys(saved().cards)).toContain("s1")
  expect(saved().cards.c2.tag).toBe("assumption")
  expect(within(document.querySelector<HTMLElement>(".pane-board")!).getByRole("status").textContent).toBe("Socrates is at the desk. Wait for his question.")

  release()
  await screen.findByRole("complementary", { name: "Socrates asks" }, { timeout: 5000 })
  await waitFor(() => expect(document.querySelector(".pane-board")!.hasAttribute("aria-busy")).toBe(false))

  fireEvent.click(screen.getByRole("button", { name: "Undo" }))
  expect(saved()).toEqual(before)
  // The wait for Socrates's note alone may take 5 s on a loaded machine, so the test needs more than the default.
}, 15_000)

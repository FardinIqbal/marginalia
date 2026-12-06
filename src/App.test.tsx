import { render, screen, waitFor } from "@testing-library/react"
import { beforeEach, expect, test } from "vitest"
import { App } from "./App"
import { agent } from "./agent/bridge"

beforeEach(() => localStorage.clear())

const board = () => JSON.parse(localStorage.getItem("marginalia:board:v1") ?? "null")

test("an agent can find and use every control on the desk", async () => {
  render(<App />)

  const components = agent.snapshot().filter((entry) => !entry.offPage && entry.component !== "more")
  for (const entry of components) expect(entry.label, `${entry.component} ${entry.ref} has no name`).toBeTruthy()
  const labels = components.map((entry) => entry.label)
  for (const label of ["Desk keys", "Arrow ink", "Challenge my board", "Sound", "Resize the reader and the board", "Argument board"]) {
    expect(labels, `${label} is missing from the snapshot`).toContain(label)
  }

  const result = await agent.act({
    steps: [
      { ref: "Arrow ink", action: "setValue", args: ["contradicts"] },
      { ref: "Sound", action: "setChecked", args: [false] },
    ],
  })
  expect(result.ok, result.error?.message).toBe(true)
  expect(screen.getByRole("radio", { name: "contradicts" }).getAttribute("aria-checked")).toBe("true")
  expect(localStorage.getItem("marginalia:muted")).toBe("1")

  const challenge = await agent.act({ steps: [{ ref: "Challenge my board", action: "press" }] })
  expect(challenge.ok, challenge.error?.message).toBe(true)
  await screen.findByRole("complementary", { name: "Socrates asks" })
  expect(Object.keys(board().cards)).toContain("s1")
  expect(screen.getByRole("status").textContent).toMatch(/^Socrates asks: \S/)
  await waitFor(() => expect(screen.getByRole("button", { name: "Challenge my board" }).hasAttribute("aria-busy")).toBe(false))

  const undo = await agent.act({ steps: [{ ref: "Desk keys", action: "press", args: ["Undo"] }] })
  expect(undo.ok, undo.error?.message).toBe(true)
  expect(Object.keys(board().cards)).not.toContain("s1")
  expect(board().tension).toBeNull()
})

test("clearing the desk needs a person", async () => {
  render(<App />)
  const before = Object.keys(board()?.cards ?? {})

  const result = await agent.act({ steps: [{ ref: "Desk keys", action: "press", args: ["Clear desk"] }] })
  expect(result.ok).toBe(false)
  expect(result.error?.message).toMatch(/person/i)
  expect(Object.keys(board()?.cards ?? {})).toEqual(before)
})

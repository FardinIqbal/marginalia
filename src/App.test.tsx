import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { beforeEach, expect, test } from "vitest"
import { App } from "./App"
import { agent } from "./agent/bridge"

beforeEach(() => {
  localStorage.clear()
  window.location.hash = "#/read/republic-1"
})

const board = () => JSON.parse(localStorage.getItem("marginalia:board:v1") ?? "null")

// The runner loads, and its run drives the board through the agent bridge; on a busy machine either takes longer than the 1s default wait.
const socratesReady = () =>
  waitFor(() => expect((screen.getByRole("button", { name: "Challenge my board" }) as HTMLButtonElement).disabled).toBe(false), { timeout: 5000 })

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
      { ref: "Sound", action: "setPressed", args: [false] },
    ],
  })
  expect(result.ok, result.error?.message).toBe(true)
  expect(screen.getByRole("radio", { name: "contradicts" }).getAttribute("aria-checked")).toBe("true")
  expect(localStorage.getItem("marginalia:muted")).toBe("1")

  await socratesReady()
  const challenge = await agent.act({ steps: [{ ref: "Challenge my board", action: "press" }] })
  expect(challenge.ok, challenge.error?.message).toBe(true)
  await screen.findByRole("complementary", { name: "Socrates asks" }, { timeout: 5000 })
  expect(Object.keys(board().cards)).toContain("s1")
  expect(within(document.querySelector<HTMLElement>(".pane-board")!).getByRole("status").textContent).toMatch(/^Socrates asks: \S/)
  await waitFor(() => expect(screen.getByRole("button", { name: "Challenge my board" }).hasAttribute("aria-busy")).toBe(false))

  const undo = await agent.act({ steps: [{ ref: "Desk keys", action: "press", args: ["Undo"] }] })
  expect(undo.ok, undo.error?.message).toBe(true)
  expect(Object.keys(board().cards)).not.toContain("s1")
  expect(board().tension).toBeNull()
})

test("Socrates' note folds out of the way and opens again", async () => {
  render(<App />)
  await socratesReady()
  const challenge = await agent.act({ steps: [{ ref: "Challenge my board", action: "press" }] })
  expect(challenge.ok, challenge.error?.message).toBe(true)
  const slip = await screen.findByRole("complementary", { name: "Socrates asks" }, { timeout: 5000 })
  const question = board().tension!.question
  expect(within(slip).getByText(question)).toBeTruthy()

  fireEvent.click(within(slip).getByRole("button", { name: "Fold" }))
  const unfold = within(slip).getByRole("button", { name: "Unfold" })
  expect(unfold.getAttribute("aria-expanded")).toBe("false")
  expect(within(slip).getByText(question).closest("[hidden]")).not.toBeNull()
  expect(board().tension?.question).toBe(question)

  fireEvent.click(unfold)
  expect(within(slip).getByRole("button", { name: "Fold" }).getAttribute("aria-expanded")).toBe("true")
  expect(within(slip).getByText(question).closest("[hidden]")).toBeNull()
})

test("clearing the desk needs a person", async () => {
  render(<App />)
  const before = Object.keys(board()?.cards ?? {})

  const result = await agent.act({ steps: [{ ref: "Desk keys", action: "press", args: ["Clear desk"] }] })
  expect(result.ok).toBe(false)
  expect(result.error?.message).toMatch(/person/i)
  expect(Object.keys(board()?.cards ?? {})).toEqual(before)
})

test("the keys on a card stay out of the desk until asked for", async () => {
  render(<App />)

  expect(screen.queryByText("Follow an arrow forward or back")).toBeNull()
  fireEvent.click(await screen.findByRole("button", { name: "Keys on a card" }))
  const keys = await screen.findByRole("dialog", { name: "Keys on a card" })
  expect(within(keys).getByText("Follow an arrow forward or back")).toBeTruthy()
  expect(agent.snapshot().map((entry) => entry.label)).toContain("Keys on a card")
})

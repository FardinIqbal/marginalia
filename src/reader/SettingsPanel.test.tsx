import { render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { createAgent } from "@ui-sdk/react/agent"
import { useState } from "react"
import { describe, expect, test, vi } from "vitest"
import { DEFAULT_SETTINGS, type ReadingSettings } from "./settings"
import { SettingsPanel } from "./SettingsPanel"

const agent = createAgent()

function Harness({ initial = DEFAULT_SETTINGS, onChange }: { initial?: ReadingSettings; onChange: (patch: Partial<ReadingSettings>) => void }) {
  const [settings, setSettings] = useState(initial)
  return (
    <SettingsPanel
      settings={settings}
      onChange={(patch) => {
        onChange(patch)
        setSettings((current) => ({ ...current, ...patch }))
      }}
    />
  )
}

async function openPanel(initial?: ReadingSettings) {
  const onChange = vi.fn()
  const user = userEvent.setup()
  render(<Harness initial={initial} onChange={onChange} />)
  await user.click(screen.getByRole("button", { name: "Reading settings" }))
  const panel = await screen.findByRole("dialog", { name: "Reading settings" })
  return { onChange, user, panel }
}

test("the trigger shows a small and a large A and is named Reading settings", () => {
  render(<SettingsPanel settings={DEFAULT_SETTINGS} onChange={() => {}} />)
  const trigger = screen.getByRole("button", { name: "Reading settings" })
  expect(trigger.textContent).toBe("AA")
  expect(screen.queryByRole("dialog")).toBeNull()
})

describe("each control sends its patch", () => {
  test.each([
    ["Font", "Hyperlegible", { font: "hyperlegible" }],
    ["Font", "Sans", { font: "sans" }],
    ["Line spacing", "Loose", { leading: "loose" }],
    ["Line spacing", "Tight", { leading: "tight" }],
    ["Line length", "Wide", { measure: "wide" }],
    ["Line length", "Narrow", { measure: "narrow" }],
    ["Theme", "Sepia", { theme: "sepia" }],
    ["Theme", "Dark", { theme: "dark" }],
    ["Layout", "Scroll", { layout: "scrolled" }],
  ] as const)("%s: %s", async (group, option, patch) => {
    const { onChange, user, panel } = await openPanel()
    const radio = within(within(panel).getByRole("radiogroup", { name: group })).getByRole("radio", { name: option })
    await user.click(radio)
    expect(onChange).toHaveBeenLastCalledWith(patch)
    expect(radio.getAttribute("aria-checked")).toBe("true")
  })

  test("each group shows the current setting as checked", async () => {
    const { panel } = await openPanel({ ...DEFAULT_SETTINGS, font: "sans", leading: "loose", measure: "wide", theme: "sepia", layout: "scrolled" })
    const checked = within(panel)
      .getAllByRole("radio")
      .filter((radio) => radio.getAttribute("aria-checked") === "true")
      .map((radio) => radio.textContent)
    expect(checked).toEqual(["Sans", "Loose", "Wide", "Sepia", "Scroll"])
  })

  test("Layout: Pages", async () => {
    const { onChange, user, panel } = await openPanel({ ...DEFAULT_SETTINGS, layout: "scrolled" })
    await user.click(within(panel).getByRole("radio", { name: "Pages" }))
    expect(onChange).toHaveBeenLastCalledWith({ layout: "paged" })
  })

  test("Justify: Space turns it off and on", async () => {
    const { onChange, user, panel } = await openPanel()
    const justify = within(panel).getByRole("switch", { name: "Justify" })
    expect(justify.getAttribute("aria-checked")).toBe("true")
    justify.focus()
    await user.keyboard(" ")
    expect(onChange).toHaveBeenLastCalledWith({ justify: false })
    await user.keyboard(" ")
    expect(onChange).toHaveBeenLastCalledWith({ justify: true })
  })

  test("Size: A+ and A− step by one pixel", async () => {
    const { onChange, user, panel } = await openPanel()
    const size = within(panel).getByRole<HTMLInputElement>("textbox", { name: "Size" })
    expect(size.value).toBe("19")
    await user.click(within(panel).getByRole("button", { name: "Larger text" }))
    expect(onChange).toHaveBeenLastCalledWith({ size: 20 })
    expect(size.value).toBe("20")
    await user.click(within(panel).getByRole("button", { name: "Smaller text" }))
    await user.click(within(panel).getByRole("button", { name: "Smaller text" }))
    expect(onChange).toHaveBeenLastCalledWith({ size: 18 })
    expect(size.value).toBe("18")
  })

  test.each([
    [14, "Smaller text", "Larger text"],
    [28, "Larger text", "Smaller text"],
  ] as const)("Size: at %ipx, %s is disabled", async (limit, stuck, free) => {
    const { onChange, user, panel } = await openPanel({ ...DEFAULT_SETTINGS, size: limit })
    const stuckButton = within(panel).getByRole("button", { name: stuck })
    expect(stuckButton.hasAttribute("data-disabled")).toBe(true)
    await user.click(stuckButton)
    expect(onChange).not.toHaveBeenCalled()
    expect(within(panel).getByRole("button", { name: free }).hasAttribute("data-disabled")).toBe(false)
  })
})

test("each font option is set in its own face", async () => {
  const { panel } = await openPanel()
  const fonts = within(within(panel).getByRole("radiogroup", { name: "Font" }))
  expect(fonts.getByRole("radio", { name: "Serif" }).style.fontFamily).toBe("var(--serif)")
  expect(fonts.getByRole("radio", { name: "Sans" }).style.fontFamily).toBe("var(--sans)")
  expect(fonts.getByRole("radio", { name: "Hyperlegible" }).style.fontFamily).toContain("Atkinson Hyperlegible")
})

test("an agent can find and change every setting", async () => {
  const onChange = vi.fn()
  render(<Harness onChange={onChange} />)

  const opened = await agent.act({ steps: [{ ref: "Reading settings", action: "press" }] })
  expect(opened.ok, opened.error?.message).toBe(true)
  await screen.findByRole("dialog", { name: "Reading settings" })

  const components = agent.snapshot().filter((entry) => !entry.offPage && entry.component !== "more")
  for (const entry of components) expect(entry.label, `${entry.component} ${entry.ref} has no name`).toBeTruthy()
  const labels = components.map((entry) => entry.label)
  for (const label of ["Reading settings", "Font", "Size", "Line spacing", "Line length", "Justify", "Theme", "Layout"]) {
    expect(labels, `${label} is missing from the snapshot`).toContain(label)
  }

  const result = await agent.act({
    steps: [
      { ref: "Font", action: "setValue", args: ["hyperlegible"] },
      { ref: "Size", action: "setValue", args: [23] },
      { ref: "Line spacing", action: "setValue", args: ["loose"] },
      { ref: "Line length", action: "setValue", args: ["narrow"] },
      { ref: "Justify", action: "setChecked", args: [false] },
      { ref: "Theme", action: "setValue", args: ["dark"] },
      { ref: "Layout", action: "setValue", args: ["scrolled"] },
    ],
  })
  expect(result.ok, result.error?.message).toBe(true)
  expect(Object.assign({}, ...onChange.mock.calls.map(([patch]) => patch))).toEqual({
    font: "hyperlegible",
    size: 23,
    leading: "loose",
    measure: "narrow",
    justify: false,
    theme: "dark",
    layout: "scrolled",
  })
})

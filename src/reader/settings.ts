import "@fontsource/atkinson-hyperlegible"
import "@fontsource/atkinson-hyperlegible/400-italic.css"
import "@fontsource/atkinson-hyperlegible/700.css"
import "./settings.css"
import { useCallback, useEffect, useState, type CSSProperties } from "react"

type Option = { label: string }
type CssOption = Option & { css: string }

export const FONTS = {
  serif: { label: "Serif", css: "var(--serif)" },
  sans: { label: "Sans", css: "var(--sans)" },
  hyperlegible: { label: "Hyperlegible", css: '"Atkinson Hyperlegible", var(--sans)' },
} as const satisfies Record<string, CssOption>

export const LEADINGS = {
  tight: { label: "Tight", css: "1.45" },
  normal: { label: "Normal", css: "1.65" },
  loose: { label: "Loose", css: "1.9" },
} as const satisfies Record<string, CssOption>

export const MEASURES = {
  narrow: { label: "Narrow", css: "52ch" },
  medium: { label: "Medium", css: "64ch" },
  wide: { label: "Wide", css: "74ch" },
} as const satisfies Record<string, CssOption>

export const THEMES = {
  light: { label: "Light" },
  sepia: { label: "Sepia" },
  dark: { label: "Dark" },
} as const satisfies Record<string, Option>

export const LAYOUTS = {
  scrolled: { label: "Scroll" },
  paged: { label: "Pages" },
} as const satisfies Record<string, Option>

const JUSTIFY = {
  on: { align: "justify", hyphens: "auto" },
  off: { align: "start", hyphens: "manual" },
} as const

export const SIZE = { min: 14, max: 28 } as const

export type ReadingSettings = {
  font: keyof typeof FONTS
  size: number
  leading: keyof typeof LEADINGS
  measure: keyof typeof MEASURES
  justify: boolean
  theme: keyof typeof THEMES
  layout: keyof typeof LAYOUTS
}

export const DEFAULT_SETTINGS: ReadingSettings = {
  font: "serif",
  size: 19,
  leading: "normal",
  measure: "medium",
  justify: true,
  theme: "light",
  layout: "scrolled",
}

const oneOf = <K extends string>(table: Record<K, unknown>, value: unknown, fallback: K): K =>
  typeof value === "string" && Object.hasOwn(table, value) ? (value as K) : fallback

const sizeOf = (value: unknown): number =>
  typeof value === "number" && Number.isInteger(value) && value >= SIZE.min && value <= SIZE.max ? value : DEFAULT_SETTINGS.size

export function parseSettings(value: unknown): ReadingSettings {
  const raw: Record<string, unknown> = typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {}
  return {
    font: oneOf(FONTS, raw.font, DEFAULT_SETTINGS.font),
    size: sizeOf(raw.size),
    leading: oneOf(LEADINGS, raw.leading, DEFAULT_SETTINGS.leading),
    measure: oneOf(MEASURES, raw.measure, DEFAULT_SETTINGS.measure),
    justify: typeof raw.justify === "boolean" ? raw.justify : DEFAULT_SETTINGS.justify,
    theme: oneOf(THEMES, raw.theme, DEFAULT_SETTINGS.theme),
    layout: oneOf(LAYOUTS, raw.layout, DEFAULT_SETTINGS.layout),
  }
}

export const STORAGE_KEY = "marginalia:reading:v2"
// v1 saved every setting on first load, so its layout records the old default, not a choice.
const V1_KEY = "marginalia:reading:v1"

export function loadSettings(): ReadingSettings {
  try {
    const stored = localStorage.getItem(STORAGE_KEY)
    if (stored !== null) return parseSettings(JSON.parse(stored))
    const old = localStorage.getItem(V1_KEY)
    if (old === null) return DEFAULT_SETTINGS
    const { layout: _layout, ...kept } = JSON.parse(old) ?? {}
    return parseSettings(kept)
  } catch {
    return DEFAULT_SETTINGS
  }
}

function saveSettings(settings: ReadingSettings) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings))
  } catch {
    // Private windows and full quotas refuse writes; the settings still hold for this visit.
  }
}

export function useReadingSettings(): [ReadingSettings, (patch: Partial<ReadingSettings>) => void] {
  const [settings, setSettings] = useState(loadSettings)
  useEffect(() => saveSettings(settings), [settings])
  const update = useCallback((patch: Partial<ReadingSettings>) => setSettings((current) => ({ ...current, ...patch })), [])
  return [settings, update]
}

type ReadVar = "--read-font" | "--read-size" | "--read-leading" | "--read-measure" | "--read-align" | "--read-hyphens"

export function readingStyle(settings: ReadingSettings): Record<ReadVar, string> & CSSProperties {
  const justify = JUSTIFY[settings.justify ? "on" : "off"]
  return {
    "--read-font": FONTS[settings.font].css,
    "--read-size": `${settings.size}px`,
    "--read-leading": LEADINGS[settings.leading].css,
    "--read-measure": MEASURES[settings.measure].css,
    "--read-align": justify.align,
    "--read-hyphens": justify.hyphens,
  }
}

export const THEME_COLOR: Record<ReadingSettings["theme"], string> = { light: "#ffffff", sepia: "#f9efdb", dark: "#0f0f0f" }

export function applyTheme(theme: ReadingSettings["theme"]) {
  document.documentElement.dataset.theme = theme
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", THEME_COLOR[theme])
}

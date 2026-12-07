/// <reference types="node" />
import { act, renderHook } from "@testing-library/react"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { afterEach, describe, expect, test, vi } from "vitest"
import { applyTheme, DEFAULT_SETTINGS, loadSettings, THEME_COLOR, parseSettings, readingStyle, STORAGE_KEY, useReadingSettings, type ReadingSettings } from "./settings"

// Vitest empties CSS modules, ?raw included, so the stylesheets are read from disk.
const sibling = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url).href), "utf8")
const indexCss = sibling("../index.css")
const geistCss = sibling("../geist.css")
const settingsCss = sibling("./settings.css")

afterEach(() => {
  localStorage.clear()
  vi.restoreAllMocks()
})

describe("parseSettings", () => {
  const custom: ReadingSettings = { font: "hyperlegible", size: 24, leading: "loose", measure: "narrow", justify: false, theme: "dark", layout: "scrolled" }

  test("keeps every valid field", () => {
    expect(parseSettings(custom)).toEqual(custom)
  })

  test.each([null, undefined, "serif", 19, [], true])("falls back to the defaults for %j", (value) => {
    expect(parseSettings(value)).toEqual(DEFAULT_SETTINGS)
  })

  test.each([
    ["font", "comic"],
    ["font", "toString"],
    ["size", 13],
    ["size", 29],
    ["size", 19.5],
    ["size", "24"],
    ["size", Number.NaN],
    ["leading", 1.6],
    ["measure", "huge"],
    ["justify", "false"],
    ["theme", "solarized"],
    ["layout", null],
  ] as const)("a bad %s (%j) falls back to its default and leaves the rest alone", (field, bad) => {
    expect(parseSettings({ ...custom, [field]: bad })).toEqual({ ...custom, [field]: DEFAULT_SETTINGS[field] })
  })

  test("accepts the size limits", () => {
    expect(parseSettings({ size: 14 }).size).toBe(14)
    expect(parseSettings({ size: 28 }).size).toBe(28)
  })
})

describe("useReadingSettings", () => {
  test("starts from the defaults with nothing stored", () => {
    const { result } = renderHook(() => useReadingSettings())
    expect(result.current[0]).toEqual(DEFAULT_SETTINGS)
  })

  test("a change is stored and the next visit reads it back", () => {
    const first = renderHook(() => useReadingSettings())
    act(() => first.result.current[1]({ theme: "sepia", size: 22 }))
    expect(first.result.current[0]).toEqual({ ...DEFAULT_SETTINGS, theme: "sepia", size: 22 })
    first.unmount()

    expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).toEqual({ ...DEFAULT_SETTINGS, theme: "sepia", size: 22 })
    const next = renderHook(() => useReadingSettings())
    expect(next.result.current[0]).toEqual({ ...DEFAULT_SETTINGS, theme: "sepia", size: 22 })
  })

  test("stored data that is not JSON reads as the defaults", () => {
    localStorage.setItem(STORAGE_KEY, "{not json")
    const { result } = renderHook(() => useReadingSettings())
    expect(result.current[0]).toEqual(DEFAULT_SETTINGS)
  })

  test("stored data with one bad field keeps the good ones", () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ font: "sans", size: 900 }))
    const { result } = renderHook(() => useReadingSettings())
    expect(result.current[0]).toEqual({ ...DEFAULT_SETTINGS, font: "sans" })
  })

  test("still works when storage throws", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("blocked", "SecurityError")
    })
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError")
    })
    const { result } = renderHook(() => useReadingSettings())
    expect(result.current[0]).toEqual(DEFAULT_SETTINGS)
    act(() => result.current[1]({ justify: false }))
    expect(result.current[0].justify).toBe(false)
  })
})

describe("readingStyle", () => {
  test("maps each setting to the reader's custom properties", () => {
    expect(readingStyle({ ...DEFAULT_SETTINGS, font: "hyperlegible", size: 22, leading: "tight", measure: "narrow", justify: true })).toEqual({
      "--read-font": '"Atkinson Hyperlegible", var(--sans)',
      "--read-size": "22px",
      "--read-leading": "1.45",
      "--read-measure": "52ch",
      "--read-align": "justify",
      "--read-hyphens": "auto",
    })
  })

  test("ragged text turns hyphenation off", () => {
    const style = readingStyle({ ...DEFAULT_SETTINGS, justify: false, font: "sans", measure: "wide", leading: "loose" })
    expect(style["--read-align"]).toBe("start")
    expect(style["--read-hyphens"]).toBe("manual")
    expect(style["--read-font"]).toBe("var(--sans)")
    expect(style["--read-measure"]).toBe("74ch")
    expect(style["--read-leading"]).toBe("1.9")
  })
})

test("applyTheme puts the theme on the root element", () => {
  applyTheme("dark")
  expect(document.documentElement.dataset.theme).toBe("dark")
  applyTheme("light")
  expect(document.documentElement.dataset.theme).toBe("light")
})

test("applyTheme paints the browser bar the theme's page color", () => {
  const meta = document.head.appendChild(Object.assign(document.createElement("meta"), { name: "theme-color" }))
  applyTheme("sepia")
  expect(meta.content).toBe(THEME_COLOR.sepia)
  applyTheme("dark")
  expect(meta.content).toBe(THEME_COLOR.dark)
  meta.remove()
})

type Tokens = Record<string, string>
type Rgb = [number, number, number]

const tokensOf = (block: string): Tokens => Object.fromEntries([...block.matchAll(/--([\w-]+):\s*([^;]+);/g)].map(([, name, value]) => [name, value.trim()]))
const blockOf = (css: string, selector: string) => tokensOf(css.match(new RegExp(`${selector.replace(/[[\]"]/g, "\\$&")}\\s*\\{([^}]*)\\}`))?.[1] ?? "")
const themeBlock = (name: string) => settingsCss.match(new RegExp(`:root\\[data-theme="${name}"\\]\\s*\\{([^}]*)\\}`))![1]

const light: Tokens = { ...blockOf(geistCss, ":root"), ...blockOf(indexCss, ":root") }
const themes: Record<string, Tokens> = {
  light,
  dark: { ...light, ...blockOf(geistCss, ':root[data-theme="dark"]'), ...tokensOf(themeBlock("dark")) },
  sepia: { ...light, ...tokensOf(themeBlock("sepia")) },
}
const scaleTokens = Object.keys(blockOf(geistCss, ":root")).filter((name) => /^ds-(background|gray)-/.test(name))

const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
const toGamma = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055)

function oklabToRgb([L, a, b]: Rgb): Rgb {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ].map((c) => toGamma(Math.min(1, Math.max(0, c)))) as Rgb
}

function rgbToOklab(rgb: Rgb): Rgb {
  const [r, g, b] = rgb.map(toLinear)
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s]
}

// Reads the color forms the stylesheets use: hex, oklch(), var() and color-mix().
function color(value: string, tokens: Tokens): Rgb {
  const v = value.trim()
  const ref = v.match(/^var\(--([\w-]+)\)$/)
  if (ref) return color(tokens[ref[1]] ?? "", tokens)
  const hex = v.match(/^#([0-9a-f]{6})(?:[0-9a-f]{2})?$/i)
  if (hex) return [0, 2, 4].map((at) => parseInt(hex[1].slice(at, at + 2), 16) / 255) as Rgb
  const lch = v.match(/^oklch\(([\d.]+) ([\d.]+) ([\d.]+)\)$/)
  if (lch) {
    const [L, C, H] = lch.slice(1).map(Number)
    return oklabToRgb([L, C * Math.cos((H * Math.PI) / 180), C * Math.sin((H * Math.PI) / 180)])
  }
  const mix = v.match(/^color-mix\(in (oklch|srgb), (.+) ([\d.]+)%, (.+)\)$/)
  if (mix) {
    const [, space, first, share, second] = mix
    const t = Number(share) / 100
    const [one, two] = [color(first, tokens), color(second, tokens)]
    if (space === "srgb") return one.map((c, i) => c * t + two[i] * (1 - t)) as Rgb
    const [x, y] = [rgbToOklab(one), rgbToOklab(two)]
    return oklabToRgb(x.map((c, i) => c * t + y[i] * (1 - t)) as Rgb)
  }
  throw new Error(`Not a color this test reads: ${value}`)
}

const luminance = (rgb: Rgb) => {
  const [r, g, b] = rgb.map(toLinear)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

const contrast = (one: Rgb, two: Rgb) => {
  const [hi, lo] = [luminance(one), luminance(two)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

const PAIRS = [
  ["foreground", "background", 4.5],
  ["foreground", "surface", 4.5],
  ["foreground", "muted", 4.5],
  ["foreground", "selection", 4.5],
  ["muted-foreground", "background", 4.5],
  ["muted-foreground", "surface", 4.5],
  ["muted-foreground", "muted", 4.5],
  ["ink-2", "background", 4.5],
  ["ink-2", "surface", 4.5],
  ["control", "background", 3],
  ["control", "surface", 3],
  ["danger", "background", 4.5],
] as const

describe("themes", () => {
  test("sepia and dark are defined", () => {
    expect([...settingsCss.matchAll(/:root\[data-theme="(\w+)"\]\s*\{/g)].map(([, name]) => name).sort()).toEqual(["dark", "sepia"])
  })

  test.each(Object.keys(themes))("%s theme-color matches its background", (name) => {
    const meta = color(THEME_COLOR[name as keyof typeof THEME_COLOR], {})
    expect(Math.abs(luminance(meta) - luminance(color("var(--background)", themes[name])))).toBeLessThan(0.01)
  })

  test.each(["dark", "sepia"])("%s restates the whole gray scale", (name) => {
    const own = name === "dark" ? { ...blockOf(geistCss, ':root[data-theme="dark"]'), ...tokensOf(themeBlock(name)) } : tokensOf(themeBlock(name))
    expect(Object.keys(own)).toEqual(expect.arrayContaining(scaleTokens))
    expect(themeBlock(name)).toMatch(/color-scheme:/)
  })

  test.each(
    Object.keys(themes).flatMap((name) => PAIRS.filter(([fg, bg]) => themes[name][fg] && themes[name][bg]).map(([fg, bg, min]) => [name, fg, bg, min] as const)),
  )("%s: %s on %s reaches %s:1", (name, fg, bg, min) => {
    expect(contrast(color(`var(--${fg})`, themes[name]), color(`var(--${bg})`, themes[name]))).toBeGreaterThanOrEqual(min)
  })
})

test("scroll is the default, and settings saved before it keep everything but the old default layout", () => {
  localStorage.clear()
  expect(loadSettings().layout).toBe("scrolled")
  localStorage.setItem("marginalia:reading:v1", JSON.stringify({ ...DEFAULT_SETTINGS, theme: "sepia", size: 22, layout: "paged" }))
  expect(loadSettings()).toEqual({ ...DEFAULT_SETTINGS, theme: "sepia", size: 22, layout: "scrolled" })
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...DEFAULT_SETTINGS, layout: "paged" }))
  expect(loadSettings().layout).toBe("paged")
  localStorage.clear()
})

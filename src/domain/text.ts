import raw from "./passages.json"
import type { PassageId, Span } from "./model"

export type Speaker = "Socrates" | "Thrasymachus" | "Polemarchus" | "Cleitophon" | "Glaucon" | "Narrator"

export interface Passage {
  id: PassageId
  speaker: Speaker
  stephanus: string
  text: string
}

export const passages = raw as Passage[]

const byId = new Map(passages.map((p) => [p.id as string, p]))

export function passage(id: string): Passage {
  const found = byId.get(id)
  if (!found) throw new Error(`No passage "${id}".`)
  return found
}

export const quoteOf = (span: Span) => passage(span.passageId).text.slice(span.start, span.end)

export function spanOf(passageId: string, phrase: string): Span {
  const p = passage(passageId)
  const start = p.text.indexOf(phrase)
  if (start < 0) throw new Error(`"${phrase}" is not in ${passageId}.`)
  return { passageId: p.id, start, end: start + phrase.length }
}

export function locateQuote(quote: string): Span | null {
  const wanted = quote.trim().replace(/^[“"‘']+|[”"’']+$/g, "")
  if (wanted.split(/\s+/).length < 3) return null
  const p = passages.find((candidate) => candidate.text.includes(wanted))
  return p ? spanOf(p.id, wanted) : null
}

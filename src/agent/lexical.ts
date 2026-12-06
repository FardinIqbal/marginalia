import type { BookText, Locator } from "../domain/book"
import type { Board, Card } from "../domain/model"
import type { CounterQuote } from "./counterQuotes"

const STOP = new Set(
  "about above after again against also among another anything because been before being below between both cannot could does doing down during each either else even ever every from further have having here hers herself himself into itself just least less like made make many more most much must myself neither never none nothing once only other ought ourselves over own same says shall should since some such than that their theirs them themselves then there these they thing things this those though through thus till under until upon very want well were what when where whether which while whom whose will with within without would your yours yourself yourselves said says tell told".split(
    " ",
  ),
)

const CONTRAST = /\b(but|yet|however|although|though|whereas|nevertheless|nonetheless|instead|rather|unless|otherwise|contrary|except)\b/gi
const NEGATION = /\b(not|no|never|nor|none|nothing|neither|cannot|without)\b|n['’]t\b/gi

const stem = (word: string) => {
  const bare = word.replace(/['’]s$/, "")
  const cut = bare.replace(/(ing|ed|es|s)$/, "")
  return cut.length >= 4 ? cut : bare
}

function contentWords(text: string) {
  const found = new Map<string, string>()
  for (const word of text.toLowerCase().match(/[a-z][a-z'’]+/g) ?? []) {
    if (word.length < 4 || STOP.has(word)) continue
    const key = stem(word)
    if (!found.has(key)) found.set(key, word)
  }
  return found
}

const count = (text: string, pattern: RegExp) => text.match(pattern)?.length ?? 0

function sentences(text: string) {
  const found: { start: number; end: number }[] = []
  for (const m of text.matchAll(/[^.!?;]+(?:[.!?;]+["”’')\]]*|$)/g)) {
    let start = m.index
    let end = m.index + m[0].length
    while (start < end && /[\s"“‘'(]/.test(text[start])) start += 1
    while (end > start && /[\s;]/.test(text[end - 1])) end -= 1
    const words = text.slice(start, end).split(/\s+/).length
    if (words >= 6 && words <= 60) found.push({ start, end })
  }
  return found
}

function question(target: Card, word: string | undefined, contrasts: boolean) {
  if (!word) return `What would card ${target.id} have to give up for this passage to be true?`
  if (contrasts) return `This passage speaks of “${word}” too, and not as your card does. Can both be true?`
  return `Both speak of “${word}”. Does the book agree with your card, or only seem to?`
}

// Plain lexical signals: a sentence that shares the card's words wins first, then contrast and negation, then nearness.
export function lexicalCounter(text: BookText, board: Board, target: Card): CounterQuote | null {
  const cards = board.order.map((id) => board.cards[id])
  const spans = cards.flatMap((c) => c.span ?? [])
  const loose = cards.filter((c) => !c.span && c.quote.trim().length >= 12).map((c) => c.quote.trim().toLowerCase())
  const taken = (blockId: string, start: number, end: number, sentence: string) =>
    spans.some((s) => s.blockId === blockId && s.start < end && start < s.end) || loose.some((q) => sentence.toLowerCase().includes(q) || q.includes(sentence.toLowerCase()))

  const index = new Map(text.textBlocks.map((b, i) => [b.id as string, i]))
  const home = target.span ?? text.locate(target.quote)
  const at = home ? index.get(home.blockId) : undefined
  const vocabulary = contentWords(target.quote)

  type Scored = { span: Locator; shared: string[]; contrasts: boolean; score: number; distance: number }
  let best: Scored | null = null
  const rank = (s: Scored) => [s.shared.length ? 1 : 0, s.score, -s.distance]
  const better = (a: Scored, b: Scored | null) => {
    if (!b) return true
    const [x, y] = [rank(a), rank(b)]
    const i = x.findIndex((v, n) => v !== y[n])
    return i >= 0 && x[i] > y[i]
  }

  text.textBlocks.forEach((block, i) => {
    if (block.role === "heading") return
    for (const { start, end } of sentences(block.text)) {
      const sentence = block.text.slice(start, end)
      if (taken(block.id, start, end, sentence)) continue
      const words = contentWords(sentence)
      const shared = [...vocabulary.keys()].filter((k) => words.has(k)).map((k) => words.get(k)!)
      const contrast = Math.min(2, count(sentence, CONTRAST))
      const negation = Math.min(2, count(sentence, NEGATION))
      const distance = at === undefined ? 0 : Math.abs(i - at)
      const score = 3 * shared.length + 2 * contrast + negation + 2 / (1 + distance / 10)
      const scored = { span: text.locatorAt(block.id, start, end), shared, contrasts: contrast + negation > 0, score, distance }
      if (better(scored, best)) best = scored
    }
  })

  const found = best as Scored | null
  if (!found) return null
  const word = [...found.shared].sort((a, b) => b.length - a.length)[0]
  return { span: found.span, question: question(target, word, found.contrasts) }
}

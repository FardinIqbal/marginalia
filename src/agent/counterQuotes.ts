import { republic } from "../books/republic"
import { indexBook, type Locator } from "../domain/book"

// The Republic's own counter-quotes, chosen by hand. Every other book gets lexical picks.
export const republicText = indexBook(republic)

export interface CounterQuote {
  span: Locator
  question: string
}

export interface CuratedQuote extends CounterQuote {
  keywords: string[]
}

function spanOf(blockId: string, phrase: string): Locator {
  const span = republicText.locate(phrase)
  if (span?.blockId !== blockId) throw new Error(`"${phrase}" is not in ${blockId}.`)
  return span
}

const entry = (blockId: string, phrase: string, keywords: string[], question: string): CuratedQuote => ({
  span: spanOf(blockId, phrase),
  keywords,
  question,
})

export const counterQuotes: CuratedQuote[] = [
  entry(
    "p043",
    "Then justice, according to your argument, is not only obedience to the interest of the stronger but the reverse?",
    ["stronger", "interest", "obey", "obedience", "rulers", "laws", "subjects", "err", "mistake", "government"],
    "If rulers can mistake their own interest and subjects must obey every law, does your justice not sometimes serve the weaker?",
  ),
  entry(
    "p091",
    "no physician, in so far as he is a physician, considers his own good in what he prescribes, but the good of his patient",
    ["physician", "art", "ruler", "rule", "good", "profit", "skill", "own"],
    "If every art serves its subject and not its practitioner, what makes ruling the one art that serves itself?",
  ),
  entry(
    "p089",
    "no science or art considers or enjoins the interest of the stronger or superior, but only the interest of the subject and weaker",
    ["stronger", "superior", "weaker", "subject", "science", "art", "interest", "advantage"],
    "Can a ruler, strictly so called, rule for his own advantage and still be practising the art of ruling?",
  ),
  entry(
    "p107",
    "the art of the shepherd is concerned only with the good of his subjects",
    ["shepherd", "sheep", "fatten", "master", "flock", "tend", "subjects"],
    "Does the shepherd, as shepherd, tend the flock for the table or for the sheep?",
  ),
  entry(
    "p109",
    "do men never take them willingly without payment, unless under the idea that they govern for the advantage not of themselves but of others?",
    ["pay", "payment", "wages", "office", "money", "govern", "willingly", "reward", "honour"],
    "If ruling profited the ruler, why must rulers be paid to take office?",
  ),
  entry(
    "p175",
    "the just does not desire more than his like but more than his unlike, whereas the unjust desires more than both his like and his unlike",
    ["more", "outdo", "gain", "excess", "desire", "wise", "unjust", "injustice", "virtue", "wisdom"],
    "Does the skilled musician try to outdo another musician in tuning a lyre, or only the unskilled one?",
  ),
  entry(
    "p233",
    "whether you think that a state, or an army, or a band of robbers and thieves, or any other gang of evil-doers could act at all if they injured one another?",
    ["power", "strong", "strength", "state", "army", "act", "together", "robbers", "perfect", "injustice"],
    "If even thieves need some justice among themselves to act at all, can perfect injustice be strength?",
  ),
  entry(
    "p237",
    "injustice creates divisions and hatreds and fighting, and justice imparts harmony and friendship",
    ["harmony", "friendship", "divisions", "fighting", "unity", "hatred", "enemies", "faction"],
    "Where injustice divides a city against itself, which side is truly the stronger?",
  ),
  entry(
    "p289",
    "has not the soul an end which nothing else can fulfil?",
    ["happy", "happiness", "live", "life", "soul", "profitable", "miserable", "well", "blessed"],
    "If justice is the excellence of the soul, can the unjust man live well?",
  ),
]

export const THESIS = spanOf("p020", "justice is nothing else than the interest of the stronger")

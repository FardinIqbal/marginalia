import { textBlock, type Book, type BookId, type SectionId } from "../domain/book"
import raw from "./republic.json"

interface Passage {
  id: string
  speaker: string
  stephanus: string
  text: string
}

export const REPUBLIC_ID = "republic-1" as BookId

export const republic: Book = {
  id: REPUBLIC_ID,
  title: "The Republic, Book I",
  author: "Plato, translated by Benjamin Jowett",
  language: "en",
  source: "builtin",
  sections: [
    {
      id: "book-1" as SectionId,
      title: "Book I",
      blocks: (raw as Passage[]).map((p) =>
        textBlock(p.id, [{ text: p.text }], { margin: p.stephanus, speaker: p.speaker === "Narrator" ? undefined : p.speaker }),
      ),
    },
  ],
}

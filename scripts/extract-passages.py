"""Extract the Thrasymachus exchange (Republic 336b-354c) from Project Gutenberg #1497.

Usage: python3 -I scripts/extract-passages.py <path to pg1497.txt> > src/domain/passages.json

The wording is copied verbatim; only line wrapping is joined. Speakers come from
explicit tags ("I said", "said Polemarchus") and otherwise from alternation.
Stephanus markers are interpolated between known landmarks, so they are approximate.
"""

import json
import re
import sys

START = "Several times in the course of the discussion Thrasymachus"
END = "nor\ncan I say whether the just man is happy or unhappy."

NAMES = ["Thrasymachus", "Polemarchus", "Cleitophon", "Glaucon"]

LANDMARKS = [
    ("Several times in the course of the discussion", 336.2),
    ("I proclaim that justice is nothing else than the", 338.6),
    ("I will; and first tell me, Do you admit that it is just for subjects", 339.2),
    ("Yes, said Cleitophon, interposing", 340.0),
    ("You argue like an informer, Socrates", 340.8),
    ("When we had got to this point in the argument", 343.0),
    ("Then why in the case of lesser offices", 345.9),
    ("Well, then, Thrasymachus, I said, suppose you begin", 348.3),
    ("You are very kind, I said; and would you have the goodness", 351.6),
    ("May we not say that this is the end of a pruning-hook?", 353.0),
    ("For which I am indebted to you", 354.3),
]

SOCRATES = re.compile(r"\b(I said|I replied|I answered|said I|I asked|I rejoined|I retorted)\b")
HE = re.compile(r"\b([Hh]e roared|he said|he replied|he answered|he rejoined|he retorted|he asked|he cried|he exclaimed)\b")
NARRATION = (
    "Several times in the course",
    "I was panic-stricken",
    "Thrasymachus made all these admissions",
    "Thrasymachus, after making an attempt",
    "I saw that he was eager",
    "Glaucon and the rest of the company",
)


# Socrates turns from Thrasymachus to Glaucon for p130-p142 (346e-348b).
GLAUCON_INTERLUDE = range(129, 142)


def stephanus(value: float) -> str:
    page = int(value)
    section = "abcde"[min(4, int(round((value - page) * 5)))]
    return f"{page}{section}"


def main(path: str) -> None:
    raw = open(path, encoding="utf-8").read().replace("\r\n", "\n")
    begin = raw.index(START)
    end = raw.index(END, begin) + len(END)
    chunk = raw[begin:end]
    paragraphs = [" ".join(p.split()) for p in chunk.split("\n\n") if p.strip()]

    anchors = []
    for needle, value in LANDMARKS:
        for index, text in enumerate(paragraphs):
            if needle in text:
                anchors.append((index, value))
                break
        else:
            sys.exit(f"landmark not found: {needle}")
    anchors.sort()

    def place(index: int) -> float:
        lower = max((a for a in anchors if a[0] <= index), default=anchors[0])
        upper = min((a for a in anchors if a[0] >= index), default=anchors[-1])
        if upper[0] == lower[0]:
            return lower[1]
        t = (index - lower[0]) / (upper[0] - lower[0])
        return lower[1] + t * (upper[1] - lower[1])

    interlocutor = "Thrasymachus"
    previous = "Narrator"
    passages = []
    for index, text in enumerate(paragraphs):
        head = text[:220]
        named = next(
            (
                name
                for name in NAMES
                if re.search(rf"(said|replied|answered|interposing|interposed|rejoined|cried) {name}\b|\b{name}(,| ) ?(said|replied|interposing|interposed|answered)", head)
            ),
            None,
        )
        s = SOCRATES.search(head)
        h = HE.search(head)
        if text.startswith(NARRATION):
            speaker = "Narrator"
        elif named and (not s or head.find(named) < s.start()):
            speaker = named
            interlocutor = "Thrasymachus"
        elif s and (not h or s.start() < h.start()):
            speaker = "Socrates"
        elif h or previous == "Socrates":
            speaker = "Glaucon" if index in GLAUCON_INTERLUDE else interlocutor
        else:
            speaker = "Socrates"
        previous = speaker
        passages.append(
            {
                "id": f"p{index + 1:03d}",
                "speaker": speaker,
                "stephanus": stephanus(place(index)),
                "text": text,
            }
        )

    json.dump(passages, sys.stdout, ensure_ascii=False, indent=1)
    sys.stdout.write("\n")


if __name__ == "__main__":
    main(sys.argv[1])

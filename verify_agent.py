"""Keep saved annotations anchored to the same ordered paragraph IDs."""
import json
import unittest
from pathlib import Path


def valid(rows):
    return len(rows) == 311 and all(
        row["id"] == f"p{number:03d}" and row["text"].strip()
        for number, row in enumerate(rows, 1)
    )


class Anchors(unittest.TestCase):
    def test_republic(self):
        rows = json.loads(Path("src/books/republic.json").read_text())
        self.assertTrue(valid(rows))
        self.assertFalse(valid([rows[1], *rows[1:]]))
        self.assertFalse(valid(rows[:-1]))
        self.assertFalse(valid([{**rows[0], "text": " "}, *rows[1:]]))


if __name__ == "__main__":
    unittest.main()

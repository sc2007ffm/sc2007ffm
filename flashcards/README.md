# PDF Flashcards

A small website that turns a PDF of topics and questions into flashcards.

- **Upload** a PDF (or paste text). The page reads it in your browser with PDF.js; nothing is uploaded to a server.
- **Review** the cards it found, grouped by topic. Edit, add or delete cards before studying.
- **Study** with flip cards, a topic filter, shuffle, "only cards I don't know yet", and answer-first mode.
  Keyboard: `Space` flips the card, `1` marks it as still learning, `2` marks it as known.
- Decks are saved in your browser (localStorage) and can be exported or imported as JSON.

## Recognised formats

| What | Examples |
|---|---|
| Topics | `Topic 1: Cells`, `Chapter 2 – Genetics`, `# Heading`, ALL CAPS lines, headings in a larger font |
| Questions | `Q: …`, `Question 3: …`, `1. What is …?`, any line ending in `?` |
| Answers | `A: …`, `Answer: …`, or the text after a question |
| Glossary | `Term: definition`, `Term – definition` |
| Multiple choice | `a) …` options stay on the front of the card |

Scanned PDFs (images only) contain no text, so they can't be read.

## Run it

It is a static site with no build step. Open `index.html` in a browser, or serve the folder:

```bash
python3 -m http.server --directory flashcards 8000
```

To publish it, enable GitHub Pages for this repository and open `/flashcards/`.

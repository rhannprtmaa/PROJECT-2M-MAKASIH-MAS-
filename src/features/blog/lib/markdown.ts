export type MarkdownBlock =
  | { type: 'heading'; level: 2 | 3; text: string }
  | { type: 'paragraph'; text: string }
  | { type: 'list'; ordered: boolean; items: string[] }
  | { type: 'quote'; text: string }

const HEADING_2 = /^##\s+(.+)$/
const HEADING_3 = /^###\s+(.+)$/
const UNORDERED = /^[-*]\s+(.+)$/
const ORDERED = /^\d+\.\s+(.+)$/
const QUOTE = /^>\s?(.*)$/

/**
 * Parser Markdown-lite untuk konten artikel:
 * heading (## / ###), paragraf, daftar (- atau 1.), dan kutipan (>).
 */
export function parseMarkdown(markdown: string): MarkdownBlock[] {
  const blocks: MarkdownBlock[] = []
  const lines = markdown.replace(/\r\n/g, '\n').split('\n')
  let index = 0

  while (index < lines.length) {
    const line = lines[index]?.trim() ?? ''

    if (!line) {
      index += 1
      continue
    }

    const h2 = line.match(HEADING_2)
    if (h2?.[1]) {
      blocks.push({ type: 'heading', level: 2, text: h2[1].trim() })
      index += 1
      continue
    }

    const h3 = line.match(HEADING_3)
    if (h3?.[1]) {
      blocks.push({ type: 'heading', level: 3, text: h3[1].trim() })
      index += 1
      continue
    }

    if (QUOTE.test(line)) {
      const quoteLines: string[] = []
      while (index < lines.length && QUOTE.test(lines[index]?.trim() ?? '')) {
        quoteLines.push((lines[index]?.trim() ?? '').replace(QUOTE, '$1'))
        index += 1
      }
      blocks.push({ type: 'quote', text: quoteLines.join(' ').trim() })
      continue
    }

    if (UNORDERED.test(line)) {
      const items: string[] = []
      while (index < lines.length && UNORDERED.test(lines[index]?.trim() ?? '')) {
        items.push((lines[index]?.trim() ?? '').replace(UNORDERED, '$1'))
        index += 1
      }
      blocks.push({ type: 'list', ordered: false, items })
      continue
    }

    if (ORDERED.test(line)) {
      const items: string[] = []
      while (index < lines.length && ORDERED.test(lines[index]?.trim() ?? '')) {
        items.push((lines[index]?.trim() ?? '').replace(ORDERED, '$1'))
        index += 1
      }
      blocks.push({ type: 'list', ordered: true, items })
      continue
    }

    const paragraph: string[] = [line]
    index += 1
    while (index < lines.length) {
      const next = lines[index]?.trim() ?? ''
      if (
        !next ||
        HEADING_2.test(next) ||
        HEADING_3.test(next) ||
        QUOTE.test(next) ||
        UNORDERED.test(next) ||
        ORDERED.test(next)
      ) {
        break
      }
      paragraph.push(next)
      index += 1
    }
    blocks.push({ type: 'paragraph', text: paragraph.join(' ') })
  }

  return blocks
}

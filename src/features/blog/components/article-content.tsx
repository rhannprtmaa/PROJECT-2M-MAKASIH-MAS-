import { Fragment, useMemo, type ReactNode } from 'react'
import { parseMarkdown } from '../lib/markdown'

function renderInline(text: string): ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`)/g)
  return parts.map((part, index) => {
    if (!part) return null
    if (part.startsWith('**') && part.endsWith('**')) {
      return (
        <strong key={index} className="font-semibold text-ink">
          {part.slice(2, -2)}
        </strong>
      )
    }
    if (part.startsWith('*') && part.endsWith('*')) {
      return (
        <em key={index} className="italic">
          {part.slice(1, -1)}
        </em>
      )
    }
    if (part.startsWith('`') && part.endsWith('`')) {
      return (
        <code
          key={index}
          className="rounded bg-tint-soft px-1.5 py-0.5 text-[0.9em] font-medium text-primary"
        >
          {part.slice(1, -1)}
        </code>
      )
    }
    return <Fragment key={index}>{part}</Fragment>
  })
}

export function ArticleContent({ content }: { content: string }) {
  const blocks = useMemo(() => parseMarkdown(content), [content])

  return (
    <div className="text-[17px] leading-8 text-ink/90">
      {blocks.map((block, index) => {
        if (block.type === 'heading') {
          if (block.level === 2) {
            return (
              <h2
                key={index}
                className="mb-4 mt-11 text-[26px] font-bold leading-[1.2] tracking-[-0.025em] text-ink first:mt-0 sm:text-[30px]"
              >
                {renderInline(block.text)}
              </h2>
            )
          }
          return (
            <h3
              key={index}
              className="mb-3 mt-8 text-[21px] font-semibold leading-snug tracking-[-0.015em] text-ink first:mt-0"
            >
              {renderInline(block.text)}
            </h3>
          )
        }

        if (block.type === 'quote') {
          return (
            <blockquote
              key={index}
              className="my-8 rounded-r-2xl border-l-4 border-primary bg-tint/70 px-6 py-5 text-[19px] font-medium leading-8 text-primary"
            >
              {renderInline(block.text)}
            </blockquote>
          )
        }

        if (block.type === 'list') {
          if (block.ordered) {
            return (
              <ol key={index} className="mb-6 space-y-3">
                {block.items.map((item, itemIndex) => (
                  <li key={itemIndex} className="flex gap-3">
                    <span className="mt-1 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-tint text-xs font-semibold text-primary">
                      {itemIndex + 1}
                    </span>
                    <span>{renderInline(item)}</span>
                  </li>
                ))}
              </ol>
            )
          }
          return (
            <ul key={index} className="mb-6 space-y-3">
              {block.items.map((item, itemIndex) => (
                <li key={itemIndex} className="flex gap-3">
                  <span
                    aria-hidden="true"
                    className="mt-[13px] h-1.5 w-1.5 shrink-0 rounded-full bg-primary"
                  />
                  <span>{renderInline(item)}</span>
                </li>
              ))}
            </ul>
          )
        }

        return (
          <p key={index} className="mb-6 last:mb-0">
            {renderInline(block.text)}
          </p>
        )
      })}
    </div>
  )
}

import type { ReactNode } from 'react';

interface SafeMarkdownProps {
  content: string;
  className?: string;
}

function isSafeHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function renderInline(text: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  // Matches: [label](url), **bold**, __bold__, *italic*, _italic_, `code`
  const tokenRegex =
    /(\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|\*\*([^*]+)\*\*|__([^_]+)__|`([^`]+)`|\*([^*\n]+)\*|_([^_\n]+)_)/g;

  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }

    const key = `${keyPrefix}-${idx++}`;
    if (match[2] && match[3] && isSafeHttpUrl(match[3])) {
      nodes.push(
        <a
          key={key}
          href={match[3]}
          target="_blank"
          rel="noopener noreferrer"
          className="text-orange-600 dark:text-orange-400 underline underline-offset-2 hover:text-orange-700 dark:hover:text-orange-300"
        >
          {match[2]}
        </a>
      );
    } else if (match[4] || match[5]) {
      nodes.push(
        <strong key={key} className="font-semibold text-stone-900 dark:text-stone-50">
          {match[4] || match[5]}
        </strong>
      );
    } else if (match[6]) {
      nodes.push(
        <code
          key={key}
          className="px-1.5 py-0.5 rounded bg-stone-100 dark:bg-stone-800 font-mono text-[12px] text-stone-800 dark:text-stone-200"
        >
          {match[6]}
        </code>
      );
    } else if (match[7] || match[8]) {
      nodes.push(
        <em key={key} className="italic">
          {match[7] || match[8]}
        </em>
      );
    } else {
      nodes.push(match[0]);
    }

    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return nodes;
}

export function SafeMarkdown({ content, className = '' }: SafeMarkdownProps) {
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  const blocks: ReactNode[] = [];

  let i = 0;
  let blockKey = 0;

  while (i < lines.length) {
    const rawLine = lines[i];
    const trimmed = rawLine.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push(
        <hr
          key={`hr-${blockKey++}`}
          className="my-4 border-stone-200 dark:border-stone-800"
        />
      );
      i++;
      continue;
    }

    // Headings (#, ##, ###, ####)
    const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const text = headingMatch[2].trim();
      const k = `h-${blockKey++}`;
      if (level === 1) {
        blocks.push(
          <h2
            key={k}
            className="font-editorial text-xl sm:text-2xl font-semibold text-stone-900 dark:text-stone-50 mt-4 mb-2 leading-snug"
          >
            {renderInline(text, k)}
          </h2>
        );
      } else if (level === 2) {
        blocks.push(
          <h3
            key={k}
            className="font-editorial text-lg sm:text-xl font-semibold text-stone-900 dark:text-stone-50 mt-5 mb-2 leading-snug"
          >
            {renderInline(text, k)}
          </h3>
        );
      } else if (level === 3) {
        blocks.push(
          <h4
            key={k}
            className="text-sm font-semibold uppercase tracking-wide text-orange-700 dark:text-orange-400 mt-4 mb-1.5"
          >
            {renderInline(text, k)}
          </h4>
        );
      } else {
        blocks.push(
          <h5
            key={k}
            className="text-sm font-semibold text-stone-900 dark:text-stone-100 mt-3 mb-1"
          >
            {renderInline(text, k)}
          </h5>
        );
      }
      i++;
      continue;
    }

    // Blockquote
    if (trimmed.startsWith('> ')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('> ')) {
        quoteLines.push(lines[i].trim().slice(2));
        i++;
      }
      const k = `q-${blockKey++}`;
      blocks.push(
        <blockquote
          key={k}
          className="my-3 px-4 py-2.5 rounded-xl bg-stone-50 dark:bg-stone-900/70 border border-stone-200/80 dark:border-stone-800 text-stone-700 dark:text-stone-300 text-[13px] leading-relaxed"
        >
          {renderInline(quoteLines.join(' '), k)}
        </blockquote>
      );
      continue;
    }

    // Unordered list (- item or * item)
    if (/^[-*•]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*•]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-*•]\s+/, ''));
        i++;
      }
      const k = `ul-${blockKey++}`;
      blocks.push(
        <ul key={k} className="my-2 space-y-1.5 pl-5 list-disc marker:text-orange-500">
          {items.map((item, idx) => (
            <li key={`${k}-${idx}`} className="text-sm leading-relaxed text-stone-800 dark:text-stone-200">
              {renderInline(item, `${k}-${idx}`)}
            </li>
          ))}
        </ul>
      );
      continue;
    }

    // Ordered list (1. item)
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+\.\s+/, ''));
        i++;
      }
      const k = `ol-${blockKey++}`;
      blocks.push(
        <ol
          key={k}
          className="my-2.5 space-y-2.5 pl-5 list-decimal marker:font-semibold marker:text-orange-600 dark:marker:text-orange-400"
        >
          {items.map((item, idx) => (
            <li
              key={`${k}-${idx}`}
              className="text-sm leading-relaxed text-stone-800 dark:text-stone-200 pl-1"
            >
              {renderInline(item, `${k}-${idx}`)}
            </li>
          ))}
        </ol>
      );
      continue;
    }

    // Paragraph (collect contiguous plain lines)
    const paraLines: string[] = [];
    while (i < lines.length) {
      const cur = lines[i].trim();
      if (
        !cur ||
        /^#{1,4}\s+/.test(cur) ||
        /^[-*•]\s+/.test(cur) ||
        /^\d+\.\s+/.test(cur) ||
        /^(-{3,}|\*{3,}|_{3,})$/.test(cur) ||
        cur.startsWith('> ')
      ) {
        break;
      }
      paraLines.push(cur);
      i++;
    }
    const k = `p-${blockKey++}`;
    blocks.push(
      <p key={k} className="text-sm leading-relaxed text-stone-800 dark:text-stone-200 my-2">
        {renderInline(paraLines.join(' '), k)}
      </p>
    );
  }

  return <div className={`space-y-1 ${className}`}>{blocks}</div>;
}

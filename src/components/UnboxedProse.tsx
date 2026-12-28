import React from 'react';
import { ExternalLink, CheckSquare, Square as SquareIcon } from 'lucide-react';
import { cleanCellText, parseMarkdownBlocks, MarkdownBlock } from '../utils/deliverableParser';

function isSafeHttpUrl(raw?: string): boolean {
  if (!raw) return false;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

/**
 * Strips outer markdown code fences (```markdown ... ``` or ```md ... ```) so prose
 * always renders as clean headings, paragraphs, and bullets on the open page.
 */
export function stripOuterCodeFence(raw: string): string {
  let text = String(raw || '').trim();
  const fenceMatch = text.match(/^```(?:markdown|md|text)?\s*\n([\s\S]*?)(?:\n```\s*)?$/i);
  if (fenceMatch && fenceMatch[1]) {
    text = fenceMatch[1].trim();
  }
  return text;
}

/**
 * Strips raw inline URLs, redundant grounding headings, and repeated "Verified information"
 * labels from response body prose so grounded answers read cleanly and sources live in the footer.
 */
export function cleanGroundedProseForDisplay(
  raw: string,
  options?: { stripUrls?: boolean; stripSourceSections?: boolean }
): string {
  const stripUrls = options?.stripUrls ?? true;
  const stripSourceSections = options?.stripSourceSections ?? true;

  let text = stripOuterCodeFence(raw);
  if (!text) return '';

  text = text
    .replace(
      /^#\s*(?:Google Search Grounded Research|Live Web Search Research)\s*\n+/i,
      ''
    )
    .replace(/^\*\*Source Status:\*\*[^\n]*\n+/gim, '')
    .replace(/^\*\*Query:\*\*[^\n]*\n+/gim, '')
    .replace(/^##\s*Verified Findings\s*\n+/gim, '');

  if (stripSourceSections) {
    text = text
      .replace(
        /\n+##\s*(?:Grounding Sources|Sources Checked Online|Sources)\s*\n[\s\S]*$/i,
        ''
      )
      .replace(/\n+Sources checked online:\s*\n[\s\S]*$/i, '');
  }

  // Never repeat "Verified information" inside body prose/headings (it renders once at top)
  text = text
    .replace(/\(\s*Verified information\s*\)/gi, '')
    .replace(/\[\s*Verified information\s*\]/gi, '')
    .replace(/\*\*Verified information\*\*\s*[:\-—·]?\s*/gi, '')
    .replace(/(^|\n)(#{1,4}\s*)Verified information\s*[:\-—·]?\s*/gi, '$1$2')
    .replace(/(^|[\s(>])Verified information\s*(?=[.,;:\-—)\n]|$)/gi, '$1');

  // Normalize any stray "(illustrative example)s" or "(estimated projection)s" into clean English phrases
  text = text
    .replace(/\(\s*illustrative example\s*\)s\b/gi, 'illustrative examples')
    .replace(/\(\s*estimated projection\s*\)s\b/gi, 'estimated projections')
    .replace(/\(\s*user-provided information\s*\)s\b/gi, 'user-provided information');

  // Never render fake literal bracketed website preview/download links in Markdown prose
  text = text
    .replace(
      /`?\[([^\]]*(?:open\s+(?:live\s+)?preview|view\s+preview|launch\s+preview|preview\s+website)[^\]]*)\](?:\([^)]*\))?`?/gi,
      '**Open Preview**'
    )
    .replace(
      /`?\[([^\]]*copy\s+(?:shareable\s+)?link[^\]]*)\](?:\([^)]*\))?`?/gi,
      '**Copy Link**'
    )
    .replace(
      /`?\[([^\]]*(?:download\s+(?:html|starter_website_prototype\.html|website|prototype|file|code)|starter_website_prototype\.html)[^\]]*)\](?:\([^)]*\))?`?/gi,
      '**Download HTML**'
    )
    .replace(
      /`?\[([^\]]+)\]\((?:#[^)]*|javascript:[^)]*|[^)\s]*starter_website_prototype\.html[^)]*)\)`?/gi,
      '$1'
    );

  if (stripUrls) {
    text = text
      .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/gi, '$1')
      .replace(/\(\s*https?:\/\/[^\s)]+\s*\)/gi, '')
      .replace(/https?:\/\/[^\s)>,;'"`]+/gi, '');
  }

  return text
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/ +([.,;:!?])/g, '$1')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Converts Markdown content into natural plain text suitable for Copy and SpeechSynthesis.
 */
export function markdownToCleanPlainText(raw: string): string {
  const unwrapped = cleanGroundedProseForDisplay(raw, {
    stripUrls: true,
    stripSourceSections: true,
  });
  if (!unwrapped) return '';
  const blocks = parseMarkdownBlocks(unwrapped);
  const lines: string[] = [];
  for (const b of blocks) {
    if (b.type === 'heading') {
      lines.push('');
      lines.push(cleanCellText(b.text));
    } else if (b.type === 'paragraph') {
      lines.push(cleanCellText(b.text));
    } else if (b.type === 'blockquote') {
      lines.push(cleanCellText(b.text));
    } else if (b.type === 'bullet_list') {
      for (const item of b.items) {
        lines.push(`• ${cleanCellText(item.text)}`);
      }
    } else if (b.type === 'ordered_list') {
      b.items.forEach((item, idx) => {
        lines.push(`${idx + 1}. ${cleanCellText(item)}`);
      });
    } else if (b.type === 'table') {
      if (b.headers.length > 0) {
        lines.push(b.headers.join(' — '));
      }
      for (const row of b.rows) {
        lines.push(row.map(cleanCellText).join(' — '));
      }
    }
  }
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/**
 * Safe React JSX inline markdown formatter (zero dangerouslySetInnerHTML).
 */
export function renderInlineFormattedText(text: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const tokenRegex =
    /(\[[^\]]+\]\(https?:\/\/[^)\s]+\)|https?:\/\/[^\s)]+|\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`|\((?:Estimated projection|Illustrative example|User-provided information|Calculated result)\)(?!\w)|\[[A-Z0-9_ ]{3,}\])/gi;
  let lastIdx = 0;
  let match: RegExpExecArray | null;
  let keyIdx = 0;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIdx) {
      nodes.push(text.slice(lastIdx, match.index));
    }
    const token = match[0];

    if (token.startsWith('[') && token.includes('](') && token.endsWith(')')) {
      const splitIdx = token.indexOf('](');
      const label = token.slice(1, splitIdx);
      const href = token.slice(splitIdx + 2, -1);
      if (isSafeHttpUrl(href)) {
        nodes.push(
          <a
            key={`lnk-${keyIdx++}`}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-0.5 font-medium text-[#8B6608] underline decoration-[#C89B2B]/55 underline-offset-2 hover:text-neutral-950"
          >
            <span>{label}</span>
            <ExternalLink className="w-3 h-3 inline shrink-0" />
          </a>
        );
      } else {
        nodes.push(label);
      }
    } else if (/^https?:\/\//i.test(token)) {
      const cleanUrl = token.replace(/[.,;:!?]+$/, '');
      const trailing = token.slice(cleanUrl.length);
      if (isSafeHttpUrl(cleanUrl)) {
        nodes.push(
          <React.Fragment key={`url-${keyIdx++}`}>
            <a
              href={cleanUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-0.5 font-medium text-[#8B6608] underline decoration-[#C89B2B]/55 underline-offset-2 hover:text-neutral-950 break-all"
            >
              <span>{cleanUrl}</span>
              <ExternalLink className="w-3 h-3 inline shrink-0" />
            </a>
            {trailing}
          </React.Fragment>
        );
      } else {
        nodes.push(token);
      }
    } else if (token.startsWith('**') && token.endsWith('**')) {
      const inner = token.slice(2, -2);
      nodes.push(
        <strong key={`b-${keyIdx++}`} className="font-semibold text-neutral-950">
          {inner}
        </strong>
      );
    } else if (token.startsWith('*') && token.endsWith('*')) {
      const inner = token.slice(1, -1);
      nodes.push(
        <em key={`i-${keyIdx++}`} className="italic text-neutral-700">
          {inner}
        </em>
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(
        <span key={`c-${keyIdx++}`} className="font-medium text-neutral-900">
          {token.slice(1, -1)}
        </span>
      );
    } else if (
      /^\((?:estimated projection|illustrative example|user-provided information|calculated result)\)$/i.test(
        token
      )
    ) {
      const cleanTag = token.slice(1, -1);
      nodes.push(
        <span key={`tag-${keyIdx++}`} className="text-neutral-500 text-[0.9em]">
          ({cleanTag})
        </span>
      );
    } else if (token.startsWith('[') && token.endsWith(']')) {
      nodes.push(
        <span key={`p-${keyIdx++}`} className="font-medium text-[#8B6608]">
          {token}
        </span>
      );
    }
    lastIdx = tokenRegex.lastIndex;
  }

  if (lastIdx < text.length) {
    nodes.push(text.slice(lastIdx));
  }

  return nodes;
}

function renderUnboxedBlock(
  block: MarkdownBlock,
  idx: number,
  isLastBlock: boolean,
  isStreaming: boolean
): React.ReactNode {
  const cursor =
    isStreaming && isLastBlock ? (
      <span
        aria-hidden="true"
        className="inline-block w-2 h-4 bg-[#B48418] align-middle ml-1 rounded-[1px] animate-pulse"
      />
    ) : null;

  switch (block.type) {
    case 'heading': {
      if (block.level === 1) {
        return (
          <h2
            key={idx}
            className="font-editorial text-xl sm:text-2xl font-bold text-neutral-950 tracking-tight pt-3 first:pt-0 leading-snug"
          >
            {renderInlineFormattedText(block.text)}
            {cursor}
          </h2>
        );
      }
      if (block.level === 2) {
        return (
          <h3
            key={idx}
            className="font-editorial text-lg sm:text-[19px] font-bold text-neutral-950 tracking-tight pt-4 first:pt-0 leading-snug"
          >
            {renderInlineFormattedText(block.text)}
            {cursor}
          </h3>
        );
      }
      return (
        <h4
          key={idx}
          className="font-semibold text-[15px] sm:text-base text-neutral-950 pt-2.5 first:pt-0 leading-snug"
        >
          {renderInlineFormattedText(block.text)}
          {cursor}
        </h4>
      );
    }
    case 'blockquote':
      return (
        <p
          key={idx}
          className="text-[15px] sm:text-base text-neutral-800 leading-[1.7] max-w-[68ch] pl-3.5 text-pretty"
        >
          {renderInlineFormattedText(block.text)}
          {cursor}
        </p>
      );
    case 'paragraph':
      return (
        <p
          key={idx}
          className="text-[15px] sm:text-base text-neutral-800 leading-[1.7] max-w-[68ch]"
        >
          {renderInlineFormattedText(block.text)}
          {cursor}
        </p>
      );
    case 'bullet_list':
      return (
        <ul
          key={idx}
          className="space-y-2 text-[15px] sm:text-base text-neutral-800 leading-[1.65] max-w-[68ch] pl-1"
        >
          {block.items.map((item, itemIdx) => {
            const isFinalItem = isLastBlock && itemIdx === block.items.length - 1;
            return (
              <li key={itemIdx} className="flex items-start gap-2.5">
                {typeof item.checked === 'boolean' ? (
                  item.checked ? (
                    <CheckSquare className="w-4 h-4 text-emerald-700 shrink-0 mt-1.5" />
                  ) : (
                    <SquareIcon className="w-4 h-4 text-[#B48418] shrink-0 mt-1.5" />
                  )
                ) : (
                  <span className="text-[#B48418] font-bold shrink-0 mt-0.5 select-none">•</span>
                )}
                <span className="min-w-0 flex-1">
                  {renderInlineFormattedText(item.text)}
                  {isFinalItem ? cursor : null}
                </span>
              </li>
            );
          })}
        </ul>
      );
    case 'ordered_list':
      return (
        <ol
          key={idx}
          className="space-y-2 text-[15px] sm:text-base text-neutral-800 leading-[1.65] max-w-[68ch] pl-1"
        >
          {block.items.map((item, itemIdx) => {
            const isFinalItem = isLastBlock && itemIdx === block.items.length - 1;
            return (
              <li key={itemIdx} className="flex items-start gap-2.5">
                <span className="font-semibold text-[#8B6608] tabular-nums shrink-0 select-none">
                  {itemIdx + 1}.
                </span>
                <span className="min-w-0 flex-1">
                  {renderInlineFormattedText(item)}
                  {isFinalItem ? cursor : null}
                </span>
              </li>
            );
          })}
        </ol>
      );
    case 'table':
      return (
        <div key={idx} className="overflow-x-auto py-1">
          <table className="w-full min-w-[420px] text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-neutral-300">
                {block.headers.map((header, hIdx) => (
                  <th
                    key={hIdx}
                    className="py-2 pr-4 text-xs font-semibold text-neutral-600 uppercase tracking-wide"
                  >
                    {header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-200/80 text-neutral-800">
              {block.rows.map((row, rIdx) => (
                <tr key={rIdx}>
                  {block.headers.map((_, cIdx) => {
                    const cell = row[cIdx] || '';
                    const isNum =
                      /[0-9]/.test(cell) && /(GH₵|GHS|\$|€|£|₦|KSh|%|\+)/.test(cell);
                    return (
                      <td
                        key={cIdx}
                        className={`py-2.5 pr-4 align-top ${
                          cIdx === 0 ? 'font-medium text-neutral-950' : ''
                        } ${isNum ? 'tabular-nums' : ''}`}
                      >
                        {renderInlineFormattedText(cell)}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          {cursor}
        </div>
      );
  }
}

interface UnboxedProseProps {
  content: string;
  isStreaming?: boolean;
  className?: string;
}

export const UnboxedProse: React.FC<UnboxedProseProps> = ({
  content,
  isStreaming = false,
  className = '',
}) => {
  const cleaned = stripOuterCodeFence(content);
  if (!cleaned) {
    if (isStreaming) {
      return (
        <div className={`text-[15px] text-neutral-600 flex items-center gap-2 py-1 ${className}`}>
          <span className="w-2 h-2 rounded-full bg-[#B48418] animate-pulse" />
          <span>Writing your response...</span>
        </div>
      );
    }
    return null;
  }

  const blocks = parseMarkdownBlocks(cleaned);
  if (blocks.length === 0) {
    return (
      <div className={`text-[15px] sm:text-base text-neutral-800 leading-[1.7] max-w-[68ch] ${className}`}>
        {renderInlineFormattedText(cleaned)}
        {isStreaming && (
          <span
            aria-hidden="true"
            className="inline-block w-2 h-4 bg-[#B48418] align-middle ml-1 rounded-[1px] animate-pulse"
          />
        )}
      </div>
    );
  }

  return (
    <div className={`space-y-3.5 ${className}`}>
      {blocks.map((block, idx) =>
        renderUnboxedBlock(block, idx, idx === blocks.length - 1, isStreaming)
      )}
    </div>
  );
};

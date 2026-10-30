/**
 * A text lesson, typeset for reading (S4-PUB-14): the API's sanitised
 * Markdown with tables, and LaTeX formulas between $ signs drawn by KaTeX.
 * Raw HTML is never rendered - react-markdown escapes it - so this is a
 * second floor under the API's own (S4-API-31).
 *
 * Pictures are the lesson's own, named image:<id> in the body; `images` maps
 * each id to its short-lived link. A picture with no link is left out rather
 * than drawn broken. The player and the studio's preview both use this, so a
 * teacher sees exactly what a learner will.
 */
import type { ComponentProps, ReactNode } from 'react';
import ReactMarkdown, { defaultUrlTransform } from 'react-markdown';
import rehypeKatex from 'rehype-katex';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import { cn } from '../lib/cn.ts';

/** This site's address for an API media link, as the player's own grants are served. */
export function siteMediaUrl(url: string): string {
  return url.startsWith('/v1/learning/media/') ? `/api/learning/media/${url.slice('/v1/learning/media/'.length)}` : url;
}

type Tag = 'h1' | 'h2' | 'h3' | 'h4' | 'p' | 'ul' | 'ol' | 'li' | 'blockquote' | 'table' | 'th' | 'td' | 'pre' | 'hr';
const look: Record<Tag, string> = {
  h1: 'mt-10 text-balance text-[30px] font-extrabold leading-tight tracking-tight first:mt-0 sm:text-[34px]',
  h2: 'mt-9 text-balance text-2xl font-extrabold leading-snug tracking-tight first:mt-0',
  h3: 'mt-7 text-xl font-bold leading-snug first:mt-0',
  h4: 'mt-6 text-lg font-bold first:mt-0',
  p: 'mt-4 text-pretty leading-[1.8] first:mt-0',
  ul: 'mt-4 list-disc space-y-1.5 pl-6 marker:text-primary',
  ol: 'mt-4 list-decimal space-y-1.5 pl-6 marker:font-bold marker:text-primary',
  li: 'pl-1 leading-[1.75]',
  blockquote: 'mt-5 rounded-r-[16px] border-l-4 border-primary bg-secondary/60 px-5 py-3 text-foreground/85',
  table: 'w-full border-collapse text-[15px]',
  th: 'border-b-2 bg-muted px-3 py-2 text-left font-bold',
  td: 'border-b px-3 py-2 align-top',
  pre: 'mt-5 overflow-x-auto rounded-[16px] bg-ink p-4 text-[14px] leading-relaxed text-white',
  hr: 'my-8 border-border',
};

const styled = <T extends Tag>(tag: T) =>
  function Styled({ node: _node, className, ...props }: ComponentProps<T> & { node?: unknown }) {
    const Tag = tag as unknown as (p: Record<string, unknown>) => ReactNode;
    return <Tag {...props} className={cn(look[tag], className)} />;
  };

export function LessonText({ body, images, className }: { body: string; images: Record<string, string>; className?: string }) {
  return (
    <div data-lesson-text className={cn('text-[17px] text-foreground', className)}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[rehypeKatex]}
        skipHtml
        urlTransform={(url) => {
          const id = /^image:([0-9a-f-]{36})$/i.exec(url)?.[1]?.toLowerCase();
          if (id) return images[id] ? siteMediaUrl(images[id]) : '';
          return defaultUrlTransform(url);
        }}
        components={{
          h1: styled('h1'),
          h2: styled('h2'),
          h3: styled('h3'),
          h4: styled('h4'),
          p: styled('p'),
          ul: styled('ul'),
          ol: styled('ol'),
          li: styled('li'),
          blockquote: styled('blockquote'),
          th: styled('th'),
          td: styled('td'),
          pre: styled('pre'),
          hr: styled('hr'),
          table: ({ node: _node, ...props }) => (
            <div className="mt-5 overflow-x-auto rounded-[16px] border">
              <table {...props} className={look.table} />
            </div>
          ),
          a: ({ node: _node, href, children }) => (
            <a href={href} target="_blank" rel="noopener noreferrer nofollow" className="font-semibold text-primary underline decoration-primary/30 underline-offset-4 hover:decoration-primary">
              {children}
            </a>
          ),
          code: ({ node: _node, className, children }) =>
            className ? (
              <code className={className}>{children}</code>
            ) : (
              <code className="rounded-md bg-muted px-1.5 py-0.5 font-mono text-[0.9em]">{children}</code>
            ),
          img: ({ node: _node, src, alt }) =>
            typeof src === 'string' && src ? (
              <span className="mt-5 block">
                {/* The lesson's own picture through its signed link: next/image would cache what must not be. */}
                <img src={src} alt={alt ?? ''} loading="lazy" className="mx-auto max-h-[520px] w-auto max-w-full rounded-[16px] border bg-card" />
                {alt ? <span className="mt-2 block text-center text-sm text-muted-foreground">{alt}</span> : null}
              </span>
            ) : null,
        }}
      >
        {body}
      </ReactMarkdown>
    </div>
  );
}

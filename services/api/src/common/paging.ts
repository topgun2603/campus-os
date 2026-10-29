import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';

/**
 * The list contract (META-77): every list that pages by number takes
 * `?page=&pageSize=` and answers `{ items, total, page, pageSize }`, so one
 * table on the website pages, counts and links any of them the same way.
 * Offset paging, because the tables show "page 3 of 12" and a total.
 *
 * A list extends [PageQuery] with its own named filters and a `sort` from a
 * whitelist; its answer is a class with `items` of its own type beside
 * [PageMeta]'s fields (Swagger cannot draw a generic).
 */
export const MAX_PAGE_SIZE = 100;
export const DEFAULT_PAGE_SIZE = 20;

export class PageQuery {
  @ApiPropertyOptional({ minimum: 1, description: '1-based. Defaults to 1.' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(10_000)
  page?: number;

  @ApiPropertyOptional({ minimum: 1, maximum: MAX_PAGE_SIZE, description: `Defaults to ${DEFAULT_PAGE_SIZE}.` })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_PAGE_SIZE)
  pageSize?: number;

  @ApiPropertyOptional({ maxLength: 100, description: 'Words to search for.' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;
}

/** The page's place in the list, for `LIMIT`/`OFFSET` and for the answer. */
export interface PageWindow {
  page: number;
  pageSize: number;
  limit: number;
  offset: number;
}

export function pageWindow(query: PageQuery): PageWindow {
  const page = query.page ?? 1;
  const pageSize = query.pageSize ?? DEFAULT_PAGE_SIZE;
  return { page, pageSize, limit: pageSize, offset: (page - 1) * pageSize };
}

/** "a,b" or ["a","b"] as ["a","b"]: a faceted filter's several values in a query. */
export const commaList = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.split(',').map((v) => v.trim()).filter(Boolean) : value;

/**
 * One page of a list already in memory - for a list the API works out in code
 * (an aggregate, a state derived from two columns, two tenants merged) rather
 * than reads row by row. Still the server's paging: the browser gets one page.
 */
export function pageOfList<T>(items: T[], query: PageQuery): { items: T[]; total: number; page: number; pageSize: number } {
  const w = pageWindow(query);
  return { items: items.slice(w.offset, w.offset + w.limit), total: items.length, page: w.page, pageSize: w.pageSize };
}

/** A search box's words as an ILIKE pattern, with its wildcards escaped; null for none. */
export function likePattern(q: string | undefined): string | null {
  const words = (q ?? '').trim().replace(/\s+/g, ' ');
  return words ? `%${words.replace(/[\\%_]/g, (c) => `\\${c}`)}%` : null;
}

/** Builds a WHERE clause's parameters in order: `arg(v)` answers `$n`. */
export function sqlArgs(): { params: unknown[]; arg: (value: unknown) => string } {
  const params: unknown[] = [];
  return {
    params,
    arg: (value) => {
      params.push(value);
      return `$${params.length}`;
    },
  };
}

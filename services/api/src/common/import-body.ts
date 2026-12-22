import { json } from 'express';
import type { NextFunction, Request, Response } from 'express';

/**
 * The spreadsheet imports, and only they, may send a large body.
 *
 * Express refuses a JSON body over 100 KB, and a school's roster is bigger
 * than that: 2140 pupils came to about 280 KB and were turned away with
 * "request entity too large" before the import read a row (owner,
 * 2026-11-14). Raising the limit for every route would let any endpoint be
 * made to buffer megabytes; these routes already cap their rows at 5000,
 * and 8 MB holds 5000 rows with every field at its longest.
 *
 * Mounted before Nest's own parser, which then sees the body read and
 * passes it by.
 */
export const IMPORT_BODY_LIMIT = '8mb';

const IMPORT_ROUTES = [
  /^\/v1\/students\/import\/?$/,
  /^\/v1\/platform\/schools\/[^/]+\/imports\/?$/,
  // A campus's library catalogue (S4-API-127), one row per copy, also capped at 5000.
  /^\/v1\/library\/import\/?$/,
];

export function importBodyParser() {
  const parse = json({ limit: IMPORT_BODY_LIMIT });
  return (req: Request, res: Response, next: NextFunction): void => {
    if (req.method === 'POST' && IMPORT_ROUTES.some((route) => route.test(req.path))) {
      parse(req, res, next);
      return;
    }
    next();
  };
}

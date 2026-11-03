'use client';

/**
 * The basket, in this browser: a React context over the pure cart maths in
 * ./cart, kept in localStorage so it survives a reload and a sign-in. Prices
 * in it are for drawing only; the server prices the order again.
 *
 * Storage can be missing (a private window) or throw; the basket then lives
 * for the visit and nothing breaks.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { addLine, cartTotals, parseStoredCart, removeLine, setQty, type CartLine, type CartTotals } from './cart.ts';

const KEY = 'market_cart_v1';

interface CartApi {
  lines: CartLine[];
  totals: CartTotals;
  ready: boolean;
  open: boolean;
  setOpen: (open: boolean) => void;
  add: (line: Omit<CartLine, 'qty' | 'key'>, qty: number) => void;
  setQty: (key: string, qty: number) => void;
  remove: (key: string) => void;
  clear: () => void;
  /** The line just added, for the drawer's "added" moment. */
  justAdded: string | null;
}

const Ctx = createContext<CartApi | null>(null);

export function CartProvider({ children }: { children: ReactNode }) {
  const [lines, setLines] = useState<CartLine[]>([]);
  const [ready, setReady] = useState(false);
  const [open, setOpen] = useState(false);
  const [justAdded, setJustAdded] = useState<string | null>(null);

  useEffect(() => {
    try {
      setLines(parseStoredCart(window.localStorage.getItem(KEY)));
    } catch {
      /* no storage: an in-memory basket */
    }
    setReady(true);
    const onStorage = (e: StorageEvent) => {
      if (e.key === KEY) setLines(parseStoredCart(e.newValue));
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  useEffect(() => {
    if (!ready) return;
    try {
      window.localStorage.setItem(KEY, JSON.stringify(lines));
    } catch {
      /* ignore */
    }
  }, [lines, ready]);

  const add = useCallback((line: Omit<CartLine, 'qty' | 'key'>, qty: number) => {
    setLines((c) => addLine(c, line, qty));
    setJustAdded(`${line.slug}:${line.variantId}`);
    setOpen(true);
  }, []);

  const api = useMemo<CartApi>(
    () => ({
      lines,
      totals: cartTotals(lines),
      ready,
      open,
      setOpen: (o) => {
        setOpen(o);
        if (!o) setJustAdded(null);
      },
      add,
      setQty: (key, qty) => setLines((c) => setQty(c, key, qty)),
      remove: (key) => setLines((c) => removeLine(c, key)),
      clear: () => setLines([]),
      justAdded,
    }),
    [lines, ready, open, add, justAdded],
  );

  return <Ctx.Provider value={api}>{children}</Ctx.Provider>;
}

export function useCart(): CartApi {
  const c = useContext(Ctx);
  if (!c) throw new Error('useCart outside CartProvider');
  return c;
}

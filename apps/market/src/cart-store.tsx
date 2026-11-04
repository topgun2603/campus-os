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
import { addLine, cartTotals, lineKey, parseStoredCart, removeLine, setQty, type CartLine, type CartTotals, type FeeTerms, type Methods } from './cart.ts';

const KEY = 'market_cart_v2';
const METHODS_KEY = 'market_methods_v1';

function parseMethods(raw: string | null): Methods {
  try {
    const data = JSON.parse(raw ?? '{}') as unknown;
    if (typeof data !== 'object' || data === null) return {};
    return Object.fromEntries(Object.entries(data).filter(([, m]) => m === 'delivery' || m === 'pickup')) as Methods;
  } catch {
    return {};
  }
}

interface CartApi {
  lines: CartLine[];
  totals: CartTotals;
  /** The buyer's platform fee in force. Null if it could not be read: the order page still shows what was charged. */
  fee: FeeTerms | null;
  ready: boolean;
  open: boolean;
  setOpen: (open: boolean) => void;
  add: (line: Omit<CartLine, 'qty' | 'key'>, qty: number) => void;
  setQty: (key: string, qty: number) => void;
  remove: (key: string) => void;
  clear: () => void;
  /** How each seller's parcel reaches the buyer. A seller not named delivers. */
  methods: Methods;
  setMethod: (sellerSlug: string, method: 'delivery' | 'pickup') => void;
  /** The line just added, for the drawer's "added" moment. */
  justAdded: string | null;
}

const Ctx = createContext<CartApi | null>(null);

export function CartProvider({ children, fee = null }: { children: ReactNode; fee?: FeeTerms | null }) {
  const [lines, setLines] = useState<CartLine[]>([]);
  const [ready, setReady] = useState(false);
  const [open, setOpen] = useState(false);
  const [justAdded, setJustAdded] = useState<string | null>(null);
  const [methods, setMethods] = useState<Methods>({});

  useEffect(() => {
    try {
      setLines(parseStoredCart(window.localStorage.getItem(KEY)));
      setMethods(parseMethods(window.localStorage.getItem(METHODS_KEY)));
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
      window.localStorage.setItem(METHODS_KEY, JSON.stringify(methods));
    } catch {
      /* ignore */
    }
  }, [lines, methods, ready]);

  const add = useCallback((line: Omit<CartLine, 'qty' | 'key'>, qty: number) => {
    setLines((c) => addLine(c, line, qty));
    setJustAdded(lineKey(line.slug, line.variantId, line.fromShop || line.print ? line.sellerSlug : undefined));
    setOpen(true);
  }, []);

  const api = useMemo<CartApi>(
    () => ({
      lines,
      totals: cartTotals(lines, methods, fee),
      fee,
      methods,
      setMethod: (sellerSlug, method) => setMethods((m) => ({ ...m, [sellerSlug]: method })),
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
    [lines, ready, open, add, justAdded, methods, fee],
  );

  return <Ctx.Provider value={api}>{children}</Ctx.Provider>;
}

export function useCart(): CartApi {
  const c = useContext(Ctx);
  if (!c) throw new Error('useCart outside CartProvider');
  return c;
}

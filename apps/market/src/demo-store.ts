/**
 * Orders placed in a demo session (MARKET_DEMO=1), held in this process's
 * memory and keyed by the session's refresh token, so one browser's demo never
 * shows another's. Kept on globalThis so a dev-server reload does not lose
 * them. S4-MKT-06 deletes this file.
 */
import type { Order } from './market-api.ts';

interface Store {
  orders: Map<string, Order[]>;
  keys: Map<string, Order>;
}

const KEY = Symbol.for('campus-os.market.demo-store');

export function demoStore() {
  const g = globalThis as unknown as Record<symbol, Store | undefined>;
  const s = (g[KEY] ??= { orders: new Map(), keys: new Map() });
  return {
    list: (token: string): Order[] => s.orders.get(token) ?? [],
    get: (token: string, id: string): Order | null => (s.orders.get(token) ?? []).find((o: Order) => o.id === id) ?? null,
    byKey: (token: string, key: string): Order | null => s.keys.get(`${token}:${key}`) ?? null,
    count: (): number => s.keys.size,
    add(token: string, key: string, order: Order) {
      s.orders.set(token, [order, ...(s.orders.get(token) ?? [])].slice(0, 50));
      s.keys.set(`${token}:${key}`, order);
    },
    clear() {
      s.orders.clear();
      s.keys.clear();
    },
  };
}

import { createContext, useContext, useState } from 'react';
import type { ReactNode } from 'react';

/**
 * Where a menu opened inside a Sheet or Dialog is portalled.
 *
 * The console resolves two copies of Radix's focus scope - the Dialog's and
 * the Select's - and two copies keep two stacks, so neither pauses for the
 * other. A Select menu portalled to document.body sits outside the Dialog's
 * trap, the Dialog pulls focus back, the Select pushes it out again, and the
 * page locks up. Rendering the menu inside the Sheet or Dialog keeps it in the
 * trap that is already there. One Radix version would make this unnecessary;
 * until then a layer that hosts its own menus is the safe default.
 */
const LayerHost = createContext<HTMLElement | null>(null);

export const useLayerHost = (): HTMLElement | null => useContext(LayerHost);

export function HostsLayers({ children }: { children: ReactNode }) {
  const [host, setHost] = useState<HTMLElement | null>(null);
  return (
    <LayerHost.Provider value={host}>
      {children}
      <div ref={setHost} data-part="layer-host" />
    </LayerHost.Provider>
  );
}

/**
 * Whether an Escape belongs to a menu or popover open inside the layer, and
 * not to the layer. With two dismiss stacks the Sheet hears the same key the
 * Select does, and would close itself and the form under the menu.
 */
export function escapeIsNested(event: KeyboardEvent): boolean {
  const target = event.target as Element | null;
  return Boolean(target?.closest?.('[data-layer="nested"]'));
}

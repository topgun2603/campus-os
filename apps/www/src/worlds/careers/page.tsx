import { Shell } from '../../chrome/shell.tsx';
import { portals } from '../../site.ts';
import { Board } from './board.tsx';
import { Curtain, Line } from './acts.tsx';
import { Stage } from './stage.tsx';
import { Wings } from './wings.tsx';

/**
 * Careers: dramatic and neat (the owner's words). Very little on screen at a
 * time: a dark stage and one ember. The house lights come up for the board and
 * go down again. S4-PUB-29 runs on demo data until S4-API-49; the school's side
 * is S4-WEB-50. Both say so on the page.
 */
export function CareersWorld() {
  const portal = portals().careers;
  return (
    <Shell world="careers" ctaHref={portal} ctaLabel="See openings">
      <Stage portal={portal} />
      <Line />
      <Board portal={portal} />
      <Wings portal={portal} />
      <Curtain portal={portal} />
    </Shell>
  );
}

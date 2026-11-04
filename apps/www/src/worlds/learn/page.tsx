import { Shell } from '../../chrome/shell.tsx';
import { portals, talkHref } from '../../site.ts';
import { Climb } from './climb.tsx';
import { Evening, OwnColours, Teach } from './grow.tsx';
import { Hero } from './hero.tsx';
import { Keys } from './keys.tsx';
import { Reel } from './reel.tsx';
import { Shelf } from './shelf.tsx';

/**
 * Learn: the curiosity tree. A mango tree whose fruit are a child's questions.
 * The hero shows it against a huge sun; then you climb it, past a branch for
 * each thing a course holds, up into the sun that becomes the shelf's yellow.
 */
export function LearnWorld() {
  const learn = portals().learn;
  return (
    <Shell world="learn" ctaHref={learn} ctaLabel="Browse courses">
      <Hero learn={learn} />
      <Climb />
      <Shelf learn={learn} />
      <Reel learn={learn} />
      <Keys />
      <Teach learn={learn} />
      <OwnColours talk={talkHref('Learn')} />
      <Evening learn={learn} />
    </Shell>
  );
}

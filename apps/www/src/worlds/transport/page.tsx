import { Shell } from '../../chrome/shell.tsx';
import { talkHref } from '../../site.ts';
import { RoadBand } from './bits.tsx';
import { CrewSection } from './crew.tsx';
import { DeskSection } from './desk.tsx';
import { AheadSection, ClosingSection, FareSection } from './ending.tsx';
import { Hero } from './hero.tsx';
import { RouteScene } from './route-scene.tsx';

/**
 * The 7:10 route: the whole page is one drawn road. The hero's town runs into
 * the map, and a strip of the same road, the same orange line and the same bus
 * crosses the page between sections, down to the closing sign.
 */
export function TransportWorld() {
  const talk = talkHref('Transport');
  return (
    <Shell world="transport" ctaHref={talk} ctaLabel="Talk to us">
      <div className="t-palette">
        <Hero talk={talk} />
        <RouteScene />
        <RoadBand />
        <CrewSection />
        <RoadBand />
        <DeskSection />
        <RoadBand />
        <FareSection />
        <AheadSection />
        <ClosingSection talk={talk} />
      </div>
    </Shell>
  );
}

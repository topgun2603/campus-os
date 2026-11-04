import { Shell } from '../../chrome/shell.tsx';
import { portals } from '../../site.ts';
import { GuillocheDefs } from './paper.tsx';
import { Close, Hero, Ledger, Shelves } from './sections.tsx';
import { Passport } from './passport.tsx';
import { Rupee } from './rupee.tsx';

/**
 * Vendor: "Follow the rupee". One sample order, walked down the page: paid,
 * held in escrow, accepted, shipped (which releases the hold, ADR-0022),
 * delivered, split at settlement. Paper on violet night, with one mint.
 */
export function VendorWorld() {
  const portal = portals().vendor;
  const signUp = `${portal}/sign-up`;
  const signIn = `${portal}/sign-in`;
  return (
    <Shell world="vendor" ctaHref={signUp} ctaLabel="Start selling">
      <GuillocheDefs />
      <Hero signUp={signUp} signIn={signIn} />
      <Rupee />
      <Ledger />
      <Shelves />
      <Passport signUp={signUp} />
      <Close signUp={signUp} signIn={signIn} />
    </Shell>
  );
}

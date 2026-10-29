import { salesStrings } from '../../../src/studio/sales-strings';
import { SalesSkeleton } from '../../../src/studio/sales-views';
import { studioStrings } from '../../../src/studio/strings';
import { StudioShell } from '../../../src/studio/views';
import { requestStrings } from '../../strings';

export default async function Loading() {
  const { locale } = await requestStrings();
  return (
    <StudioShell s={studioStrings(locale)} page="sales" name="">
      <SalesSkeleton s={salesStrings()} period="month" />
    </StudioShell>
  );
}

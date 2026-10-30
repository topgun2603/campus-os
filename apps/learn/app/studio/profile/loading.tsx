import { studioStrings } from '../../../src/studio/strings';
import { StudioShell, StudioSkeleton } from '../../../src/studio/views';
import { requestStrings } from '../../strings';

export default async function Loading() {
  const { locale } = await requestStrings();
  const s = studioStrings(locale);
  return (
    <StudioShell s={s} page="profile" name="">
      <StudioSkeleton s={s} page="profile" />
    </StudioShell>
  );
}

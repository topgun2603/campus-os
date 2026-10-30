import { courseStrings } from '../../../../src/studio/course-strings';
import { BuilderSkeleton } from '../../../../src/studio/course-views';
import { studioStrings } from '../../../../src/studio/strings';
import { StudioShell } from '../../../../src/studio/views';
import { requestStrings } from '../../../strings';

export default async function Loading() {
  const { locale } = await requestStrings();
  return (
    <StudioShell s={studioStrings(locale)} page="course" name="">
      <BuilderSkeleton cs={courseStrings(locale)} />
    </StudioShell>
  );
}

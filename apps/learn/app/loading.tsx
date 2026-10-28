import { HomeSkeleton } from '../src/views';
import { requestStrings } from './strings';

export default async function Loading() {
  const { t } = await requestStrings();
  return <HomeSkeleton t={t} />;
}

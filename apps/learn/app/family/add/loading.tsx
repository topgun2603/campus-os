import { AuthSkeleton } from '../../../src/auth/shell';

export default function Loading() {
  return <AuthSkeleton label="Loading" fields={3} aside={false} />;
}

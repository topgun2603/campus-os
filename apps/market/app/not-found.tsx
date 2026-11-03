import { StateView } from '../src/ui/parts';

export default function NotFound() {
  return <StateView kind="notFound" action={{ href: '/search', label: 'Browse the market' }} />;
}

import { redirect } from 'next/navigation';

/** Every seller now lives on one page, with the map and the filters. */
export default function SellersPage() {
  redirect('/nearby');
}

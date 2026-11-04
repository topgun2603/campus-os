'use client';

/** A button anywhere on a page that opens the location sheet. */
import { MapPin } from 'lucide-react';
import { useLocation } from '../shell/location.tsx';
import { Button } from '../ui/button.tsx';

export function SetLocationButton({ label = 'Set your location', variant = 'default' }: { label?: string; variant?: 'default' | 'outline' }) {
  const { choose } = useLocation();
  return (
    <Button onClick={choose} variant={variant} className="flex-none">
      <MapPin aria-hidden="true" /> {label}
    </Button>
  );
}

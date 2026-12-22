import type { ReactNode } from 'react';
import type { Metadata } from 'next';
import './globals.css';

/**
 * The root layout.
 *
 * Deliberately thin. Every school's pages sit under `app/s/[school]`,
 * which has its own layout with the school's own name in it - this one
 * exists for the apex domain and for the html and body tags, which Next
 * requires exactly one of.
 *
 * lang is "en" here and set per school below. A school in Chennai writing
 * its pages in Tamil should not be announced to a screen reader as
 * English, and the tag is the only thing that tells it.
 */
export const metadata: Metadata = {
  title: 'Realtime Schools',
  description: 'School management for Indian schools.',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}

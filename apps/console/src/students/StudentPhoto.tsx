import { Avatar } from '../ui/index.js';
import { usePhotoSrc } from './photo-src.js';

/**
 * A student's face, fetched with the token the endpoint insists on.
 *
 * A component rather than a hook used inline, because the roster draws these
 * from a table cell renderer - a plain function, not a component - and calling
 * a hook there breaks the rules of hooks. Wrapping it in a real component is
 * what makes the fetch legal at the only place that needs it.
 */
export function StudentPhoto({
  name,
  url,
  size,
  className,
}: {
  name: string;
  /**
   * The endpoint, or absent for a student with no photograph.
   *
   * The URL is not the image: it needs an Authorization header, so it is
   * fetched and turned into a blob URL. Handing it straight to an `<img>` is
   * the bug this component exists to stop happening again.
   */
  url?: string | undefined;
  size?: 'sm' | 'default' | 'lg';
  className?: string;
}) {
  const src = usePhotoSrc(url);
  return (
    <Avatar
      name={name}
      // Absent until it arrives, which Avatar already draws as initials. A
      // half-second of initials is better than a broken-image icon, and it is
      // what a student with no photograph looks like anyway.
      {...(src ? { src } : {})}
      {...(size ? { size } : {})}
      {...(className ? { className } : {})}
    />
  );
}

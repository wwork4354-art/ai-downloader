import { Link2 } from 'lucide-react';
import type { PlatformId } from '../types';

interface PlatformIconProps {
  platform: PlatformId;
  className?: string;
}

export function PlatformIcon({ platform, className = 'w-4 h-4' }: PlatformIconProps) {
  switch (platform) {
    case 'youtube':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
          <path d="M23.5 6.2a3.02 3.02 0 0 0-2.12-2.14C19.5 3.55 12 3.55 12 3.55s-7.5 0-9.38.51A3.02 3.02 0 0 0 .5 6.2C0 8.08 0 12 0 12s0 3.92.5 5.8a3.02 3.02 0 0 0 2.12 2.14c1.88.51 9.38.51 9.38.51s7.5 0 9.38-.51a3.02 3.02 0 0 0 2.12-2.14c.5-1.88.5-5.8.5-5.8s0-3.92-.5-5.8ZM9.6 15.6V8.4l6.24 3.6-6.24 3.6Z" />
        </svg>
      );
    case 'instagram':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="2" y="2" width="20" height="20" rx="5" />
          <circle cx="12" cy="12" r="4" />
          <circle cx="17.5" cy="6.5" r="0.9" fill="currentColor" stroke="none" />
        </svg>
      );
    case 'facebook':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
          <path d="M13.5 22v-8.5h2.85l.43-3.32H13.5V8.06c0-.96.27-1.62 1.65-1.62h1.76V3.47a23.8 23.8 0 0 0-2.57-.13c-2.54 0-4.28 1.55-4.28 4.4v2.44H7.18v3.32h2.88V22h3.44Z" />
        </svg>
      );
    case 'snapchat':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 2.5c-3.1 0-5.4 2.3-5.4 5.8v2.2c-.8.1-1.6-.2-2-.6-.4-.3-1 .1-.8.6.2.6.9 1.1 2 1.4-.3 1.4-1.5 3.1-3.1 3.8-.5.2-.4.9.1 1.1.8.3 1.8.4 2.4.7.3.2.4.8.7 1.1.4.4 1 .3 1.6.1 1-.3 1.9-.6 2.8-.6s1.8.3 2.8.6c.6.2 1.2.3 1.6-.1.3-.3.4-.9.7-1.1.6-.3 1.6-.4 2.4-.7.5-.2.6-.9.1-1.1-1.6-.7-2.8-2.4-3.1-3.8 1.1-.3 1.8-.8 2-1.4.2-.5-.4-.9-.8-.6-.4.4-1.2.7-2 .6V8.3c0-3.5-2.3-5.8-5.4-5.8Z" />
        </svg>
      );
    case 'tiktok':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
          <path d="M16.6 5.82A4.28 4.28 0 0 1 15.54 3h-3.09v12.4a2.59 2.59 0 0 1-2.59 2.5c-1.42 0-2.6-1.16-2.6-2.6 0-1.72 1.66-3.01 3.37-2.48V9.66c-3.45-.46-6.47 2.22-6.47 5.64 0 3.33 2.76 5.7 5.69 5.7 3.14 0 5.69-2.55 5.69-5.7V9.01a7.35 7.35 0 0 0 4.3 1.38V7.3s-1.88.09-3.24-1.48Z" />
        </svg>
      );
    case 'reddit':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
          <path d="M22 11.7a2.1 2.1 0 0 0-3.55-1.5 10.3 10.3 0 0 0-5.6-1.7l.96-4.5 3.13.66a1.5 1.5 0 1 0 .16-.75l-3.49-.74a.4.4 0 0 0-.48.3l-1.08 5.05a10.4 10.4 0 0 0-5.68 1.68A2.1 2.1 0 1 0 4 13.5a4.1 4.1 0 0 0-.05.6c0 3.06 3.56 5.55 7.95 5.55s7.95-2.49 7.95-5.55c0-.2 0-.4-.05-.6A2.1 2.1 0 0 0 22 11.7ZM8.6 13.2a1.3 1.3 0 1 1 2.6 0 1.3 1.3 0 0 1-2.6 0Zm6.9 3.5c-.9.9-2.5 1.05-3.6 1.05s-2.7-.15-3.6-1.05a.38.38 0 0 1 .53-.54c.64.64 1.9.82 3.07.82s2.43-.18 3.07-.82a.38.38 0 0 1 .53.54Zm-.2-2.2a1.3 1.3 0 1 1 0-2.6 1.3 1.3 0 0 1 0 2.6Z" />
        </svg>
      );
    case 'twitter':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
          <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231Zm-1.161 17.52h1.833L7.084 4.126H5.117Z" />
        </svg>
      );
    case 'linkedin':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
          <path d="M6.94 8.5H3.56V19h3.38V8.5ZM5.25 3.5A1.97 1.97 0 0 0 3.25 5.47c0 1.09.88 1.97 1.97 1.97h.03a1.97 1.97 0 0 0 1.98-1.97A1.97 1.97 0 0 0 5.25 3.5ZM20.75 12.7c0-3.23-1.72-4.73-4.02-4.73a3.46 3.46 0 0 0-3.13 1.72V8.5h-3.37c.04.95 0 10.5 0 10.5h3.37v-5.86c0-.32.02-.64.12-.86.26-.64.84-1.3 1.82-1.3 1.28 0 1.8.98 1.8 2.41V19h3.38l.03-6.3Z" />
        </svg>
      );
    default:
      return <Link2 className={className} />;
  }
}

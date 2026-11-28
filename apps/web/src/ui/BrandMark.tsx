/**
 * The BowlBox mark and wordmark, shared by the landing page, booking flow,
 * payment link and staff console so every surface carries the same identity.
 */

export function BrandMark({ className = '', size = 32 }: { className?: string; size?: number }) {
  return (
    <span className={`bb-mark ${className}`.trim()} aria-hidden="true">
      <svg viewBox="0 0 32 32" width={size} height={size}>
        <rect x="1" y="1" width="30" height="30" rx="7" fill="none" stroke="currentColor" strokeWidth="1.5" />
        <circle cx="16" cy="20.5" r="6.2" fill="currentColor" />
        <circle cx="14.2" cy="18.6" r="1.05" fill="#0a0d14" />
        <circle cx="17.6" cy="18.3" r="1.05" fill="#0a0d14" />
        <circle cx="16.2" cy="21.6" r="1.2" fill="#0a0d14" />
        <path d="M9 9.5h14" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    </span>
  )
}

export function Wordmark({ className = '' }: { className?: string }) {
  return (
    <span className={`bb-wordmark ${className}`.trim()}>
      BOWL<b>BOX</b>
    </span>
  )
}

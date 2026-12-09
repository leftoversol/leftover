/** The mark: an L with the corner that comes back. Same geometry as public/favicon.svg. */
export function Mark({ size = 28 }: { size?: number }) {
  return (
    <svg className="mark" width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <rect className="mark-tile" width="32" height="32" rx="7" />
      <path className="mark-rest" d="M7 7h8v10h10v8H7z" />
      <rect className="mark-back" x="18" y="5" width="9" height="9" rx="1" />
    </svg>
  );
}

export function Logo() {
  return (
    <span className="logo">
      <Mark />
      <span className="wordmark">Leftover</span>
    </span>
  );
}

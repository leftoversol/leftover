// One drawn icon set: 16px grid, 1.75 stroke, currentColor.
const base = {
  width: 16,
  height: 16,
  viewBox: '0 0 16 16',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.75,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': true,
} as const;

export const IconReady = () => (
  <svg {...base}>
    <circle cx="8" cy="8" r="5.25" />
  </svg>
);

export const IconWaiting = () => (
  <svg {...base}>
    <circle cx="8" cy="8" r="5.25" />
    <circle cx="8" cy="8" r="2" fill="currentColor" stroke="none" />
  </svg>
);

export const IconSending = () => (
  <svg {...base} className="spin">
    <path d="M13.25 8A5.25 5.25 0 1 1 8 2.75" />
  </svg>
);

export const IconDone = () => (
  <svg {...base}>
    <path d="M3.5 8.5l3 3 6-7" />
  </svg>
);

export const IconFailed = () => (
  <svg {...base}>
    <path d="M4.5 4.5l7 7M11.5 4.5l-7 7" />
  </svg>
);

export const IconCopy = () => (
  <svg {...base}>
    <rect x="5.5" y="5.5" width="8" height="8" rx="1.5" />
    <path d="M10.5 3.25V3a.75.75 0 0 0-.75-.75H3A.75.75 0 0 0 2.25 3v6.75c0 .41.34.75.75.75h.25" />
  </svg>
);

export const IconCode = () => (
  <svg {...base}>
    <path d="M5.5 4.5L2 8l3.5 3.5M10.5 4.5L14 8l-3.5 3.5" />
  </svg>
);

export const IconCheckCircle = () => (
  <svg {...base}>
    <circle cx="8" cy="8" r="6.25" />
    <path d="M5.25 8.25l1.875 1.875L10.75 6.25" />
  </svg>
);

export const IconExternal = () => (
  <svg {...base} width={12} height={12}>
    <path d="M5.5 3.5h7v7M12.5 3.5l-9 9" />
  </svg>
);

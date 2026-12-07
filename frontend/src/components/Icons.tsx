// 一組 1.5px 線條圖示（取代 ✓ ✗ 等 Unicode 字元）。尺寸預設 16px。
import type { SVGProps } from 'react';

type P = SVGProps<SVGSVGElement> & { size?: number };

function Base({ size = 16, children, ...rest }: P) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...rest}
    >
      {children}
    </svg>
  );
}

export const IconCheck = (p: P) => (
  <Base {...p}>
    <path d="M3.5 8.5l3 3 6-7" />
  </Base>
);
export const IconX = (p: P) => (
  <Base {...p}>
    <path d="M4.5 4.5l7 7M11.5 4.5l-7 7" />
  </Base>
);
export const IconUpload = (p: P) => (
  <Base {...p}>
    <path d="M8 10.5V2.5M4.75 5.75L8 2.5l3.25 3.25M2.5 10.5v2a1 1 0 001 1h9a1 1 0 001-1v-2" />
  </Base>
);
export const IconPlay = (p: P) => (
  <Base {...p}>
    <path d="M5 3.5v9l7-4.5z" fill="currentColor" />
  </Base>
);
export const IconPause = (p: P) => (
  <Base {...p}>
    <path d="M5.5 3.5v9M10.5 3.5v9" strokeWidth={2} />
  </Base>
);
export const IconStep = (p: P) => (
  <Base {...p}>
    <path d="M4 3.5v9l6-4.5z" fill="currentColor" />
    <path d="M12 3.5v9" />
  </Base>
);
export const IconReset = (p: P) => (
  <Base {...p}>
    <path d="M3 8a5 5 0 105-5H5.5M5.5 1v2.5L8 5" />
  </Base>
);
export const IconDownload = (p: P) => (
  <Base {...p}>
    <path d="M8 2.5v8M4.75 7.25L8 10.5l3.25-3.25M2.5 12.5h11" />
  </Base>
);
export const IconPlus = (p: P) => (
  <Base {...p}>
    <path d="M8 3v10M3 8h10" />
  </Base>
);
export const IconMenu = (p: P) => (
  <Base {...p}>
    <path d="M2.5 4.5h11M2.5 8h11M2.5 11.5h11" />
  </Base>
);
export const IconSun = (p: P) => (
  <Base {...p}>
    <circle cx="8" cy="8" r="2.75" />
    <path d="M8 1.5v1.5M8 13v1.5M1.5 8H3M13 8h1.5M3.4 3.4l1 1M11.6 11.6l1 1M3.4 12.6l1-1M11.6 4.4l1-1" />
  </Base>
);
export const IconMoon = (p: P) => (
  <Base {...p}>
    <path d="M13 9.5A5.5 5.5 0 016.5 3a5.5 5.5 0 106.5 6.5z" />
  </Base>
);
export const IconAlert = (p: P) => (
  <Base {...p}>
    <path d="M8 2l6.5 11.5h-13z" />
    <path d="M8 6.5v3M8 11.5v.01" />
  </Base>
);
export const IconClock = (p: P) => (
  <Base {...p}>
    <circle cx="8" cy="8" r="5.75" />
    <path d="M8 4.75V8l2 1.5" />
  </Base>
);
export const IconReturn = (p: P) => (
  <Base {...p}>
    <path d="M12.5 3v4.5a2 2 0 01-2 2h-7M6 6.5l-3 3 3 3" />
  </Base>
);
export const IconFit = (p: P) => (
  <Base {...p}>
    <path d="M2.5 8h11M5 5.5L2.5 8 5 10.5M11 5.5l2.5 2.5-2.5 2.5" />
  </Base>
);
export const IconClose = IconX;

/** 產品標誌：鉛筆線接到一條銅箔走線（取名字的意思：從紙到矽） */
export function BrandMark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 28 28" aria-hidden="true" className="brand-mark">
      <rect width="28" height="28" rx="7" className="bm-tile" />
      <path d="M5 18c2-7 5-8 7-3s3 5 4 1" className="bm-pencil" />
      <path d="M16 16h3.5V9H23M19.5 16v3H23" className="bm-trace" />
      <circle cx="16" cy="16" r="1.8" className="bm-via" />
    </svg>
  );
}

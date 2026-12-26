import type { ReactNode } from "react";

function Icon({ children }: { children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 20 20"
      width="20"
      height="20"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

export const CheckIcon = () => (
  <Icon>
    <path d="M3.5 10.5 8 15l8.5-10" />
  </Icon>
);

export const CrossIcon = () => (
  <Icon>
    <path d="m4.5 4.5 11 11m0-11-11 11" />
  </Icon>
);

export const CopyIcon = () => (
  <Icon>
    <path d="M7 7h10v10H7zM13 7V3H3v10h4" />
  </Icon>
);

export const ChevronIcon = () => (
  <Icon>
    <path d="m5 7.5 5 5 5-5" />
  </Icon>
);

export const OutsideIcon = () => (
  <Icon>
    <path d="M8 4H4v12h12v-4M11.5 3H17v5.5M17 3l-7.5 7.5" />
  </Icon>
);

export const StopIcon = () => (
  <Icon>
    <path d="M6.7 2h6.6L18 6.7v6.6L13.3 18H6.7L2 13.3V6.7zM6 10h8" />
  </Icon>
);

export const CareIcon = () => (
  <Icon>
    <path d="M10 2.5 18.5 17h-17zM10 7.5v4.7M10 13.6v1.8" />
  </Icon>
);

export const NoteIcon = () => (
  <Icon>
    <circle cx="10" cy="10" r="8" />
    <path d="M10 9v5.2M10 5.6v1.8" />
  </Icon>
);

export const BackIcon = () => (
  <Icon>
    <path d="m12.5 4-6 6 6 6" />
  </Icon>
);

export const PencilIcon = () => (
  <Icon>
    <path d="M3.5 16.5v-3.8l9.7-9.7 3.8 3.8-9.7 9.7zM10.8 5.4l3.8 3.8" />
  </Icon>
);

export const BookIcon = () => (
  <Icon>
    <path d="M4 1.5h14v17H4zM1 6h3M1 14h3M7 15c.4-2.3 1.7-3.4 4-3.4s3.6 1.1 4 3.4" />
    <circle cx="11" cy="7.4" r="2.4" fill="currentColor" stroke="none" />
  </Icon>
);

export const PlusIcon = () => (
  <Icon>
    <path d="M10 3.5v13M3.5 10h13" />
  </Icon>
);

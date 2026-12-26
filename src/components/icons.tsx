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

/** Four tiles, for everything together. */
export const TilesIcon = () => (
  <Icon>
    <path d="M2.5 2.5h6v6h-6zM11.5 2.5h6v6h-6zM2.5 11.5h6v6h-6zM11.5 11.5h6v6h-6z" />
  </Icon>
);

/** Two sliders. */
export const SettingsIcon = () => (
  <Icon>
    <path d="M1.5 6H9M15 6h3.5M1.5 14H5M11 14h7.5M9 3h6v6H9zM5 11h6v6H5z" />
  </Icon>
);

export const PlusIcon = () => (
  <Icon>
    <path d="M10 3.5v13M3.5 10h13" />
  </Icon>
);

/** The logo in one colour, for places that take their colours from an address. The other one is icons/logo.svg. */
export const DoorIcon = () => (
  <svg viewBox="0 0 83 104.8" width="27" height="34" fill="currentColor" fillRule="evenodd" aria-hidden="true" focusable="false">
    <path d="M14.4 10.1A41.5 41.5 0 0 1 40.4 0V10.3A31.2 31.2 0 0 0 20 18.9ZM42.7 0A41.5 41.5 0 0 1 70.3 11.6L63.8 19.7A31.2 31.2 0 0 0 42.7 10.3ZM72.2 13.7A41.5 41.5 0 0 1 82.9 39H72.6A31.2 31.2 0 0 0 65 21ZM72.7 41.2H83V57H72.7ZM72.7 59.2H83V74.6H72.7ZM72.7 76.8H83V101L72.7 92ZM12 12.3L18.6 19.3V21.2A16.6 16.6 0 0 0 4.4 23.4A41.5 41.5 0 0 1 12 12.3ZM0 104.8V37.2A14.25 14.25 0 0 1 28.5 37.2V87.5ZM18 61.3V63.8A2.75 2.75 0 0 0 23.5 63.8V61.3A2.75 2.75 0 0 0 18 61.3ZM47.8 28.8L53 34L47.8 39.2L42.6 34ZM47.8 42.2L60.6 55L47.8 67.8L35 55ZM47.8 49L53.8 55L47.8 61L41.8 55ZM47.8 70.8L53 76L47.8 81.2L42.6 76ZM36.8 44H42.2L36.8 49.4ZM58.8 44V49.4L53.4 44ZM58.8 66H53.4L58.8 60.6ZM36.8 66V60.6L42.2 66ZM31.7 89.5H66.7L72 95H23.5ZM16.7 97.5H75.5L82 104.5H7.5Z" />
  </svg>
);

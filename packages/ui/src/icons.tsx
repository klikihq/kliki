import type { ComponentProps } from 'react';

/** Small stroke icons drawn for this project. Decorative: hidden from screen readers. */
function Icon({ children, ...props }: ComponentProps<'svg'>) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...props}
    >
      {children}
    </svg>
  );
}

export const ChevronDownIcon = (p: ComponentProps<'svg'>) => (
  <Icon {...p}>
    <path d="M4 6l4 4 4-4" />
  </Icon>
);

export const CheckIcon = (p: ComponentProps<'svg'>) => (
  <Icon {...p}>
    <path d="M3.5 8.5l3 3 6-7" />
  </Icon>
);

export const PlusIcon = (p: ComponentProps<'svg'>) => (
  <Icon {...p}>
    <path d="M8 3v10M3 8h10" />
  </Icon>
);

export const CopyIcon = (p: ComponentProps<'svg'>) => (
  <Icon {...p}>
    <rect x="5.5" y="5.5" width="7.5" height="7.5" rx="1.5" />
    <path d="M10.5 3.5V3a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1v5.5a1 1 0 0 0 1 1h.5" />
  </Icon>
);

export const SignOutIcon = (p: ComponentProps<'svg'>) => (
  <Icon {...p}>
    <path d="M6.5 2.5H4a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h2.5M10 5l3 3-3 3M13 8H6.5" />
  </Icon>
);

export const RecordIcon = (p: ComponentProps<'svg'>) => (
  <Icon {...p}>
    <circle cx="8" cy="8" r="5.5" />
    <circle cx="8" cy="8" r="2" fill="currentColor" />
  </Icon>
);

export const UndoIcon = (p: ComponentProps<'svg'>) => (
  <Icon {...p}>
    <path d="M5.5 3.5L3 6l2.5 2.5M3 6h6.5a3.5 3.5 0 0 1 0 7H7" />
  </Icon>
);

export const SearchIcon = (p: ComponentProps<'svg'>) => (
  <Icon {...p}>
    <circle cx="7" cy="7" r="4.25" />
    <path d="M10.25 10.25L13.5 13.5" />
  </Icon>
);

export const RedoIcon = (p: ComponentProps<'svg'>) => (
  <Icon {...p}>
    <path d="M10.5 3.5L13 6l-2.5 2.5M13 6H6.5a3.5 3.5 0 0 0 0 7H9" />
  </Icon>
);

export const ArrowLeftIcon = (p: ComponentProps<'svg'>) => (
  <Icon {...p}>
    <path d="M13 8H3M7 4L3 8l4 4" />
  </Icon>
);

export const PlayIcon = (p: ComponentProps<'svg'>) => (
  <Icon {...p}>
    <path d="M5 3.5v9l7.5-4.5L5 3.5z" />
  </Icon>
);

export const TrashIcon = (p: ComponentProps<'svg'>) => (
  <Icon {...p}>
    <path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5" />
  </Icon>
);

export const DuplicateIcon = CopyIcon;

export const ImageIcon = (p: ComponentProps<'svg'>) => (
  <Icon {...p}>
    <rect x="2.5" y="3" width="11" height="10" rx="1.5" />
    <circle cx="6" cy="6.5" r="1" />
    <path d="M13.5 10.5l-3-3-5.5 5.5" />
  </Icon>
);

export const UploadIcon = (p: ComponentProps<'svg'>) => (
  <Icon {...p}>
    <path d="M8 10.5V2.5M5 5.5l3-3 3 3M3 10.5v2a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1v-2" />
  </Icon>
);

export const DownloadIcon = (p: ComponentProps<'svg'>) => (
  <Icon {...p}>
    <path d="M8 2.5v8M5 7.5l3 3 3-3M3 10.5v2a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1v-2" />
  </Icon>
);

export const MoreIcon = (p: ComponentProps<'svg'>) => (
  <Icon {...p}>
    <circle cx="3.5" cy="8" r="0.6" fill="currentColor" />
    <circle cx="8" cy="8" r="0.6" fill="currentColor" />
    <circle cx="12.5" cy="8" r="0.6" fill="currentColor" />
  </Icon>
);

export const GripIcon = (p: ComponentProps<'svg'>) => (
  <Icon {...p}>
    <path d="M6 4h.01M10 4h.01M6 8h.01M10 8h.01M6 12h.01M10 12h.01" strokeWidth="2.2" />
  </Icon>
);

export const BlurIcon = (p: ComponentProps<'svg'>) => (
  <Icon {...p}>
    <rect x="2.5" y="2.5" width="11" height="11" rx="1.5" strokeDasharray="2 1.6" />
    <path d="M5.5 8h5M5.5 5.5h5M5.5 10.5h5" />
  </Icon>
);

export const HistoryIcon = (p: ComponentProps<'svg'>) => (
  <Icon {...p}>
    <path d="M2.5 8a5.5 5.5 0 1 0 1.6-3.9M2.5 2.5v2.5H5M8 5v3l2 1.5" />
  </Icon>
);

export const KeyboardIcon = (p: ComponentProps<'svg'>) => (
  <Icon {...p}>
    <rect x="1.5" y="4" width="13" height="8" rx="1.5" />
    <path d="M4 6.5h.01M6.5 6.5h.01M9 6.5h.01M11.5 6.5h.01M5 9.5h6" />
  </Icon>
);

export const MapIcon = (p: ComponentProps<'svg'>) => (
  <Icon {...p}>
    <rect x="2" y="6" width="4" height="4" rx="1" />
    <rect x="10" y="2" width="4" height="4" rx="1" />
    <rect x="10" y="10" width="4" height="4" rx="1" />
    <path d="M6 8h1.5M10 4H8.5a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1H10" />
  </Icon>
);

export const LanguageIcon = (p: ComponentProps<'svg'>) => (
  <Icon {...p}>
    <circle cx="8" cy="8" r="5.5" />
    <path d="M2.5 8h11M8 2.5c-3.3 3.3-3.3 7.7 0 11M8 2.5c3.3 3.3 3.3 7.7 0 11" />
  </Icon>
);

export const SparkIcon = (p: ComponentProps<'svg'>) => (
  <Icon {...p}>
    <path d="M7 3c.5 3 1.5 4 4.5 4.5C8.5 8 7.5 9 7 12c-.5-3-1.5-4-4.5-4.5C5.5 7 6.5 6 7 3Z" />
    <path d="M12.5 1.5v3M11 3h3M12.5 11v3M11 12.5h3" />
  </Icon>
);

export const SoundIcon = (p: ComponentProps<'svg'>) => (
  <Icon {...p}>
    <path d="M2.5 6.2h2.3L8 3.4v9.2L4.8 9.8H2.5zM10.5 6a3 3 0 0 1 0 4M12.3 4a5.6 5.6 0 0 1 0 8" />
  </Icon>
);
export const KeyIcon = (p: ComponentProps<'svg'>) => (
  <Icon {...p}>
    <circle cx="5.5" cy="10.5" r="3" />
    <path d="M7.7 8.3 13.5 2.5M11 5l2 2" />
  </Icon>
);

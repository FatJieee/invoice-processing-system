const PATHS = {
  invoice: 'M5 3h14v18l-3-2-2 2-2-2-2 2-2-2-3 2z M9 8h6 M9 12h6',
  review: 'M12 3 2 21h20z M12 10v5 M12 18v.01',
  ready: 'M3 12a9 9 0 1 0 18 0a9 9 0 1 0-18 0 M8 12l3 3 5-6',
  pending: 'M3 12a9 9 0 1 0 18 0a9 9 0 1 0-18 0 M12 7v5l3.5 2',
  approved: 'M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z M8.5 12l2.5 2.5 4.5-5',
  rejected: 'M3 12a9 9 0 1 0 18 0a9 9 0 1 0-18 0 M9 9l6 6 M15 9l-6 6',
  discarded: 'M4 7h16 M10 11v6 M14 11v6 M6 7l1 13h10l1-13 M9 7V4h6v3',
  signout: 'M10 4H5v16h5 M14 8l4 4-4 4 M18 12H9',
  upload: 'M12 16V4 M7 9l5-5 5 5 M4 20h16',
  search: 'M4 11a7 7 0 1 0 14 0a7 7 0 1 0-14 0 M20 20l-4-4',
  back: 'M19 12H5 M11 6l-6 6 6 6',
  tick: 'M5 12l5 5 9-10',
  edit: 'M4 20h4L20 8l-4-4L4 16z',
  send: 'M4 12 20 4l-5 16-3-7z',
  stats: 'M4 20h16 M7 20v-7 M12 20V5 M17 20v-10',
  download: 'M12 4v12 M7 11l5 5 5-5 M4 20h16',
  undo: 'M9 7 4 12l5 5 M4 12h11a5 5 0 0 1 0 10',
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  return (
    <svg
      className="icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}

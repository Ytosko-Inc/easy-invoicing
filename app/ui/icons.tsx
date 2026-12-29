import type { ReactNode } from 'react';

const I = (p: ReactNode) => <svg viewBox="0 0 24 24" aria-hidden="true">{p}</svg>, d = (x: string) => I(<path d={x} />);
export const ic = {
  chart: d('M4 20V10M10 20V4M16 20v-7M21 20H3'), doc: d('M6 3h9l4 4v14H6zM9 12h7M9 16h7'), org: d('M4 21V5l9-2v18M13 9l7 2v10M3 21h18'),
  card: I(<><rect x="3" y="5" width="18" height="14" rx="2.5" /><path d="M3 10h18M7 15h4" /></>), cog: I(<><path d="M4 7h10M18 7h2M4 17h2M10 17h10" /><circle cx="16" cy="7" r="2" /><circle cx="8" cy="17" r="2" /></>),
  dots: I(<g fill="currentColor" stroke="none"><circle cx="12" cy="5" r="1.7" /><circle cx="12" cy="12" r="1.7" /><circle cx="12" cy="19" r="1.7" /></g>),
  down: d('M12 4v11M7 11l5 5 5-5M5 20h14'), check: d('M5 12.5l4.5 4.5L19 7'), mail: I(<><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 7l9 7 9-7" /></>), bell: d('M6 17V11a6 6 0 0 1 12 0v6l2 2H4zM10 21h4'),
  clock: I(<><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>), eye: I(<><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></>), x: d('M6 6l12 12M18 6L6 18'), plus: d('M12 5v14M5 12h14'),
  edit: d('M4 20l4-1L19 8l-3-3L5 16z'), copy: I(<><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V4H4v12h4" /></>), back: d('M15 5l-7 7 7 7'), spark: d('M12 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2z'), clip: d('M8 12l6-6a3 3 0 0 1 4 4l-8 8a5 5 0 0 1-7-7l7-7'),
  search: I(<><circle cx="11" cy="11" r="6.5" /><path d="M16 16l4.5 4.5" /></>), pause: d('M9 5v14M15 5v14'), play: d('M7 5l12 7-12 7z'), skip: d('M5 5l10 7-10 7zM19 5v14'), undo: d('M9 7L4 12l5 5M4 12h10a5 5 0 0 1 0 10h-2'), chev: d('M6 9l6 6 6-6'), up: d('M6 15l6-6 6 6'),
  out: d('M14 4h5v16h-5M10 8l-4 4 4 4M6 12h9'), link: d('M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1'), list: I(<><circle cx="5" cy="7" r="1" /><circle cx="5" cy="17" r="1" /><path d="M10 7h10M10 17h10" /></>), user: I(<><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4 4-6 8-6s8 2 8 6" /></>), upload: d('M12 16V5M7 9l5-5 5 5M5 20h14'),
};
export type IconName = keyof typeof ic;

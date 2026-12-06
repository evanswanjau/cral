/**
 * Line icons for v2, drawn on a 24 grid with a 1.75 stroke so they sit
 * with Instrument Sans at 15-16 px. Inline SVG: no icon dependency, no
 * request, and never an emoji (conventions.md).
 */
export type IconName =
  | "search" | "calendar" | "pin" | "car" | "truck" | "machinery" | "driver"
  | "tag" | "key" | "phone" | "whatsapp" | "check" | "x" | "clock" | "alert"
  | "wifi-off" | "chevron-left" | "chevron-right" | "chevron-down" | "home"
  | "wallet" | "list" | "more" | "inbox" | "settings" | "users" | "megaphone"
  | "shield" | "receipt" | "spark" | "eye" | "wrench" | "box" | "tow"
  | "share" | "arrow-right" | "doc" | "camera" | "bell" | "refresh" | "command";

const P: Record<IconName, JSX.Element> = {
  search: <><circle cx="11" cy="11" r="6.5" /><path d="m20 20-4.2-4.2" /></>,
  calendar: <><rect x="3.5" y="5" width="17" height="15" rx="2.5" /><path d="M3.5 10h17M8 3v4M16 3v4" /></>,
  pin: <><path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11Z" /><circle cx="12" cy="10" r="2.3" /></>,
  car: <><path d="M4 16.5V13l1.8-4.6A2 2 0 0 1 7.7 7h8.6a2 2 0 0 1 1.9 1.4L20 13v3.5" /><path d="M3 13h18v3.5H3z" /><circle cx="7.5" cy="17.5" r="1.6" /><circle cx="16.5" cy="17.5" r="1.6" /></>,
  truck: <><path d="M2.5 6.5h11v10h-11zM13.5 10h4l3 3.3v3.2h-7" /><circle cx="6.5" cy="17.5" r="1.7" /><circle cx="16.8" cy="17.5" r="1.7" /></>,
  machinery: <><path d="M3 17.5h11M4 17.5V12h7l2 5.5" /><path d="M11 12 15 6l5 2-2 4" /><circle cx="6" cy="18" r="1.5" /><circle cx="11.5" cy="18" r="1.5" /></>,
  driver: <><circle cx="12" cy="8" r="3.5" /><path d="M5 20c.8-3.6 3.6-5.5 7-5.5s6.2 1.9 7 5.5" /></>,
  tag: <><path d="M3.5 12.3V4.5a1 1 0 0 1 1-1h7.8l8.2 8.2a1.4 1.4 0 0 1 0 2l-6.3 6.3a1.4 1.4 0 0 1-2 0Z" /><circle cx="8" cy="8" r="1.4" /></>,
  key: <><circle cx="8" cy="15" r="4" /><path d="m11 12 8.5-8.5M16 7l2.5 2.5M14 9l2 2" /></>,
  phone: <><rect x="7" y="2.5" width="10" height="19" rx="2.2" /><path d="M11 18.5h2" /></>,
  whatsapp: <><path d="M4.5 19.5 5.6 16A8 8 0 1 1 8.2 18.6Z" /><path d="M9.3 8.6c0 3.2 2.6 5.8 5.8 6.1l1.1-1.4-1.9-1-1 .9a4.6 4.6 0 0 1-2.4-2.4l.9-1-1-1.9Z" /></>,
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  x: <path d="M6 6l12 12M18 6 6 18" />,
  clock: <><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></>,
  alert: <><path d="M12 3.5 21.5 20h-19Z" /><path d="M12 10v4.5M12 17.3v.2" /></>,
  "wifi-off": <><path d="M3 3l18 18M8.6 12.9a5 5 0 0 1 6.2-.6M5 9.4A10 10 0 0 1 9 7.3M19 9.4a10 10 0 0 0-5-2.4" /><circle cx="12" cy="17.5" r="1" /></>,
  "chevron-left": <path d="m14.5 5.5-6.5 6.5 6.5 6.5" />,
  "chevron-right": <path d="m9.5 5.5 6.5 6.5-6.5 6.5" />,
  "chevron-down": <path d="m5.5 9.5 6.5 6.5 6.5-6.5" />,
  home: <><path d="M4 10.5 12 4l8 6.5V20H4Z" /><path d="M9.5 20v-5.5h5V20" /></>,
  wallet: <><rect x="3" y="6" width="18" height="13.5" rx="2.5" /><path d="M3 9.5h18M16 14.2h1.5" /></>,
  list: <path d="M8.5 6.5H20M8.5 12H20M8.5 17.5H20M4 6.5h.1M4 12h.1M4 17.5h.1" />,
  more: <><circle cx="6" cy="12" r="1.2" /><circle cx="12" cy="12" r="1.2" /><circle cx="18" cy="12" r="1.2" /></>,
  inbox: <><path d="M3.5 13.5 6 5h12l2.5 8.5V19h-17Z" /><path d="M3.5 13.5h5l1 2.5h5l1-2.5h5" /></>,
  settings: <><circle cx="12" cy="12" r="3" /><path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M5.5 18.5l1.7-1.7M16.8 7.2l1.7-1.7" /></>,
  users: <><circle cx="9" cy="8.5" r="3.2" /><path d="M3 19.5c.6-3.2 3-5 6-5s5.4 1.8 6 5" /><path d="M15.5 5.6a3.2 3.2 0 0 1 0 5.8M18 14.8c1.6.7 2.6 2.4 3 4.7" /></>,
  megaphone: <><path d="M3.5 10v4h3l9 4.5v-13l-9 4.5Z" /><path d="M7.5 14l1 5h2.5l-1-5M18.5 9.5a3.5 3.5 0 0 1 0 5" /></>,
  shield: <><path d="M12 3 19.5 6v5.6c0 4.5-3.2 8-7.5 9.4-4.3-1.4-7.5-4.9-7.5-9.4V6Z" /><path d="m8.8 12.2 2.3 2.3 4.2-4.3" /></>,
  receipt: <><path d="M5.5 3h13v18l-2.2-1.4-2.1 1.4-2.2-1.4-2.2 1.4-2.1-1.4-2.2 1.4Z" /><path d="M9 8h6M9 12h6M9 16h3" /></>,
  spark: <path d="M12 3.5 13.9 10l6.6 2-6.6 2L12 20.5 10.1 14l-6.6-2 6.6-2Z" />,
  eye: <><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" /><circle cx="12" cy="12" r="2.8" /></>,
  wrench: <path d="M14.5 6.5a4 4 0 0 0 5 5L12 19a2.1 2.1 0 0 1-3-3Zm0 0L17 4a4 4 0 0 0-2.5 2.5Z" />,
  box: <><path d="M3.5 7.5 12 3l8.5 4.5v9L12 21l-8.5-4.5Z" /><path d="M3.5 7.5 12 12l8.5-4.5M12 12v9" /></>,
  tow: <><path d="M2.5 16.5V10h8l2 3h4v3.5" /><path d="M16.5 13 21 6.5M21 6.5v4" /><circle cx="6" cy="17.5" r="1.6" /><circle cx="14" cy="17.5" r="1.6" /></>,
  share: <><circle cx="17.5" cy="5.5" r="2.5" /><circle cx="6.5" cy="12" r="2.5" /><circle cx="17.5" cy="18.5" r="2.5" /><path d="m8.7 10.8 6.6-4M8.7 13.2l6.6 4" /></>,
  "arrow-right": <path d="M4.5 12h15M13.5 6l6 6-6 6" />,
  doc: <><path d="M6 2.8h8l4 4V21H6Z" /><path d="M14 2.8v4h4M9 12h6M9 16h6" /></>,
  camera: <><path d="M3.5 7.5h4l1.8-2.5h5.4l1.8 2.5h4V19h-17Z" /><circle cx="12" cy="13" r="3.4" /></>,
  bell: <><path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15Z" /><path d="M10 20.5a2.2 2.2 0 0 0 4 0" /></>,
  refresh: <><path d="M19.5 8.5A8 8 0 0 0 5 7.5M4.5 15.5A8 8 0 0 0 19 16.5" /><path d="M19.5 4v4.5H15M4.5 20v-4.5H9" /></>,
  command: <path d="M9 9V6.5A2.5 2.5 0 1 0 6.5 9H17.5A2.5 2.5 0 1 0 15 6.5v11a2.5 2.5 0 1 0 2.5-2.5h-11A2.5 2.5 0 1 0 9 17.5Z" />,
};

export interface IconProps {
  name: IconName;
  size?: number;
  /** When set the icon is announced; otherwise it is decorative. */
  title?: string;
  className?: string;
}

export function Icon({ name, size = 20, title, className }: IconProps): JSX.Element {
  return (
    <svg
      className={className ? `cr-icon ${className}` : "cr-icon"}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      role={title ? "img" : undefined}
      aria-hidden={title ? undefined : true}
      aria-label={title}
      focusable="false"
    >
      {P[name]}
    </svg>
  );
}

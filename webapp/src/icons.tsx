import type { CSSProperties } from "react";

/**
 * Monoline SVG ikonka tizimi — .dc.html ICONS (70 ta) 1:1 ko'chirilgan.
 * CSS mask texnikasi bilan ranglanadi (icon(key,color,size)).
 */
export const ICONS: Record<string, string> = {
  home: "<path d='M3 10.5 12 3l9 7.5'/><path d='M5 9.7V21h14V9.7'/>",
  tests:
    "<rect x='6' y='4' width='12' height='16' rx='2'/><path d='M9.4 12l1.7 1.7L15 10'/><path d='M9 4V3h6v1'/>",
  live: "<path d='M13 2 4 14h7l-1 8 9-12h-7z' fill='#000' stroke='none'/>",
  duel: "<polyline points='14.5 17.5 3 6 3 3 6 3 17.5 14.5'/><line x1='13' y1='19' x2='19' y2='13'/><line x1='16' y1='16' x2='20' y2='20'/><line x1='19' y1='21' x2='21' y2='19'/><polyline points='14.5 6.5 18 3 21 3 21 6 17.5 9.5'/><line x1='5' y1='14' x2='9' y2='18'/><line x1='7' y1='17' x2='4' y2='20'/><line x1='3' y1='19' x2='5' y2='21'/>",
  interaktiv: "<path d='M12 3l7.5 4.5v9L12 21l-7.5-4.5v-9z'/><circle cx='12' cy='12' r='2.6'/>",
  sim: "<circle cx='12' cy='12' r='8.5'/><circle cx='12' cy='12' r='3.4'/>",
  courses: "<path d='M4 5.5A2 2 0 0 1 6 3.5h11v15H6a2 2 0 0 0-2 2z'/><path d='M17 3.5v15'/>",
  materials:
    "<path d='M3 7.5a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z'/>",
  reyting:
    "<path d='M7 4h10v4a5 5 0 0 1-10 0z'/><path d='M9 15h6M10 19h4M12 15v4'/><path d='M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3'/>",
  natijalar:
    "<path d='M4 21h16'/><rect x='5' y='11' width='4' height='9' rx='1'/><rect x='10' y='6' width='4' height='14' rx='1'/><rect x='15' y='14' width='4' height='6' rx='1'/>",
  premium: "<path d='M3 8l4 4 5-7 5 7 4-4v9H3z'/>",
  profile: "<circle cx='12' cy='8.5' r='3.8'/><path d='M5 20c0-3.6 3.2-5.5 7-5.5s7 1.9 7 5.5'/>",
  book: "<path d='M3 4.5A1.5 1.5 0 0 1 4.5 3H11v16H4.5A1.5 1.5 0 0 0 3 20.5z'/><path d='M21 4.5A1.5 1.5 0 0 0 19.5 3H13v16h6.5A1.5 1.5 0 0 1 21 20.5z'/>",
  repeat:
    "<polyline points='17 1 21 5 17 9'/><path d='M3 11V9a4 4 0 0 1 4-4h14'/><polyline points='7 23 3 19 7 15'/><path d='M21 13v2a4 4 0 0 1-4 4H3'/>",
  cap: "<path d='M22 10 12 5 2 10l10 5 10-5Z'/><path d='M6 12v5c0 1 2.5 3 6 3s6-2 6-3v-5'/>",
  game: "<rect x='2' y='7' width='20' height='10' rx='4'/><path d='M6 11v2M5 12h2'/><circle cx='16' cy='11.5' r='1'/><circle cx='18.5' cy='13' r='1'/>",
  trophy:
    "<path d='M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0z'/><path d='M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3'/>",
  bell: "<path d='M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9'/><path d='M13.7 21a2 2 0 0 1-3.4 0'/>",
  zap: "<path d='M13 2 3 14h7l-1 8 10-12h-7z'/>",
  target:
    "<circle cx='12' cy='12' r='9'/><circle cx='12' cy='12' r='5'/><circle cx='12' cy='12' r='1.2'/>",
  flame:
    "<path d='M12 3c3 4 5 6 5 9a5 5 0 0 1-10 0c0-1.6.6-3 1.6-4 .3 1.2 1 2 2 2.3C10.4 8 10.8 5.6 12 3z'/>",
  clock: "<circle cx='12' cy='12' r='9'/><path d='M12 7v5l3.5 2'/>",
  help: "<circle cx='12' cy='12' r='9'/><path d='M9.2 9.4a2.8 2.8 0 0 1 5.5.8c0 1.9-2.7 2.4-2.7 4.3'/><path d='M12 17.5h.01'/>",
  search: "<circle cx='11' cy='11' r='7'/><path d='M21 21l-4.35-4.35'/>",
  lock: "<rect x='4.5' y='10.5' width='15' height='10' rx='2'/><path d='M8 10.5V7a4 4 0 0 1 8 0v3.5'/>",
  checkCircle: "<circle cx='12' cy='12' r='9'/><path d='M8.2 12.4l2.6 2.6 4.8-5.4'/>",
  xCircle: "<circle cx='12' cy='12' r='9'/><path d='M9 9l6 6M15 9l-6 6'/>",
  check: "<path d='M4 12.5l5 5 11-12'/>",
  crown: "<path d='M4 18h16M4 18l-1.4-9 5.4 4L12 5l4 8 5.4-4L20 18'/>",
  gem: "<path d='M6 3h12l3 6-9 12L3 9z'/><path d='M3 9h18M8.5 3 6 9l6 12 6-12-2.5-6'/>",
  trendUp: "<polyline points='3 17 9 11 13 15 21 7'/><polyline points='15 7 21 7 21 13'/>",
  briefcase:
    "<rect x='3' y='7.5' width='18' height='12' rx='2'/><path d='M8.5 7.5V6a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2v1.5M3 13h18'/>",
  users:
    "<circle cx='9' cy='8' r='3.2'/><path d='M3.5 20c0-3.2 2.5-5 5.5-5s5.5 1.8 5.5 5'/><path d='M16 5.2a3.2 3.2 0 0 1 0 5.9M20.5 20c0-2.6-1.4-4.2-3.6-4.8'/>",
  alert: "<path d='M12 3.5 21.5 20h-19z'/><path d='M12 10v4M12 17h.01'/>",
  box: "<path d='M3 8l9-5 9 5v8l-9 5-9-5z'/><path d='M3 8l9 5 9-5M12 13v8'/>",
  star: "<path d='M12 3.5l2.6 5.5 5.9.7-4.4 4 1.2 5.8L12 16.8 6.7 19.5l1.2-5.8-4.4-4 5.9-.7z'/>",
  coins:
    "<ellipse cx='9' cy='6.5' rx='5.5' ry='2.5'/><path d='M3.5 6.5v5c0 1.4 2.5 2.5 5.5 2.5M3.5 11.5v5c0 1.4 2.5 2.5 5.5 2.5'/><ellipse cx='15' cy='13.5' rx='5.5' ry='2.5'/><path d='M9.5 13.9v5c0 1.4 2.5 2.4 5.5 2.4s5.5-1 5.5-2.4v-5'/>",
  scale: "<path d='M12 4v16M8 20h8M4 8h16M4 8l-2 5a3 3 0 0 0 6 0zM20 8l2 5a3 3 0 0 1-6 0z'/>",
  doc: "<path d='M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z'/><path d='M14 3v5h5M8.5 13h7M8.5 16.5h7'/>",
  refresh:
    "<path d='M20 11a8 8 0 0 0-14-4.5L4 8M4 4v4h4'/><path d='M4 13a8 8 0 0 0 14 4.5L20 16M20 20v-4h-4'/>",
  sparkle: "<path d='M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z'/>",
  award: "<circle cx='12' cy='9' r='5'/><path d='M9 13.5 8 21l4-2 4 2-1-7.5'/>",
  bookOpen:
    "<path d='M12 6c-2-1.4-5-1.4-8 0v12c3-1.4 6-1.4 8 0 2-1.4 5-1.4 8 0V6c-3-1.4-6-1.4-8 0z'/><path d='M12 6v12'/>",
  play: "<path d='M7 4.5v15l13-7.5z'/>",
  headphones:
    "<path d='M4 13a8 8 0 0 1 16 0'/><rect x='2.5' y='13' width='4.5' height='7' rx='2'/><rect x='17' y='13' width='4.5' height='7' rx='2'/>",
  video: "<rect x='2.5' y='6' width='13' height='12' rx='2'/><path d='M15.5 10l6-3v10l-6-3z'/>",
  download: "<path d='M12 3v12M7 11l5 5 5-5M4 20h16'/>",
  shield: "<path d='M12 3l7 3v5.5c0 4.5-3 7.5-7 9.5-4-2-7-5-7-9.5V6z'/><path d='M9 12l2 2 4-4.5'/>",
  calendar:
    "<rect x='3.5' y='5' width='17' height='16' rx='2'/><path d='M3.5 9.5h17M8 3v4M16 3v4'/>",
  chevRight: "<path d='M9 6l6 6-6 6'/>",
  sun: "<circle cx='12' cy='12' r='4.5'/><path d='M12 2.5v2M12 19.5v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2.5 12h2M19.5 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4'/>",
  moon: "<path d='M20 13.5A8 8 0 0 1 10.5 4 7 7 0 1 0 20 13.5z'/>",
  plus: "<path d='M12 5v14M5 12h14'/>",
  trash:
    "<path d='M4 7h16M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2M6.5 7l.8 12a2 2 0 0 0 2 1.9h5.4a2 2 0 0 0 2-1.9l.8-12'/><path d='M10 11v6M14 11v6'/>",
  pencil: "<path d='M4 20h4L19 9a2.1 2.1 0 0 0-3-3L5 17z'/><path d='M14 6l4 4'/>",
  radio2:
    "<circle cx='12' cy='12' r='2.2'/><path d='M8 8a6 6 0 0 0 0 8M16 16a6 6 0 0 0 0-8M5.5 5.5a10 10 0 0 0 0 13M18.5 18.5a10 10 0 0 0 0-13'/>",
  filter: "<path d='M3 5h18l-7 8.5V20l-4 1v-7.5z'/>",
  gear: "<circle cx='12' cy='12' r='3.2'/><path d='M12 2.5v3M12 18.5v3M4.2 7l2.6 1.5M17.2 15.5l2.6 1.5M4.2 17l2.6-1.5M17.2 8.5l2.6-1.5'/>",
  save: "<path d='M5 4h11l3 3v13H5z'/><path d='M8 4v5h7V4M8 20v-6h8v6'/>",
  eye: "<path d='M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z'/><circle cx='12' cy='12' r='3'/>",
  eyeOff:
    "<path d='M3 3l18 18'/><path d='M10.6 10.6a3 3 0 0 0 4.2 4.2'/><path d='M9.4 5.4A9.6 9.6 0 0 1 12 5.1c6 0 9.5 6.5 9.5 6.5a17 17 0 0 1-3.3 3.9M6.4 6.4C3.8 8.1 2.5 11.6 2.5 11.6s3.5 6.5 9.5 6.5c.9 0 1.8-.1 2.6-.4'/>",
  userPlus:
    "<circle cx='9.5' cy='8' r='3.4'/><path d='M3.5 20c0-3.2 2.6-5 6-5s6 1.8 6 5'/><path d='M19 8.5v5M16.5 11h5'/>",
  grid: "<rect x='3.5' y='3.5' width='7' height='7' rx='1.5'/><rect x='13.5' y='3.5' width='7' height='7' rx='1.5'/><rect x='3.5' y='13.5' width='7' height='7' rx='1.5'/><rect x='13.5' y='13.5' width='7' height='7' rx='1.5'/>",
  card: "<rect x='2.5' y='5.5' width='19' height='13' rx='2.5'/><path d='M2.5 10h19M6 14.5h4'/>",
  layers: "<path d='M12 3l9 5-9 5-9-5z'/><path d='M3 13l9 5 9-5M3 16.5l9 5 9-5'/>",
  activity: "<path d='M3 12h4l3 8 4-16 3 8h4'/>",
  ban: "<circle cx='12' cy='12' r='9'/><path d='M5.6 5.6l12.8 12.8'/>",
  chevLeft: "<path d='M15 6l-6 6 6 6'/>",
  arrowUp: "<path d='M12 19V5M6 11l6-6 6 6'/>",
  arrowDown: "<path d='M12 5v14M6 13l6 6 6-6'/>",
};

/** SVG ikonkani data-URI mask sifatida — istalgan rangda (spec icon() bilan aynan). */
export function iconStyle(key: string, color = "currentColor", size = 22): CSSProperties {
  const inner = ICONS[key] || "";
  const svg =
    "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='#000' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'>" +
    inner +
    "</svg>";
  const uri = `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
  return {
    display: "inline-block",
    width: size,
    height: size,
    backgroundColor: color,
    WebkitMask: `${uri} center/contain no-repeat`,
    mask: `${uri} center/contain no-repeat`,
    flexShrink: 0,
  };
}

/** Ikonka komponenti — <Icon name="home" color="var(--brand)" size={22} />. */
export function Icon({
  name,
  color = "currentColor",
  size = 22,
  style,
}: {
  name: string;
  color?: string;
  size?: number;
  style?: CSSProperties;
}) {
  return <span aria-hidden style={{ ...iconStyle(name, color, size), ...style }} />;
}

import type { Hotspot } from '@kliki/schema';

/** How a hotspot is drawn while editing: a spotlight dims the rest, as viewers see it. */
export const hotspotLook = ({ style }: Hotspot, color: string) =>
  style === 'spotlight'
    ? { borderColor: '#fff', boxShadow: '0 0 0 9999px rgb(0 0 0 / 0.45)' }
    : { borderColor: color };

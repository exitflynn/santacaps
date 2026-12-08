export interface HatAsset {
  id: string;
  name: string;
  url: string;
  /** Brim centre in the image, as fractions of its width and height. */
  anchor: { x: number; y: number };
  /** Brim width as a fraction of the image width. */
  brimWidth: number;
  /** Which way the tip hangs in the unflipped image. The default tilt leans that way. */
  flop: 'left' | 'right';
  custom?: boolean;
}

const BASE = import.meta.env.BASE_URL;

const drawn = (id: string, name: string, anchorY: number, brimWidth: number): HatAsset => ({
  id,
  name,
  url: `${BASE}hats/${id}.svg`,
  // Our own SVG caps are drawn on a 400x360 canvas, brim centred, tip flopping right.
  anchor: { x: 0.5, y: anchorY / 360 },
  brimWidth: brimWidth / 400,
  flop: 'right',
});

/** All caps, in gallery/cycling order. Filled by `initHats()`; uploaded caps are appended. */
export const HATS: HatAsset[] = [];

interface WebHatEntry {
  id: string;
  name: string;
  file: string;
  anchor: [number, number];
  brimWidth: number;
  flop: 'left' | 'right';
}

/**
 * Loads the downloaded caps (public/hats/web, built by scripts/fetch_hats.py) followed by
 * the caps drawn for this project. Missing downloads are fine: you just get fewer caps.
 */
export async function initHats(): Promise<void> {
  let web: HatAsset[] = [];
  try {
    const res = await fetch(`${BASE}hats/web/hats.json`);
    if (res.ok) {
      const entries = (await res.json()) as WebHatEntry[];
      web = entries.map((e) => ({
        id: e.id,
        name: e.name,
        url: `${BASE}hats/web/${e.file}`,
        anchor: { x: e.anchor[0], y: e.anchor[1] },
        brimWidth: e.brimWidth,
        flop: e.flop,
      }));
    }
  } catch {
    // no downloaded caps
  }
  HATS.splice(
    0,
    HATS.length,
    ...web,
    drawn('santa', 'Drawn Santa', 290, 340),
    drawn('candy', 'Candy cane', 290, 340),
    drawn('elf', 'Elf', 290, 320),
    drawn('beanie', 'Beanie', 285, 324),
  );
}

export function customHat(url: string, name: string): HatAsset {
  // For an uploaded PNG we don't know where the brim is: assume it spans the
  // image's bottom edge. The user can fix the rest by hand.
  return { id: `custom-${Date.now()}`, name, url, anchor: { x: 0.5, y: 0.92 }, brimWidth: 1, flop: 'right', custom: true };
}

const cache = new Map<string, Promise<HTMLImageElement>>();
export function loadHatImage(asset: HatAsset): Promise<HTMLImageElement> {
  let p = cache.get(asset.url);
  if (!p) {
    p = new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error(`could not load cap ${asset.name}`));
      img.src = asset.url;
    });
    cache.set(asset.url, p);
  }
  return p;
}

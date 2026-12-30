import type { DeckToken } from './deck';

type MarpCore = typeof import('@marp-team/marp-core').default;

let marpClass: MarpCore | null = null;

async function getMarpClass(): Promise<MarpCore> {
  if (marpClass) return marpClass;
  try {
    const marpModule = await import('@marp-team/marp-core');
    marpClass = (marpModule.Marp || marpModule.default || marpModule) as MarpCore;
    return marpClass;
  } catch (error) {
    console.error('Failed to load Marp Core:', error);
    throw new Error('Failed to load Marp Core', { cause: error });
  }
}


export interface MarpThemeSummary {
  name: string;
  width: number;
  height: number;
  sizes: { name: string; width: number; height: number }[];
}

export interface NativeMarpRender {
  html: string;
  css: string;
  comments: string[][];
  slideTokens: DeckToken[][];
}

/** Single typed boundary around official Marp Core. No DOM or review policy belongs here. */
export async function renderNativeMarp(markdown: string): Promise<NativeMarpRender> {
  const Marp = await getMarpClass();
  const marp = new Marp({
    html: false,
    script: false,
    emoji: { shortcode: true, unicode: true },
  });
  const result = marp.render(markdown);
  const slideTokens = (marp as unknown as { lastSlideTokens?: DeckToken[][] }).lastSlideTokens ?? [];
  return { html: result.html, css: result.css, comments: result.comments, slideTokens };
}

/** Theme and size information read directly from the Marp renderer, not a hardcoded list. */
export interface MarpThemeSummary {
  name: string;
  width: number;
  height: number;
  sizes: { name: string; width: number; height: number }[];
}

let themeCatalog: MarpThemeSummary[] | null = null;

export async function getMarpThemeCatalog(): Promise<MarpThemeSummary[]> {
  if (themeCatalog) return themeCatalog;
  const Marp = await getMarpClass();
  const marp = new Marp({
    html: false,
    script: false,
    emoji: { shortcode: true, unicode: true },
  });
  const parsePixels = (value: string | undefined): number => {
    const parsed = Number.parseInt(value ?? '', 10);
    return Number.isFinite(parsed) ? parsed : 0;
  };
  themeCatalog = Array.from(marp.themeSet.themes()).map(theme => {
    const rawSizes = theme.meta?.size;
    const entries = Array.isArray(rawSizes) ? rawSizes : typeof rawSizes === 'string' ? [rawSizes] : [];
    const sizes = entries.flatMap(entry => {
      if (typeof entry !== 'string') return [];
      const [name, width, height] = entry.trim().split(/\s+/);
      const widthPx = parsePixels(width);
      const heightPx = parsePixels(height);
      return name && widthPx > 0 && heightPx > 0 ? [{ name, width: widthPx, height: heightPx }] : [];
    });
    return {
      name: theme.name,
      width: theme.widthPixel ?? parsePixels(theme.width),
      height: theme.heightPixel ?? parsePixels(theme.height),
      sizes,
    };
  });
  return themeCatalog;
}

'use client';

import type { DraftStep } from '@kliki/doc';
import { editPage, PageFrame, placeOf, type SavedPage } from '@kliki/page';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useT } from '@/components/i18n';
import type { SignedImage } from './use-demo-doc';

/** A saved page with fresh links to everything it shows. */
export type LoadedPage = { page: SavedPage; files: Record<string, string> };
export type Spot = { x: number; y: number; w: number; h: number };

/** Links last an hour; pages themselves never change. */
const FRESH_MS = 40 * 60 * 1000;
const loaded = new Map<string, { at: number; page: Promise<LoadedPage> }>();

export function loadPage(workspaceId: string, assetId: string): Promise<LoadedPage> {
  const key = `${workspaceId}/${assetId}`;
  const known = loaded.get(key);
  if (known && Date.now() - known.at < FRESH_MS) return known.page;
  const page = (async () => {
    const response = await fetch(`/api/w/${workspaceId}/pages?ids=${assetId}`);
    if (!response.ok) throw new Error(String(response.status));
    const signed = (await response.json()) as {
      pages: Record<string, { src: string }>;
      files: Record<string, string>;
    };
    const saved = await fetch(signed.pages[assetId]!.src);
    if (!saved.ok) throw new Error(String(saved.status));
    return { page: (await saved.json()) as SavedPage, files: signed.files };
  })();
  loaded.set(key, { at: Date.now(), page });
  page.catch(() => loaded.delete(key));
  return page;
}

/** The saved page of a step, or null while it loads. */
export function useWebPage(workspaceId: string, assetId: string | null) {
  const [state, setState] = useState<{ id: string; found: LoadedPage | null } | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!assetId) return;
    let live = true;
    loadPage(workspaceId, assetId).then(
      (found) => live && setState({ id: assetId, found }),
      () => live && setState({ id: assetId, found: null }),
    );
    return () => {
      live = false;
    };
  }, [workspaceId, assetId, attempt]);
  const mine = state && state.id === assetId ? state : null;
  return {
    page: mine?.found ?? null,
    failed: !!mine && !mine.found,
    retry: () => {
      setState(null);
      setAttempt((n) => n + 1);
    },
  };
}

type Props = {
  step: DraftStep;
  loaded: LoadedPage;
  images: Map<string, SignedImage>;
  scriptPath: string;
  /** Elements whose places are wanted. */
  spots: number[];
  /** Set to what finds the element at a place in percent. */
  findRef: React.RefObject<Find>;
  placesRef?: React.RefObject<Map<number, Spot>>;
  children: (places: Map<number, Spot>) => React.ReactNode;
};
export type Find = (x: number, y: number) => Promise<number | null>;

/** A saved page with its changes, scaled to the space it has. */
export function WebPageView({
  step,
  loaded,
  images,
  scriptPath,
  spots,
  findRef,
  placesRef,
  children,
}: Props) {
  const t = useT();
  const box = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const inner = useRef<PageFrame | null>(null);
  const [places, setPlaces] = useState(new Map<number, Spot>());
  const [state, setState] = useState<'loading' | 'shown' | 'failed'>('loading');
  const { page } = loaded;

  const edits = step.page?.edits;
  // The list is a new one after every change to the demo.
  const editsKey = JSON.stringify(edits);
  // Pictures put in place of others count among the page's files.
  const files = useRef<Record<string, string>>({});
  const replaced = (edits ?? []).flatMap((e) => (e.type === 'image' ? [e.assetId] : []));
  const ready = replaced.every((id) => images.has(id));

  const wanted = useRef(spots);
  const look = useCallback(async () => {
    const seen = await inner.current?.look(wanted.current);
    if (!seen) return;
    const next = new Map(
      [...seen].flatMap(([k, s]) => {
        const place = placeOf(page, s.box);
        return place ? [[k, place] as const] : [];
      }),
    );
    if (placesRef) placesRef.current = next;
    setPlaces(next);
  }, [page, placesRef]);

  const spotKey = spots.join(',');
  useEffect(() => {
    wanted.current = spots;
    void look();
    // Only when the list is another one, not for each new array.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spotKey, look]);

  useEffect(() => {
    if (!ready) return;
    for (const id of replaced) files.current[id] = images.get(id)!.src;
    let live = true;
    const show = async () => {
      if (!inner.current) {
        Object.assign(files.current, loaded.files);
        inner.current = new PageFrame(
          frame.current!,
          { src: new URL(scriptPath, location.href).href },
          files.current,
          page.quirks,
        );
      }
      const ok = await inner.current.open(editPage(page, edits ?? []));
      if (!live) return;
      setState(ok ? 'shown' : 'failed');
      await look();
    };
    // Not at every letter while someone types.
    const timer = setTimeout(
      () => void show().catch(() => live && setState('failed')),
      inner.current ? 150 : 0,
    );
    return () => {
      live = false;
      clearTimeout(timer);
    };
    // The rest follows from the page and its changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editsKey, ready, page]);

  useEffect(() => {
    const fit = () => {
      if (box.current && frame.current)
        frame.current.style.transform = `scale(${box.current.clientWidth / page.width})`;
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(box.current!);
    return () => observer.disconnect();
  }, [page.width]);

  useEffect(() => {
    findRef.current = async (x, y) =>
      (await inner.current?.at((x / 100) * page.width, (y / 100) * page.height)) ?? null;
  }, [findRef, page]);

  return (
    <div ref={box} className="absolute inset-0 overflow-hidden" aria-busy={state === 'loading'}>
      <iframe
        ref={frame}
        title={t('webPage.frame')}
        tabIndex={-1}
        aria-hidden="true"
        className="pointer-events-none block origin-top-left border-0 bg-white"
        style={{ width: page.width, height: page.height }}
      />
      {state === 'failed' ? (
        <p className="absolute inset-0 flex items-center justify-center bg-paper text-sm text-muted">
          {t('webPage.failed')}
        </p>
      ) : null}
      {children(places)}
    </div>
  );
}

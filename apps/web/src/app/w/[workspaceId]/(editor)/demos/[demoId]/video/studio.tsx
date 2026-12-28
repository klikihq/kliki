'use client';

import type { MessageKey } from '@kliki/i18n';
import { direction } from '@kliki/player';
import { languageName } from '@kliki/schema';
import {
  BOARD_LIMITS,
  check,
  fillText,
  fitBoard,
  namesIn,
  NoStage,
  personal,
  plan,
  walkthrough,
  type Board,
  type Material,
  type Plan,
  type Stereo,
  type Still,
} from '@kliki/studio';
import {
  Alert,
  ArrowLeftIcon,
  Button,
  buttonVariants,
  cn,
  DownloadIcon,
  Menu,
  MenuContent,
  MenuItem,
  MenuTrigger,
  PlayIcon,
  Select,
  SparkIcon,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  UndoIcon,
} from '@kliki/ui';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useT } from '@/components/i18n';
import { FilmError } from '../film';
import { loadDemo, translated, type Demo } from '../exports/source';
import { LaunchDialog } from './launch-dialog';
import { LookTab } from './look';
import { beatFor, soundFor, type OwnMusic, type Sounds } from './make';
import { MakeDialog, type Target } from './make-dialog';
import {
  clipSound,
  type DemoFacts,
  demoSounds,
  factsOf,
  materialOf,
  ownLogo,
  stepsAbout,
  voiceSound,
} from './material';
import type { Person } from './people';
import { PeopleTab, type OnePerson } from './people-tab';
import { Preview } from './preview';
import { Scenes } from './scenes';
import { SoundTab, unspoken } from './sound';
import { useBoards } from './use-boards';

type Props = {
  workspaceId: string;
  demoId: string;
  title: string;
  saved: Record<string, { version: number; board: Board }>;
  /** Voice recordings that are still there, and whether AI made them. */
  sounds: Record<string, boolean>;
  aiRecipient: string | null;
  canManageAi: boolean;
  canManageSpeech: boolean;
};
type Loaded = { demo: Demo; facts: DemoFacts; logo: Still | null };

const problemOf = (error: unknown): MessageKey =>
  error instanceof FilmError
    ? error.key
    : error instanceof NoStage
      ? 'video.noStage'
      : 'video.loadFailed';

export function VideoStudio(props: Props) {
  const t = useT();
  const { demoId } = props;
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [error, setError] = useState<MessageKey | null>(null);
  useEffect(() => {
    const stop = new AbortController();
    (async () => {
      const demo = await loadDemo(demoId, stop.signal);
      const [facts, logo] = await Promise.all([factsOf(demo, stop.signal), ownLogo(demo)]);
      if (!stop.signal.aborted) setLoaded({ demo, facts, logo });
    })().catch((e: unknown) => {
      if (!stop.signal.aborted) setError(problemOf(e));
    });
    return () => stop.abort();
  }, [demoId]);

  if (loaded && loaded.demo.data.steps.some((s) => loaded.facts.screen(s.id)))
    return <Studio {...props} {...loaded} />;
  return (
    <div className="flex h-dvh flex-col bg-paper">
      <Header {...props} />
      <main id="main" className="flex flex-1 items-center justify-center p-6">
        {error || loaded ? (
          <Alert tone={error ? 'error' : 'info'} className="max-w-md">
            {t(error ?? 'video.empty')}
          </Alert>
        ) : (
          <p role="status" className="text-sm text-muted">
            {t('video.loading')}
          </p>
        )}
      </main>
    </div>
  );
}

function Header({
  workspaceId,
  demoId,
  title,
  children,
}: Pick<Props, 'workspaceId' | 'demoId' | 'title'> & { children?: React.ReactNode }) {
  const t = useT();
  return (
    <header className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-line px-3 py-2">
      <Link
        href={`/w/${workspaceId}/demos/${demoId}`}
        className={buttonVariants({ variant: 'ghost', size: 'sm', className: 'px-2' })}
        aria-label={t('video.back')}
        title={t('video.back')}
      >
        <ArrowLeftIcon />
      </Link>
      <h1 className="min-w-0 truncate text-sm font-semibold">
        {t('video.of', { title: title || t('editor.untitled') })}
      </h1>
      {children}
    </header>
  );
}

const RATIO = { wide: 16 / 9, tall: 9 / 16, square: 1 } as const;
const tabs = ['scenes', 'look', 'sound', 'people'] as const;
const nobody: OnePerson = { name: '', company: '', logo: null };
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

function Studio(props: Props & Loaded) {
  const t = useT();
  const { demo, facts, logo, demoId, workspaceId } = props;
  const [language, setLanguage] = useState('');
  const { boards, change, undo, canUndo, state, error: saveError } = useBoards(demoId, props.saved);
  const [sounds, setSounds] = useState<Record<string, boolean>>(() => ({
    ...demoSounds(demo),
    ...props.sounds,
  }));
  const [own, setOwn] = useState<OwnMusic | null>(null);
  const [person, setPerson] = useState<OnePerson>(nobody);
  const [chosen, setChosen] = useState<string | null>(null);
  const [dialog, setDialog] = useState<'launch' | 'make' | null>(null);
  const [many, setMany] = useState<Target[] | null>(null);
  const [fresh, setFresh] = useState(false);
  const [tab, setTab] = useState<(typeof tabs)[number]>('scenes');

  const local = useMemo(() => translated(demo, language || null), [demo, language]);
  const steps = useMemo(() => stepsAbout(local, facts), [local, facts]);
  const rtl = direction(local.language) === 'rtl';
  const first = useMemo(
    () =>
      walkthrough({
        title: local.data.title,
        end: local.data.end.message,
        button: local.data.end.button?.text ?? '',
        steps,
      }),
    [local, steps],
  );
  const kept = boards[language];
  const board = useMemo(() => (kept ? fitBoard(kept, steps) : first), [kept, steps, first]);
  const set = (next: Board, of = '') => {
    setFresh(false);
    change(language, board, next, of);
  };

  const variables = local.data.variables;
  const boardFor = useCallback(
    (who: Person, own = board): Board => {
      const values: Record<string, string> = { ...variables };
      if (who.name.trim()) values.name = who.name;
      if (who.company.trim()) values.company = who.company;
      const done = personal(own, values);
      return {
        ...done,
        // A recording that is gone, or of other words, isn't played.
        scenes: done.scenes.map((s) =>
          s.voice?.assetId && s.voice.assetId in sounds ? s : { ...s, voice: null },
        ),
      };
    },
    [board, variables, sounds],
  );
  const shown = useMemo(() => boardFor(person), [boardFor, person]);
  // Always the same object for the same storyboard: a new one stops the player.
  const film = useMemo(
    () => plan(shown, facts, { beat: beatFor(shown.look, own), rtl }),
    [shown, facts, own, rtl],
  );

  const problems = useMemo(
    () => check(board, film, { steps, facts, words: facts.words }),
    [board, film, steps, facts],
  );

  const known = useRef(sounds);
  useEffect(() => {
    known.current = sounds;
  }, [sounds]);
  const theirs = person.logo;
  const materialFor = useCallback(
    (other: Still | null = theirs) =>
      materialOf(local, facts, {
        logos: [other, logo].filter((l) => l !== null),
        ai: (id) => !!known.current[id],
      }),
    [local, facts, logo, theirs],
  );

  // Recordings are fetched once, however often the video is played or made.
  const [voices] = useState(() => new Map<string, Promise<Stereo | null>>());
  const heard: Sounds = useMemo(() => {
    const once = (key: string, get: () => Promise<Stereo | null>) => {
      const have = voices.get(key);
      if (have) return have;
      const got = get();
      got.catch(() => voices.delete(key));
      voices.set(key, got);
      return got;
    };
    return {
      voice: (id) => once(id, () => voiceSound(demoId, id)),
      clip: (step) => once(`clip ${step}`, () => clipSound(demo, step)),
      own,
    };
  }, [voices, demoId, demo, own]);

  const place = useRef<HTMLDivElement>(null);
  const player = useRef<Preview | null>(null);
  const [now, setNow] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [problem, setProblem] = useState<MessageKey | null>(null);
  useEffect(() => {
    const preview = new Preview(place.current!, {
      time: setNow,
      playing: setPlaying,
      failed: (e) => setProblem(problemOf(e)),
    });
    player.current = preview;
    return () => {
      player.current = null;
      preview.close();
    };
  }, []);

  const [material, setMaterial] = useState<Material | null>(null);
  useEffect(() => {
    let live = true;
    materialFor().then(
      (made) => live && setMaterial(made),
      (e: unknown) => live && setProblem(problemOf(e)),
    );
    return () => {
      live = false;
    };
  }, [materialFor]);
  const { shape, ground } = shown.look;
  const latest = useRef({ film, look: shown.look });
  const open = useRef<{ film: Plan } | null>(null);
  useEffect(() => {
    latest.current = { film, look: shown.look };
    if (open.current && open.current.film !== film) {
      open.current.film = film;
      player.current?.change(film);
    }
  }, [film, shown.look]);
  // Another shape, color, language or logo: everything is drawn anew.
  useEffect(() => {
    if (!material) return;
    try {
      player.current?.open(latest.current.film, latest.current.look, material);
      open.current = { film: latest.current.film };
    } catch (e) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- only the browser knows
      setProblem(problemOf(e));
    }
  }, [material, shape, ground]);

  async function toggle() {
    const preview = player.current;
    if (!preview) return;
    if (playing) {
      preview.pause();
      return;
    }
    setPreparing(true);
    setProblem(null);
    try {
      await preview.play(async () => {
        // Lets the words appear before the computer is busy.
        await new Promise((r) => setTimeout(r, 30));
        return soundFor(film, shown.look, heard);
      });
    } catch (e) {
      setProblem(e instanceof FilmError ? e.key : 'video.errors.failed');
    } finally {
      setPreparing(false);
    }
  }
  const seek = (time: number) => player.current?.seek(time);
  function choose(id: string | null) {
    setChosen(id);
    const part = film.parts.find((p) => p.scene.id === id);
    // Where its words can be read.
    if (part) seek(part.from + Math.min(part.words[0] + 1, part.length - 0.2));
  }

  const silent = unspoken(board, sounds).length;
  const named = board.scenes.some((s) =>
    namesIn(`${s.text} ${s.note}`).some((n) => n === 'name' || n === 'company'),
  );
  const languages = local.data.languages ?? [];
  const look = (next: Board['look']) => set({ ...board, look: next }, 'look');

  return (
    <div className="flex min-h-dvh flex-col bg-paper lg:h-dvh">
      <Header {...props}>
        <span role="status" className="flex items-center gap-2 text-sm">
          <span
            className={cn(
              'rounded-md px-2 py-0.5 text-xs font-medium',
              state === 'error' ? 'bg-danger/10 text-danger-ink' : 'bg-ink/7 text-ink',
            )}
          >
            {t(`video.save.${state}`)}
          </span>
        </span>
        <div className="ml-auto flex flex-wrap items-center gap-1">
          {languages.length > 1 ? (
            <Select
              aria-label={t('video.language')}
              className="w-auto"
              value={language}
              onChange={(e) => {
                setLanguage(e.target.value);
                setChosen(null);
              }}
            >
              {languages.map((l, i) => (
                <option key={l.code} value={i ? l.code : ''}>
                  {languageName(l.code)}
                </option>
              ))}
            </Select>
          ) : null}
          <Button
            variant="ghost"
            size="sm"
            className="px-2"
            disabled={!canUndo}
            aria-label={t('video.undo')}
            title={t('video.undo')}
            onClick={() => {
              const where = undo();
              if (where !== null) setLanguage(where);
            }}
          >
            <UndoIcon />
          </Button>
          <Menu>
            <MenuTrigger asChild>
              <Button variant="secondary" size="sm">
                <SparkIcon />
                {t('video.start.title')}
              </Button>
            </MenuTrigger>
            <MenuContent align="end">
              <MenuItem onSelect={() => setDialog('launch')}>{t('video.start.launch')}</MenuItem>
              <MenuItem
                onSelect={() => {
                  setChosen(null);
                  set({ ...first, look: board.look });
                }}
              >
                {t('video.start.walkthrough')}
              </MenuItem>
            </MenuContent>
          </Menu>
          <Button
            size="sm"
            onClick={() => {
              player.current?.pause();
              setMany(null);
              setDialog('make');
            }}
          >
            <DownloadIcon />
            {t('video.make.button')}
          </Button>
        </div>
      </Header>

      <main id="main" className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <section
          aria-label={t('video.preview')}
          className="flex min-w-0 flex-1 flex-col items-center justify-center gap-3 bg-surface p-3 sm:p-6"
        >
          {saveError ? (
            <Alert tone="error" className="flex max-w-xl flex-wrap items-center gap-3">
              <span className="flex-1">{t(saveError)}</span>
              {saveError === 'video.errors.changed' ? (
                <Button variant="secondary" size="sm" onClick={() => window.location.reload()}>
                  {t('video.reload')}
                </Button>
              ) : null}
            </Alert>
          ) : null}
          {problem ? (
            <Alert tone="error" className="max-w-xl">
              {t(problem)}
            </Alert>
          ) : null}
          <div
            ref={place}
            className="overflow-hidden rounded-lg bg-ink/10"
            style={{
              aspectRatio: RATIO[shape],
              width: `min(100%, calc((100dvh - 14rem) * ${RATIO[shape]}))`,
            }}
          />
          <div className="flex w-full max-w-3xl items-center gap-3">
            <Button
              size="sm"
              variant="secondary"
              disabled={!material || preparing}
              onClick={() => void toggle()}
            >
              {playing ? null : <PlayIcon />}
              {t(playing ? 'video.pause' : 'video.play')}
            </Button>
            <input
              type="range"
              aria-label={t('video.position')}
              aria-valuetext={`${clock(now)} / ${clock(film.seconds)}`}
              className="min-h-9 min-w-0 flex-1 accent-ink pointer-coarse:min-h-11"
              min={0}
              max={film.seconds}
              step={0.1}
              value={Math.min(now, film.seconds)}
              onChange={(e) => seek(e.target.valueAsNumber)}
            />
            <span className="text-xs text-muted tabular-nums">
              {clock(now)} / {clock(film.seconds)}
            </span>
          </div>
          <p role="status" className="min-h-5 text-sm text-muted">
            {preparing ? t('video.preparing') : fresh ? t('video.launch.done') : ''}
          </p>
        </section>

        <aside className="flex min-h-0 w-full flex-col border-t border-line lg:w-104 lg:border-t-0 lg:border-l">
          <Tabs
            value={tab}
            onValueChange={(name) => setTab(tabs.find((x) => x === name) ?? 'scenes')}
            className="flex min-h-0 flex-1 flex-col"
          >
            <div className="p-3 pb-0">
              <TabsList aria-label={t('video.tabsLabel')}>
                {tabs.map((name) => (
                  <TabsTrigger key={name} value={name}>
                    {t(`video.tabs.${name}`)}
                  </TabsTrigger>
                ))}
              </TabsList>
            </div>
            <TabsContent value="scenes" className="min-h-0 flex-1 p-3 lg:overflow-y-auto">
              <Scenes
                board={board}
                plan={film}
                steps={steps}
                chosen={chosen}
                facts={facts}
                picture={material?.picture ?? null}
                onChoose={choose}
                onChange={set}
              />
            </TabsContent>
            <TabsContent value="look" className="min-h-0 flex-1 p-3 lg:overflow-y-auto">
              <LookTab look={board.look} onChange={look} />
            </TabsContent>
            <TabsContent value="sound" className="min-h-0 flex-1 p-3 lg:overflow-y-auto">
              <SoundTab
                board={board}
                demoId={demoId}
                workspaceId={workspaceId}
                lang={local.language}
                fallbacks={variables ?? {}}
                own={own}
                sounds={sounds}
                canManageSpeech={props.canManageSpeech}
                onOwn={setOwn}
                onLook={look}
                onSpoken={(spoken, ai) => {
                  setSounds((all) => ({
                    ...all,
                    ...Object.fromEntries([...spoken.values()].map((v) => [v.assetId!, ai])),
                  }));
                  set({
                    ...board,
                    scenes: board.scenes.map((s) => {
                      const voice = spoken.get(s.id);
                      // The words may have been changed meanwhile.
                      return voice && s.voice
                        ? { ...s, voice: { ...voice, text: s.voice.text } }
                        : s;
                    }),
                  });
                }}
              />
            </TabsContent>
            <TabsContent value="people" className="min-h-0 flex-1 p-3 lg:overflow-y-auto">
              <PeopleTab
                person={person}
                onPerson={(who) => {
                  setPerson(who);
                  // Where they appear.
                  if (!playing) seek(0);
                }}
                named={named}
                onAddNote={() => {
                  const [head, ...rest] = board.scenes;
                  if (head)
                    set({
                      ...board,
                      scenes: [{ ...head, note: t('video.people.noteDefault') }, ...rest],
                    });
                }}
                onMany={(people) => {
                  player.current?.pause();
                  setMany(people);
                  setDialog('make');
                }}
              />
            </TabsContent>
          </Tabs>
        </aside>
      </main>

      <LaunchDialog
        open={dialog === 'launch'}
        onOpenChange={(yes) => setDialog(yes ? 'launch' : null)}
        demoId={demoId}
        workspaceId={workspaceId}
        language={language}
        look={board.look}
        recipient={props.aiRecipient}
        canManageAi={props.canManageAi}
        onBoard={(next) => {
          setChosen(null);
          set(next);
          setFresh(true);
          setDialog(null);
          seek(0);
        }}
      />
      <MakeDialog
        open={dialog === 'make'}
        onOpenChange={(yes) => setDialog(yes ? 'make' : null)}
        title={fillText(local.data.title, variables ?? {}).slice(0, BOARD_LIMITS.text)}
        many={many}
        board={shown}
        boardFor={boardFor}
        facts={facts}
        rtl={rtl}
        sounds={heard}
        materialFor={materialFor}
        problems={problems}
        onFix={(next) => set(next)}
        onShow={(id) => {
          setDialog(null);
          setTab('scenes');
          choose(id);
        }}
        now={() => now}
        unspoken={silent}
      />
    </div>
  );
}

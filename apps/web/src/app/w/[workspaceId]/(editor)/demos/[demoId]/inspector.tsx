'use client';

import {
  captionText,
  endMessageText,
  setButtonText,
  setEndButton,
  setHotspot,
  setSettings,
  type DraftStep,
  type Y,
} from '@kliki/doc';
import {
  captionSides,
  deviceFrames,
  DEMO_LIMITS,
  hotspotStyles,
  type HotspotStyle,
} from '@kliki/schema';
import {
  Alert,
  BlurIcon,
  Button,
  Dialog,
  DialogContent,
  DuplicateIcon,
  Field,
  Input,
  Select,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
  TrashIcon,
} from '@kliki/ui';
import { useId, useState } from 'react';
import { useT } from '@/components/i18n';
import { apiErrorMessage } from '@/lib/api-errors';
import type { Area } from './canvas';
import { ChapterSection } from './chapter';
import { CommentsSection, openComments, type Comments } from './comments-section';
import { FlowSection, type LinkableDemo } from './flow-section';
import { FormSection, VariablesSection } from './form-editor';
import type { Notice } from './editor';
import type { DemoDoc, SignedImage } from './use-demo-doc';
import { SharedTextarea } from './shared-text';
import { PictureTextSection, type PictureText } from './picture-text';
import { PageAsideSection, PageSection } from './page-section';
import type { LoadedPage, Spot } from './web-page';
import { ClipSection } from './clip-section';
import { VoiceSection } from './voice-section';

type Props = {
  workspaceId: string;
  demoId: string;
  linkable: LinkableDemo[];
  /** Opens the voiceover of the whole demo. */
  /** The open tab. The editor opens the right one when it leads someone to a problem. */
  tab: InspectorTab;
  onTab: (tab: InspectorTab) => void;
  onSpeak: () => void;
  comments: Comments;
  doc: Y.Doc;
  step: DraftStep | null;
  isEnd: boolean;
  demo: DemoDoc;
  themeStyle: HotspotStyle;
  image: SignedImage | null;
  /** The step's saved web page, once it is loaded. */
  webPage: LoadedPage | null;
  chosen: number | null;
  onChoose: (k: number | null) => void;
  placeOf: (k: number) => Spot | undefined;
  blurAreas: Area[] | null;
  onBlurAreas: (areas: Area[] | null) => void;
  pictureText: PictureText;
  images: Map<string, SignedImage>;
  onImageReplaced: (image: SignedImage) => void;
  onNotice: (notice: Notice) => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onMove: (direction: -1 | 1) => void;
  isFirst: boolean;
  isLast: boolean;
  selectedCount: number;
};

export type InspectorTab = 'step' | 'flow' | 'sound' | 'notes';

export function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-3 border-b border-line px-4 py-4 last:border-b-0">
      <h2 className="text-sm font-semibold">{title}</h2>
      {children}
    </section>
  );
}

export function Inspector(props: Props) {
  const t = useT();
  const place = props.step?.id ?? (props.isEnd ? 'end' : null);
  const tabs = props.step
    ? (['step', 'flow', 'sound', 'notes'] as const)
    : (['step', 'notes'] as const);
  // The end screen has no way on and no sound. Its first tab shows until a step is chosen again.
  const shown = tabs.some((name) => name === props.tab) ? props.tab : 'step';
  const notes = place ? openComments(props.comments, place) : 0;
  return (
    <aside
      aria-label={t('editor.inspector')}
      className="min-h-0 overflow-y-auto border-line bg-paper max-md:flex-1 max-md:border-t md:w-80 md:shrink-0 md:border-l"
    >
      {place ? (
        <Tabs value={shown} onValueChange={(tab) => props.onTab(tab as InspectorTab)}>
          <div className="sticky top-0 z-10 border-b border-line bg-paper p-3">
            <TabsList aria-label={t('editor.settingsOf')}>
              {tabs.map((name) => (
                <TabsTrigger key={name} value={name}>
                  {t(`editor.tabs.${name}`)}
                  {name === 'notes' && notes ? (
                    <span className="rounded-full bg-ink px-1.5 text-[11px] leading-4 text-paper tabular-nums">
                      {notes}
                    </span>
                  ) : null}
                </TabsTrigger>
              ))}
            </TabsList>
          </div>
          {props.step ? (
            <StepPanel {...props} step={props.step} />
          ) : (
            <TabsContent value="step">
              <EndPanel {...props} />
            </TabsContent>
          )}
          <TabsContent value="notes">
            <CommentsSection
              key={place}
              demoId={props.demoId}
              place={place}
              comments={props.comments}
            />
          </TabsContent>
        </Tabs>
      ) : (
        <p className="p-4 text-sm text-muted">{t('editor.nothingSelected')}</p>
      )}
    </aside>
  );
}

function StepPanel(props: Props & { step: DraftStep }) {
  const t = useT();
  const { doc, step } = props;
  const hotspot = step.hotspot;
  const many = props.selectedCount > 1;
  const chapter = step.kind === 'chapter';
  const pictureText = (
    <PictureTextSection
      key={`text-${step.id}`}
      tool={{
        ...props.pictureText,
        start: (at) => {
          props.onBlurAreas(null);
          props.pictureText.start(at);
        },
      }}
      doc={doc}
      demoId={props.demoId}
      steps={props.demo.steps}
      images={props.images}
      onImage={props.onImageReplaced}
      onNotice={props.onNotice}
    />
  );

  return (
    <>
      <TabsContent value="step">
        {/* On top while it is used, next to the picture. */}
        {props.pictureText.on ? pictureText : null}
        {chapter ? (
          <ChapterSection
            key={`chapter-${step.id}`}
            doc={doc}
            demoId={props.demoId}
            step={step}
            onImage={props.onImageReplaced}
          />
        ) : null}
        {!step.page && step.pageAside && !step.video ? (
          <PageAsideSection doc={doc} step={step} />
        ) : null}
        {step.page && props.webPage ? (
          <PageSection
            key={`page-${step.id}`}
            doc={doc}
            demo={props.demo}
            demoId={props.demoId}
            step={step}
            loaded={props.webPage}
            chosen={props.chosen}
            onChoose={props.onChoose}
            placeOf={props.placeOf}
            onImage={props.onImageReplaced}
            onNotice={props.onNotice}
            linkable={props.linkable}
            workspaceId={props.workspaceId}
          />
        ) : null}
        <Section title={t(chapter ? 'chapter.text' : 'editor.caption')}>
          <Field
            label={t(chapter ? 'chapter.text' : 'editor.captionLabel')}
            hint={`${step.caption.length} / ${DEMO_LIMITS.caption}`}
          >
            {(p) => (
              <SharedTextarea
                key={step.id}
                {...p}
                as={Textarea}
                text={() => captionText(doc, step.id)}
                value={step.caption}
                maxLength={DEMO_LIMITS.caption}
                placeholder={chapter ? undefined : t('editor.captionPlaceholder')}
              />
            )}
          </Field>
          <p className="text-[13px] leading-5 text-muted">
            {t('editor.captionVariables', { example: '{{first_name}}' })}
          </p>
          {step.choices.length ? null : (
            <Field label={t('editor.buttonText')} hint={t('editor.buttonTextHint')}>
              {(p) => (
                <Input
                  {...p}
                  value={step.buttonText ?? ''}
                  maxLength={DEMO_LIMITS.buttonText}
                  placeholder={t('player.next')}
                  onChange={(e) => setButtonText(doc, step.id, e.target.value)}
                />
              )}
            </Field>
          )}
        </Section>

        {chapter ? null : (
          <Section title={t('editor.hotspot')}>
            {hotspot ? (
              <>
                <div className="grid grid-cols-2 items-end gap-3">
                  <Field label={t('editor.hotspotStyle')}>
                    {(p) => (
                      <Select
                        {...p}
                        value={hotspot.style ?? ''}
                        onChange={(e) =>
                          setHotspot(doc, step.id, {
                            ...hotspot,
                            style: (e.target.value || null) as HotspotStyle | null,
                          })
                        }
                      >
                        <option value="">
                          {t('editor.styleTheme', {
                            style: t(`hotspotStyles.${props.themeStyle}`),
                          })}
                        </option>
                        {hotspotStyles.map((s) => (
                          <option key={s} value={s}>
                            {t(`hotspotStyles.${s}`)}
                          </option>
                        ))}
                      </Select>
                    )}
                  </Field>
                  <Field label={t('editor.captionSide')}>
                    {(p) => (
                      <Select
                        {...p}
                        value={hotspot.side}
                        onChange={(e) =>
                          setHotspot(doc, step.id, {
                            ...hotspot,
                            side: e.target.value as typeof hotspot.side,
                          })
                        }
                      >
                        {captionSides.map((s) => (
                          <option key={s} value={s}>
                            {t(`captionSides.${s}`)}
                          </option>
                        ))}
                      </Select>
                    )}
                  </Field>
                </div>
                {hotspot.style === 'spotlight' ? (
                  <p className="text-sm text-muted">{t('editor.spotlightHint')}</p>
                ) : null}
                <div>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setHotspot(doc, step.id, null)}
                  >
                    {t('editor.removeHotspot')}
                  </Button>
                </div>
              </>
            ) : step.page ? (
              <p className="text-sm text-muted">{t('webPage.noHotspot')}</p>
            ) : (
              <>
                <p className="text-sm text-muted">{t('editor.noHotspot')}</p>
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() =>
                      setHotspot(doc, step.id, {
                        x: 44,
                        y: 46,
                        w: 12,
                        h: 8,
                        style: null,
                        side: 'auto',
                      })
                    }
                  >
                    {t('editor.addHotspot')}
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() =>
                      setHotspot(doc, step.id, {
                        x: 30,
                        y: 35,
                        w: 40,
                        h: 30,
                        style: 'spotlight',
                        side: 'auto',
                      })
                    }
                  >
                    {t('editor.addSpotlight')}
                  </Button>
                </div>
              </>
            )}
          </Section>
        )}

        <FormSection key={`form-${step.id}`} doc={doc} place={step.id} form={step.form ?? null} />
        <VariablesSection doc={doc} variables={props.demo.variables} />
        {chapter || step.page ? null : step.video ? (
          <Section title={t('editor.hide')}>
            <p className="text-sm text-muted">{t('clip.noBlur')}</p>
          </Section>
        ) : (
          <>
            {props.pictureText.on ? null : pictureText}
            <BlurSection {...props} />
          </>
        )}

        <Section
          title={
            many
              ? t('editor.selectedSteps', { count: props.selectedCount })
              : t('editor.stepSection')
          }
        >
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => props.onMove(-1)}
              disabled={props.isFirst}
            >
              {t('editor.moveUp')}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => props.onMove(1)}
              disabled={props.isLast}
            >
              {t('editor.moveDown')}
            </Button>
            <Button variant="secondary" size="sm" onClick={props.onDuplicate}>
              <DuplicateIcon />
              {t('editor.duplicate')}
            </Button>
            <Button variant="secondary" size="sm" onClick={props.onDelete} className="text-danger">
              <TrashIcon />
              {t('editor.delete')}
            </Button>
          </div>
        </Section>
      </TabsContent>
      <TabsContent value="flow">
        <FlowSection doc={doc} step={step} steps={props.demo.steps} demos={props.linkable} />
      </TabsContent>
      <TabsContent value="sound">
        <VoiceSection
          key={`voice-${step.id}`}
          doc={doc}
          workspaceId={props.workspaceId}
          demoId={props.demoId}
          step={step}
          onSpeak={props.onSpeak}
        />
        {step.page ? null : (
          <ClipSection
            key={`clip-${step.id}`}
            doc={doc}
            workspaceId={props.workspaceId}
            demoId={props.demoId}
            step={step}
            onImage={props.onImageReplaced}
          />
        )}
      </TabsContent>
    </>
  );
}

function BlurSection(props: Props & { step: DraftStep }) {
  const t = useT();
  const [confirm, setConfirm] = useState<'blur' | 'redact' | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const areas = props.blurAreas;

  async function apply(mode: 'blur' | 'redact') {
    if (!areas?.length) return;
    setBusy(true);
    setError(null);
    try {
      // Save first, so the server knows this step uses the image.
      await props.demo.saver.flush();
      const response = await fetch(`/api/assets/${props.step.assetId}/redact`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ areas, mode }),
      });
      const body = (await response.json().catch(() => ({}))) as SignedImage & { error?: string };
      if (!response.ok) {
        setError(t(apiErrorMessage(body.error)));
        return;
      }
      props.onImageReplaced(body);
      props.onBlurAreas(null);
      setConfirm(null);
      props.onNotice({
        tone: 'success',
        key: mode === 'blur' ? 'editor.blurred' : 'editor.redacted',
      });
    } catch {
      setError(t('common.errorOffline'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Section title={t('editor.hide')}>
      {areas === null ? (
        <>
          <p className="text-sm text-muted">{t('editor.hideIntro')}</p>
          <div>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                props.pictureText.stop();
                props.onBlurAreas([]);
              }}
              disabled={!props.image}
            >
              <BlurIcon />
              {t('editor.markAreas')}
            </Button>
          </div>
        </>
      ) : (
        <>
          <p className="text-sm" role="status">
            {areas.length ? t('editor.areasMarked', { count: areas.length }) : t('editor.markHint')}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={!areas.length} onClick={() => setConfirm('blur')}>
              {t('editor.applyBlur')}
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={!areas.length}
              onClick={() => setConfirm('redact')}
            >
              {t('editor.applyRedact')}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => props.onBlurAreas(null)}>
              {t('common.cancel')}
            </Button>
          </div>
        </>
      )}
      <Dialog open={confirm !== null} onOpenChange={(open) => !open && !busy && setConfirm(null)}>
        <DialogContent title={t('editor.hideConfirmTitle')} closeLabel={t('common.close')}>
          <div className="flex flex-col gap-4">
            <p>{t('editor.hideConfirmBody')}</p>
            <p className="text-sm text-muted">{t('editor.hideConfirmScope')}</p>
            {error ? <Alert tone="error">{error}</Alert> : null}
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setConfirm(null)} disabled={busy}>
                {t('common.cancel')}
              </Button>
              <Button
                variant="danger"
                onClick={() => confirm && void apply(confirm)}
                disabled={busy}
              >
                {busy
                  ? t('common.working')
                  : confirm === 'redact'
                    ? t('editor.applyRedact')
                    : t('editor.applyBlur')}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </Section>
  );
}

function EndPanel({ doc, demo }: Props) {
  const t = useT();
  const id = useId();
  const problem = demo.endProblem;
  return (
    <>
      <Section title={t('editor.endScreen')}>
        <Field
          label={t('editor.endMessage')}
          hint={`${demo.endMessage.length} / ${DEMO_LIMITS.endMessage}`}
        >
          {(p) => (
            <SharedTextarea
              {...p}
              as={Textarea}
              text={() => endMessageText(doc)}
              value={demo.endMessage}
              maxLength={DEMO_LIMITS.endMessage}
              placeholder={t('editor.endMessagePlaceholder')}
            />
          )}
        </Field>
        <Field
          label={t('editor.endButtonText')}
          error={
            problem === 'incomplete' && !demo.endButton.text.trim()
              ? t('editor.endButtonNeedsText')
              : undefined
          }
        >
          {(p) => (
            <Input
              {...p}
              value={demo.endButton.text}
              maxLength={DEMO_LIMITS.buttonText}
              placeholder={t('editor.endButtonTextPlaceholder')}
              onChange={(e) => setEndButton(doc, { text: e.target.value })}
            />
          )}
        </Field>
        <Field
          label={t('editor.endButtonUrl')}
          hint={t('editor.endButtonUrlHint')}
          error={
            problem === 'bad_link'
              ? t('validation.badLink')
              : problem === 'incomplete' && !demo.endButton.url.trim()
                ? t('editor.endButtonNeedsUrl')
                : undefined
          }
        >
          {(p) => (
            <Input
              {...p}
              type="url"
              inputMode="url"
              value={demo.endButton.url}
              maxLength={DEMO_LIMITS.url}
              placeholder="https://"
              onChange={(e) => setEndButton(doc, { url: e.target.value.trim() })}
            />
          )}
        </Field>
      </Section>
      <FormSection key="end" doc={doc} place="end" form={demo.endForm} />
      <VariablesSection doc={doc} variables={demo.variables} />
      <Section title={t('editor.playback')}>
        <label className="flex items-center gap-2 text-sm" htmlFor={`${id}-autoplay`}>
          <input
            id={`${id}-autoplay`}
            type="checkbox"
            className="size-4"
            checked={demo.settings.autoplay}
            onChange={(e) => setSettings(doc, { autoplay: e.target.checked })}
          />
          {t('editor.autoplay')}
        </label>
        {demo.settings.autoplay ? (
          <Field label={t('editor.autoplaySeconds')}>
            {(p) => (
              <Input
                {...p}
                type="number"
                min={DEMO_LIMITS.autoplayMin}
                max={DEMO_LIMITS.autoplayMax}
                value={demo.settings.autoplaySeconds}
                onChange={(e) => {
                  const n = Number(e.target.value);
                  if (Number.isFinite(n) && n > 0) setSettings(doc, { autoplaySeconds: n });
                }}
              />
            )}
          </Field>
        ) : null}
        <p className="text-sm text-muted">{t('editor.autoplayHint')}</p>
      </Section>
      <Section title={t('editor.frame')}>
        <Field label={t('editor.frameLabel')} hint={t('editor.frameHint')}>
          {(p) => (
            <Select
              {...p}
              value={demo.settings.frame}
              onChange={(e) =>
                setSettings(doc, { frame: e.target.value as typeof demo.settings.frame })
              }
            >
              {deviceFrames.map((f) => (
                <option key={f} value={f}>
                  {t(`frames.${f}`)}
                </option>
              ))}
            </Select>
          )}
        </Field>
      </Section>
    </>
  );
}

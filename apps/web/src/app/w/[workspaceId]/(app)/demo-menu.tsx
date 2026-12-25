'use client';

import {
  Alert,
  ArchiveIcon,
  Button,
  Dialog,
  DialogContent,
  Field,
  FolderIcon,
  Input,
  Menu,
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuTrigger,
  MoreIcon,
  Select,
  TrashIcon,
} from '@kliki/ui';
import { useState } from 'react';
import {
  archiveDemoAction,
  deleteFolderAction,
  deleteForGoodAction,
  placeDemoAction,
  renameFolderAction,
  restoreDemoAction,
  trashDemoAction,
} from '@/actions/organise';
import { useT } from '@/components/i18n';
import type { ActionState } from '@/lib/action-state';

type Folder = { id: string; name: string };

function useRun() {
  const [state, setState] = useState<ActionState>({});
  const [busy, setBusy] = useState(false);
  async function run(work: () => Promise<ActionState>, done?: () => void) {
    setBusy(true);
    try {
      const answer = await work();
      setState(answer);
      if (!answer.error) done?.();
    } catch {
      setState({ error: 'common.errorOffline' });
    } finally {
      setBusy(false);
    }
  }
  return { state, busy, run, clear: () => setState({}) };
}

/** What can be done with a demo in the list, besides opening it. */
export function DemoMenu({
  demo,
  folders,
  tags,
  archived,
}: {
  demo: { id: string; title: string; folder: Folder | null; tags: string[] };
  folders: Folder[];
  tags: string[];
  archived: boolean;
}) {
  const t = useT();
  const { state, busy, run, clear } = useRun();
  const [dialog, setDialog] = useState<'place' | 'trash' | null>(null);
  const [folder, setFolder] = useState(demo.folder?.id ?? '');
  const [newFolder, setNewFolder] = useState('');
  const [text, setText] = useState(demo.tags.join(', '));
  const close = () => setDialog(null);
  const open = (next: 'place' | 'trash') => {
    clear();
    setFolder(demo.folder?.id ?? '');
    setNewFolder('');
    setText(demo.tags.join(', '));
    setDialog(next);
  };

  return (
    <>
      <Menu>
        <MenuTrigger
          className="flex size-9 items-center justify-center rounded-lg hover:bg-ink/5 pointer-coarse:size-11"
          aria-label={t('organise.menu', { title: demo.title })}
        >
          <MoreIcon />
        </MenuTrigger>
        <MenuContent align="end">
          <MenuItem onSelect={() => open('place')}>
            <FolderIcon />
            {t('organise.place')}
          </MenuItem>
          <MenuItem onSelect={() => void run(() => archiveDemoAction(demo.id, !archived))}>
            <ArchiveIcon />
            {t(archived ? 'organise.unarchive' : 'organise.archive')}
          </MenuItem>
          <MenuSeparator />
          <MenuItem onSelect={() => open('trash')} className="text-danger">
            <TrashIcon />
            {t('organise.trash')}
          </MenuItem>
        </MenuContent>
      </Menu>
      <Dialog open={dialog === 'place'} onOpenChange={(o) => !o && close()}>
        <DialogContent title={t('organise.place')} closeLabel={t('common.close')}>
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              void run(
                () =>
                  placeDemoAction(demo.id, {
                    folderId: folder && folder !== 'new' ? folder : null,
                    newFolder: folder === 'new' ? newFolder : '',
                    tags: text
                      .split(',')
                      .map((x) => x.trim())
                      .filter(Boolean),
                  }),
                close,
              );
            }}
          >
            <Field label={t('organise.folder')}>
              {(p) => (
                <Select {...p} value={folder} onChange={(e) => setFolder(e.target.value)}>
                  <option value="">{t('organise.noFolder')}</option>
                  {folders.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
                  <option value="new">{t('organise.newFolder')}</option>
                </Select>
              )}
            </Field>
            {folder === 'new' ? (
              <Field label={t('organise.folderName')}>
                {(p) => (
                  <Input
                    {...p}
                    required
                    maxLength={60}
                    value={newFolder}
                    onChange={(e) => setNewFolder(e.target.value)}
                  />
                )}
              </Field>
            ) : null}
            <Field
              label={t('organise.tags')}
              hint={
                tags.length
                  ? t('organise.tagsUsed', { tags: tags.slice(0, 12).join(', ') })
                  : t('organise.tagsHint')
              }
            >
              {(p) => <Input {...p} value={text} onChange={(e) => setText(e.target.value)} />}
            </Field>
            {state.error ? <Alert tone="error">{t(state.error)}</Alert> : null}
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={close}>
                {t('common.cancel')}
              </Button>
              <Button type="submit" disabled={busy}>
                {t('organise.save')}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
      <Dialog open={dialog === 'trash'} onOpenChange={(o) => !o && close()}>
        <DialogContent title={t('editor.deleteTitle')} closeLabel={t('common.close')}>
          <div className="flex flex-col gap-4">
            <p>{t('editor.deleteBody', { title: demo.title })}</p>
            {state.error ? <Alert tone="error">{t(state.error)}</Alert> : null}
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={close}>
                {t('common.cancel')}
              </Button>
              <Button
                variant="danger"
                disabled={busy}
                onClick={() => void run(() => trashDemoAction(demo.id), close)}
              >
                {t('organise.trash')}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function TrashedDemo({ demo }: { demo: { id: string; title: string } }) {
  const t = useT();
  const { state, busy, run } = useRun();
  const [asking, setAsking] = useState(false);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant="secondary"
          disabled={busy}
          aria-label={t('organise.restoreOf', { title: demo.title })}
          onClick={() => void run(() => restoreDemoAction(demo.id))}
        >
          {t('organise.restore')}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled={busy}
          aria-label={t('organise.goodOf', { title: demo.title })}
          onClick={() => setAsking(true)}
        >
          {t('organise.good')}
        </Button>
      </div>
      {state.error ? <Alert tone="error">{t(state.error)}</Alert> : null}
      <Dialog open={asking} onOpenChange={setAsking}>
        <DialogContent title={t('organise.goodTitle')} closeLabel={t('common.close')}>
          <div className="flex flex-col gap-4">
            <p>{t('organise.goodBody', { title: demo.title })}</p>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setAsking(false)}>
                {t('common.cancel')}
              </Button>
              <Button
                variant="danger"
                disabled={busy}
                onClick={() =>
                  void run(
                    () => deleteForGoodAction(demo.id),
                    () => setAsking(false),
                  )
                }
              >
                {t('organise.good')}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export function FolderTools({ workspaceId, folder }: { workspaceId: string; folder: Folder }) {
  const t = useT();
  const { state, busy, run, clear } = useRun();
  const [dialog, setDialog] = useState<'rename' | 'delete' | null>(null);
  const [name, setName] = useState(folder.name);
  const close = () => setDialog(null);
  return (
    <div className="flex gap-2">
      <Button
        size="sm"
        variant="ghost"
        onClick={() => {
          clear();
          setName(folder.name);
          setDialog('rename');
        }}
      >
        {t('organise.renameFolder')}
      </Button>
      <Button
        size="sm"
        variant="ghost"
        onClick={() => {
          clear();
          setDialog('delete');
        }}
      >
        {t('organise.deleteFolder')}
      </Button>
      <Dialog open={!!dialog} onOpenChange={(o) => !o && close()}>
        <DialogContent
          title={t(dialog === 'delete' ? 'organise.deleteFolder' : 'organise.renameFolder')}
          closeLabel={t('common.close')}
        >
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              void run(
                () =>
                  dialog === 'delete'
                    ? deleteFolderAction(workspaceId, folder.id)
                    : renameFolderAction(folder.id, name),
                close,
              );
            }}
          >
            {dialog === 'delete' ? (
              <p>{t('organise.deleteFolderBody', { name: folder.name })}</p>
            ) : (
              <Field label={t('organise.folderName')}>
                {(p) => (
                  <Input
                    {...p}
                    required
                    maxLength={60}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                )}
              </Field>
            )}
            {state.error ? <Alert tone="error">{t(state.error)}</Alert> : null}
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={close}>
                {t('common.cancel')}
              </Button>
              <Button
                type="submit"
                variant={dialog === 'delete' ? 'danger' : 'primary'}
                disabled={busy}
              >
                {t(dialog === 'delete' ? 'organise.deleteFolder' : 'organise.save')}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

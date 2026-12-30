// What the card has no room for: which version, the three checks, and what is left to do.
/* oxlint-disable onekey/require-testid -- shadcn's Button is a DOM element: its test id is data-testid. */
import { Glyph } from '@onekeyhq/components/src/desktop/Glyph';
import { Button } from '@onekeyhq/components/src/desktop/ui/button';
import { PopoverTitle } from '@onekeyhq/components/src/desktop/ui/popover';
import { openUrlExternal } from '@onekeyhq/shared/src/utils/openUrlUtils';

import { GITHUB_RELEASES } from '../../TabPageHeader/components/UpdateCapsule.desktop';

import { Turning } from './UpdateMark';
import { checksOf, reasonOf } from './updateState';
import { useMoved } from './useMoved';
import { useUpdateWords } from './useUpdateWords';

import type { ICheckState } from './updateState';
import type { IUpdate } from './useUpdateWords';
import type { useUpdateCapsule } from '../../TabPageHeader/components/UpdateCapsule.desktop';

type ICapsule = ReturnType<typeof useUpdateCapsule>;

function State({ state }: { state: ICheckState }) {
  if (state === 'now') return <Turning />;
  if (state === 'done') return <Glyph name="done" className="ws-up-quiet" />;
  if (state === 'bad') return <Glyph name="alert" className="ws-up-bad" />;
  return <Glyph name="waiting" className="ws-up-quiet" />;
}

function Check({
  name,
  state,
  stateName,
  value,
}: {
  name: string;
  state: ICheckState;
  stateName: string;
  value?: string;
}) {
  const moved = useMoved(state);
  return (
    <li data-state={state}>
      <span>{name}</span>
      <b key={`${state} value`} data-moved={moved}>
        {value}
      </b>
      <i key={state} role="img" aria-label={stateName} data-moved={moved}>
        <State state={state} />
      </i>
    </li>
  );
}

function Checks({ update }: { update: IUpdate }) {
  const words = useUpdateWords(update);
  const { download, signature, contents, isPaused } = checksOf(update.data);
  const downloaded: Partial<Record<ICheckState, string>> = {
    now: isPaused ? words.paused : words.soFar,
    done: words.size,
    bad: isPaused ? words.paused : words.state.bad,
  };
  const signed: Partial<Record<ICheckState, string>> = {
    done: 'OneKey',
    bad: words.unknown,
  };
  const checked: Partial<Record<ICheckState, string>> = {
    done: words.verified,
    bad: words.changed,
  };
  return (
    <ul className="ws-up-checks">
      <Check
        name={words.download}
        state={download}
        stateName={words.state[download]}
        value={downloaded[download]}
      />
      <Check
        name={words.signedBy}
        state={signature}
        stateName={words.state[signature]}
        value={signed[signature]}
      />
      <Check
        name={words.contents}
        state={contents}
        stateName={words.state[contents]}
        value={checked[contents]}
      />
    </ul>
  );
}

function Note({ note }: { note?: string }) {
  const moved = useMoved(note);
  return note ? (
    <p key={note} className="ws-up-note" data-moved={moved}>
      {note}
    </p>
  ) : null;
}

function Next({ update, capsule }: { update: IUpdate; capsule: ICapsule }) {
  const words = useUpdateWords(update);
  const { data, phase } = update;
  const { isRetrying, starting, moving } = capsule;
  const next = (() => {
    if (phase === 'unsafe') {
      return {
        id: 'header-update-github',
        label: words.github,
        act: () => openUrlExternal(GITHUB_RELEASES),
      };
    }
    if (phase === 'failed' && reasonOf(data) === 'location') {
      return {
        id: 'header-update-move-to-applications',
        label: words.move,
        act: () => void capsule.moveToApplications(),
        isBusy: moving,
      };
    }
    if (phase === 'failed' || isRetrying) {
      return {
        id: 'header-update-retry',
        label: words.retry,
        act: () => void capsule.startDownload(),
        isBusy: starting,
      };
    }
    return undefined;
  })();
  const moved = useMoved(next?.label);
  if (!next) return null;
  return (
    <Button
      size="sm"
      // What goes on by itself can be hurried, but nothing is wrong.
      variant={isRetrying ? 'outline' : 'default'}
      className="ws-up-act"
      data-testid={next.id}
      data-moved={moved}
      disabled={next.isBusy}
      focusableWhenDisabled
      onClick={next.act}
    >
      {next.label}
    </Button>
  );
}

export function UpdateDetails({
  update,
  capsule,
}: {
  update: IUpdate;
  capsule: ICapsule;
}) {
  const words = useUpdateWords(update);
  return (
    <>
      <div className="ws-up-head">
        <PopoverTitle>{words.app}</PopoverTitle>
        <Button
          size="xs"
          variant="ghost"
          data-testid="header-update-whats-new"
          onClick={capsule.closeAndShowWhatsNew}
        >
          {words.news}
        </Button>
      </div>
      <Checks update={update} />
      <Note note={words.note} />
      <Next update={update} capsule={capsule} />
    </>
  );
}

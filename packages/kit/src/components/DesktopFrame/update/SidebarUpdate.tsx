// The app's update as one card at the foot of the sidebar: the card is the button, and its words are the state. What more
// there is to know opens beside it. Everything it does is the app's own updater (UpdateCapsule.desktop's useUpdateCapsule);
// here is only what it looks like and what a press on it means.
import { Fragment, useEffect, useRef, useState } from 'react';

import { Glyph } from '@onekeyhq/components/src/desktop/Glyph';
import { Tip } from '@onekeyhq/components/src/desktop/tip';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@onekeyhq/components/src/desktop/ui/popover';
import { useSettingsPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms/settings';
import { EAppUpdateStatus } from '@onekeyhq/shared/src/appUpdate';

import backgroundApiProxy from '../../../background/instance/backgroundApiProxy';
import { useAppUpdateInfo } from '../../AppUpdate';
import { useUpdateCapsule } from '../../TabPageHeader/components/UpdateCapsule.desktop';
import { useFrame } from '../frame';

import { UpdateDetails } from './UpdateDetails';
import { UpdateMark } from './UpdateMark';
import { isTold, kindOf, phaseOf } from './updateState';
import { useBefore } from './useBefore';
import { useMoved } from './useMoved';
import { useStay } from './useStay';
import { useUpdateWords } from './useUpdateWords';

import type { IPhase } from './updateState';
import type { IUpdate } from './useUpdateWords';

// From the card's end over the sidebar's edge, to 8 beside it. The ⋯ ends 2 before the card does.
const BESIDE = 18;
const MORE_INSET = 2;

const nothing = () => {};

function Card({
  update,
  acts,
  capsule,
  isLeaving,
}: {
  update: IUpdate;
  // What a press does by itself; where there is none, it opens the details.
  acts: Partial<Record<IPhase, () => void>>;
  capsule: ReturnType<typeof useUpdateCapsule>;
  isLeaving: boolean;
}) {
  const { phase, data, progress } = update;
  const { anchorId, open, setOpen, busy, starting } = capsule;
  const rowRef = useRef<HTMLDivElement>(null);
  const { collapsed } = useFrame();
  const moved = useMoved(phase);
  const words = useUpdateWords(update);
  const act = acts[phase];
  const hasMore = phase === 'ready';
  const hasDetails = !act || hasMore;
  const isOpen = open && hasDetails;
  const isStarting = phase === 'available' && starting;
  const isBusy = phase === 'restarting' || isStarting;
  const actedBefore = useBefore(phase, Boolean(act));
  const refused = useStay(busy, rowRef);
  // It is about the press just made, so it goes as soon as the card is something else.
  const [refusedAt, setRefusedAt] = useState<IPhase>();
  if (refused && !refusedAt) setRefusedAt(phase);
  if (!refused && refusedAt) setRefusedAt(undefined);

  // They go with the sidebar they hang on, and with the update they are about.
  useEffect(() => {
    if (collapsed || !hasDetails) setOpen(false);
  }, [collapsed, hasDetails, setOpen]);

  const lineId = `${anchorId}-line`;
  const moreId = `${anchorId}-more`;
  const testIDs: Partial<Record<IPhase, string>> = {
    available: 'header-update-button',
    ready: 'header-update-restart',
    restarting: 'header-update-restart',
    updated: 'header-update-completed',
  };
  return (
    <div
      ref={rowRef}
      className="ws-up-row"
      data-leaving={isLeaving ? '' : undefined}
    >
      <Popover
        open={isOpen}
        onOpenChange={setOpen}
        triggerId={hasMore ? moreId : lineId}
      >
        {/* One and the same button all along, so the keyboard stays on it from one state to the next. */}
        <PopoverTrigger
          id={lineId}
          className="ws-row ws-up-line"
          data-testid={testIDs[phase] ?? 'header-update-details'}
          data-moved={moved}
          aria-haspopup={act ? undefined : 'dialog'}
          aria-expanded={act ? undefined : isOpen}
          aria-disabled={isBusy || undefined}
          onClick={(event) => {
            const before = actedBefore();
            // The second half of a double click.
            if (before) {
              event.preventBaseUIHandler();
              return;
            }
            if (!act) return;
            event.preventBaseUIHandler();
            // It was going for the details, not for a restart.
            if (before === false) setOpen(false);
            else if (!isBusy) act();
          }}
        >
          <Fragment key={phase}>
            <span className="ws-ico">
              <UpdateMark
                phase={phase}
                percent={progress.percent}
                isStore={phase === 'available' && Boolean(data.storeUrl)}
                isStarting={isStarting}
              />
            </span>
            <span className="ws-up-words">{words.label}</span>
            {words.aside ? (
              <span className="ws-up-aside">{words.aside}</span>
            ) : null}
          </Fragment>
        </PopoverTrigger>
        {hasMore ? (
          <Tip label={words.details} side="top" disabled={isOpen}>
            <PopoverTrigger
              id={moreId}
              className="ws-up-more"
              data-testid="header-update-details"
              aria-label={words.details}
            >
              <Glyph name="more" />
            </PopoverTrigger>
          </Tip>
        ) : null}
        {/* It ends where the card does, from the card or from its ⋯. */}
        <PopoverContent
          side="right"
          align="end"
          sideOffset={hasMore ? BESIDE + MORE_INSET : BESIDE}
          alignOffset={({ anchor }) =>
            (anchor.height - (rowRef.current?.offsetHeight ?? 0)) / 2
          }
          className="ws-up-details"
          data-testid="update-details-content"
          data-placement="right"
        >
          <UpdateDetails update={update} capsule={capsule} />
        </PopoverContent>
      </Popover>
      <p
        className="ws-up-refused"
        data-on={
          refused === 'here' && refusedAt === phase && !isOpen ? '' : undefined
        }
        aria-hidden="true"
      >
        {words.finishFirst}
      </p>
    </div>
  );
}

// Heard once per state, not once per percent. Always there, or its first words would be missed.
function Heard({ update, isRefused }: { update: IUpdate; isRefused: boolean }) {
  const words = useUpdateWords(update);
  return isRefused ? words.finishFirst : words.label;
}

export function SidebarUpdate() {
  const placeRef = useRef<HTMLDivElement>(null);
  const [{ enableAutoDownloadAppUpdate }] = useSettingsPersistAtom();
  const { data, isNeedUpdate, onUpdateActionDirect, onViewReleaseInfo } =
    useAppUpdateInfo(true);
  const isShown =
    isNeedUpdate &&
    data.status !== EAppUpdateStatus.done &&
    isTold(data, enableAutoDownloadAppUpdate !== false);
  const capsule = useUpdateCapsule({
    data,
    showUpdate: isShown,
    onWhatsNew: onViewReleaseInfo,
  });
  const { visibleCompleted, completedVersion, restarting, showBusy } = capsule;
  const isJustUpdated = Boolean(completedVersion && visibleCompleted);
  const stay = useStay(isJustUpdated, placeRef, true);

  const phase = ((): IPhase | undefined => {
    if (isJustUpdated || (stay && !isShown)) return 'updated';
    if (!isShown) return undefined;
    return restarting ? 'restarting' : phaseOf(data, capsule.mode);
  })();

  const isPackage = kindOf(data) === 'package';
  const restartHot = async () => {
    if (await backgroundApiProxy.serviceAppUpdate.canRestartForUpdate()) {
      onUpdateActionDirect();
    } else {
      showBusy();
    }
  };
  const acts: Partial<Record<IPhase, () => void>> = {
    ...(isPackage
      ? {
          available: () => void capsule.startDownload(),
          ready: () => void capsule.restart(),
        }
      : {
          available: onUpdateActionDirect,
          download: onUpdateActionDirect,
          verify: onUpdateActionDirect,
          failed: onUpdateActionDirect,
          ready: () => void restartHot(),
        }),
    restarting: nothing,
    updated: capsule.showCompletedWhatsNew,
  };
  const update = phase
    ? {
        data,
        phase,
        progress: capsule.progress,
        updatedTo: completedVersion,
      }
    : undefined;

  return (
    <div id={capsule.anchorId} ref={placeRef} className="ws-update">
      <span className="ws-up-heard" role="status">
        {update ? <Heard update={update} isRefused={capsule.busy} /> : null}
      </span>
      {update ? (
        <Card
          update={update}
          acts={acts}
          capsule={capsule}
          isLeaving={stay === 'leaving' && !isJustUpdated}
        />
      ) : null}
    </div>
  );
}

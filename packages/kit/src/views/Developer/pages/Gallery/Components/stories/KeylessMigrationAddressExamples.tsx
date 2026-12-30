import { useEffect, useState } from 'react';

import { Dialog } from '@onekeyhq/components';
import { AddressCreateProgressDialog } from '@onekeyhq/kit/src/views/KeylessMigration/components/AddressCreateProgressDialog';
import { AddressSetupFooter } from '@onekeyhq/kit/src/views/KeylessMigration/components/KeylessMigrationAddressSetupContent';

import { ToggleRow } from './KeylessMigrationGalleryLayout';

const ALL_MISSING = { source: 4, target: 3 };
const INITIAL = {
  ...ALL_MISSING,
  source: 0,
  attempted: false,
  checking: false,
};

function ExampleProgress({
  source,
  target,
  onUpdate,
}: {
  source: number;
  target: number;
  onUpdate: (source: number, target: number) => void;
}) {
  const total = source + target;
  const [current, setCurrent] = useState(0);
  const [start, setStart] = useState(0);
  const [cancelled, setCancelled] = useState(false);
  const done = current === total;
  useEffect(() => {
    if (cancelled || done) return;
    const timer = setInterval(() => {
      setCurrent((n) => Math.min(total, n + 1));
    }, 750);
    return () => clearInterval(timer);
  }, [cancelled, done, total]);

  useEffect(() => {
    if (done || cancelled) {
      // The source wallet is processed first, just like the batch in the app.
      onUpdate(
        Math.max(0, source - current),
        Math.min(target, total - current),
      );
    }
  }, [cancelled, current, done, onUpdate, source, target, total]);

  const progressPhase = done ? 'done' : 'running';
  return (
    <AddressCreateProgressDialog
      state={{
        phase: cancelled ? 'cancelled' : progressPhase,
        current: current - start,
        total: total - start,
        createdCount: current - start,
        failedCount: cancelled ? total - current : 0,
        errorMessages: [],
      }}
      onCancelFlow={() => setCancelled(true)}
      onRetryFlow={() => {
        setStart(current);
        setCancelled(false);
      }}
    />
  );
}

export function useAddressExamples(
  onNext: () => void,
  sourceCount: number,
  networkCount: number,
) {
  const [example, setExample] = useState(INITIAL);
  const { attempted, checking } = example;
  const missingPerSource = Math.min(2, networkCount);
  const source = Math.min(example.source, sourceCount * missingPerSource);
  const target = Math.min(example.target, networkCount);
  const remaining = source + target;
  const allReady = !checking && !remaining;
  const [open, setOpen] = useState(false);
  const create = () => {
    if (open || checking || !remaining) return;
    setOpen(true);
    Dialog.show({
      showExitButton: false,
      dismissOnOverlayPress: false,
      onClose: () => setOpen(false),
      renderContent: (
        <ExampleProgress
          source={source}
          target={target}
          onUpdate={(from, to) => {
            setExample({
              source: from,
              target: to,
              checking: false,
              attempted: true,
            });
            setOpen(false);
          }}
        />
      ),
    });
  };

  const controls = (
    <>
      <ToggleRow
        label="Checking"
        value={checking}
        onChange={(value) => setExample({ ...example, checking: value })}
      />
      <ToggleRow
        label="All Ready"
        value={allReady}
        onChange={(value) =>
          setExample(value ? { ...INITIAL, target: 0 } : INITIAL)
        }
      />
      <ToggleRow
        label="From Missing"
        value={!!source}
        onChange={(value) =>
          setExample({
            ...INITIAL,
            target,
            source: value ? ALL_MISSING.source : 0,
          })
        }
      />
      <ToggleRow
        label="To Missing"
        value={!!target}
        onChange={(value) =>
          setExample({
            ...INITIAL,
            source,
            target: value ? ALL_MISSING.target : 0,
          })
        }
      />
    </>
  );
  const footer = (
    <AddressSetupFooter
      embedded
      attempted={attempted}
      disabled={checking || open}
      missingSource={source}
      missingTarget={target}
      onCreate={create}
      onNext={onNext}
    />
  );
  return {
    checking,
    allReady,
    missingPerSource,
    source,
    target,
    controls,
    footer,
    showAll: () => setExample({ ...INITIAL, ...ALL_MISSING }),
  };
}

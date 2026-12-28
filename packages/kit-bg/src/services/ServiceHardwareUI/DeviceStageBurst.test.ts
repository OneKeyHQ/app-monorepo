import { EDeviceType, HardwareErrorCode } from '@onekeyfe/hd-shared';
import { HardwareErrorCode as ThirdPartyHwErrorCode } from '@onekeyfe/hwk-adapter-core';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import {
  EThirdPartyDevicePermissionDeniedReason,
  ThirdPartyDevicePermissionDenied,
} from '@onekeyhq/shared/src/errors/errors/thirdPartyHardwareErrors';
import { ECustomOneKeyHardwareError } from '@onekeyhq/shared/src/errors/types/errorTypes';
import { convertDeviceError } from '@onekeyhq/shared/src/errors/utils/deviceErrorUtils';
import errorToastUtils from '@onekeyhq/shared/src/errors/utils/errorToastUtils';
import { toPlainErrorObject } from '@onekeyhq/shared/src/errors/utils/errorUtils';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import {
  deviceStageOutcomeKey,
  setDeviceStageBurstActive,
} from '@onekeyhq/shared/src/hardware/deviceStageOwnership';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  EFirmwareUpdateTipMessages,
  EHardwareVendor,
  EOneKeyDeviceMode,
} from '@onekeyhq/shared/types/device';

import {
  EHardwareUiStateAction,
  EThirdPartyHardwareUiAction,
  deviceStageAtom,
  firmwareUpdateWorkflowRunningAtom,
} from '../../states/jotai/atoms';

import {
  DeviceStageBurstScope,
  createLatestStateFeed,
  pickDeviceColor,
  pickDeviceType,
  pickErrorMessage,
  pickIdentityText,
  pickQrScoped,
  resolveDeviceNotFoundLanding,
} from './DeviceStageBurst';

import type {
  IDeviceStageState,
  IHardwareUiPayload,
  IThirdPartyHardwareUiState,
} from '../../states/jotai/atoms';

jest.mock('../../states/jotai/atoms', () => {
  // Real enum objects: the burst scope builds its action-to-step maps at
  // module scope, so stubbed members would collapse every key into a
  // single "undefined".
  const {
    EHardwareUiStateAction: HardwareUiStateAction,
    EThirdPartyHardwareUiAction: ThirdPartyHardwareUiAction,
  } = jest.requireActual('../../states/jotai/atoms');
  return {
    EHardwareUiStateAction: HardwareUiStateAction,
    EThirdPartyHardwareUiAction: ThirdPartyHardwareUiAction,
    deviceStageAtom: {
      get: jest.fn(),
      set: jest.fn(),
    },
    firmwareUpdateWorkflowRunningAtom: {
      get: jest.fn(),
    },
  };
});

jest.mock('@onekeyhq/shared/src/hardware/deviceStageOwnership', () => {
  const actual: typeof import('@onekeyhq/shared/src/hardware/deviceStageOwnership') =
    jest.requireActual('@onekeyhq/shared/src/hardware/deviceStageOwnership');

  return {
    ...actual,
    setDeviceStageBurstActive: jest.fn(),
  };
});

describe('pickDeviceType', () => {
  it('keeps the device it already identified when an event does not know', () => {
    // SDK progress ticks carry no device and arrive stamped `unknown`;
    // taking that at face value dropped the replica mid-flow.
    expect(pickDeviceType(EDeviceType.Unknown, EDeviceType.Pro)).toBe(
      EDeviceType.Pro,
    );
  });

  it('learns the device the first time anything names it', () => {
    expect(pickDeviceType(EDeviceType.Pro, undefined)).toBe(EDeviceType.Pro);
  });

  it('lets a real model replace another', () => {
    expect(pickDeviceType(EDeviceType.Pro2, EDeviceType.Pro)).toBe(
      EDeviceType.Pro2,
    );
  });

  it('stays unknown while nothing has ever named the device', () => {
    expect(pickDeviceType(EDeviceType.Unknown, undefined)).toBe(
      EDeviceType.Unknown,
    );
  });
});

describe('pickDeviceColor', () => {
  it('takes a named finish', () => {
    expect(
      pickDeviceColor(
        { connectId: 'NEXT', deviceColor: 'Silver' },
        { connectId: 'PREV', deviceColor: 'Orange' },
      ),
    ).toBe('Silver');
  });

  it('keeps the finish while the news is about the same device', () => {
    expect(
      pickDeviceColor(
        { connectId: 'SAME' },
        { connectId: 'SAME', deviceColor: 'Orange' },
      ),
    ).toBe('Orange');
    expect(
      pickDeviceColor({}, { connectId: 'SAME', deviceColor: 'Orange' }),
    ).toBe('Orange');
  });

  it('does not lend a finish to another device', () => {
    expect(
      pickDeviceColor(
        { connectId: 'NEXT' },
        { connectId: 'PREV', deviceColor: 'Orange' },
      ),
    ).toBeUndefined();
  });
});

describe('pickIdentityText', () => {
  // The repro this rule exists for: the SDK's call-end close arrives with
  // connectId '', which won a `??` and erased the device the stage had
  // named — so the burst reached its end with nothing to probe, and an
  // unplugged device landed as a generic failure, not a disconnect.
  it('keeps the named device when a close event carries no name', () => {
    expect(pickIdentityText('', 'PRB09B0058A')).toBe('PRB09B0058A');
  });

  it('keeps what it knows when an event says nothing at all', () => {
    expect(pickIdentityText(undefined, 'PRB09B0058A')).toBe('PRB09B0058A');
  });

  it('learns the device the first time anything names it', () => {
    expect(pickIdentityText('PRB09B0058A', undefined)).toBe('PRB09B0058A');
  });

  it('lets one real name replace another', () => {
    expect(pickIdentityText('NEO-035F', 'PRB09B0058A')).toBe('NEO-035F');
  });

  it('stays unknown while nothing has ever named it', () => {
    expect(pickIdentityText('', undefined)).toBeUndefined();
    expect(pickIdentityText(undefined, undefined)).toBeUndefined();
  });
});

describe('pickQrScoped', () => {
  const ur = { type: 'onekey-app-call-device' } as NonNullable<
    IDeviceStageState['qrValueUr']
  >;
  const newerUr = { type: 'eth-sign-request' } as NonNullable<
    IDeviceStageState['qrValueUr']
  >;

  it('carries the code across the crossing to the camera and back', () => {
    // The way back from scanQr re-presents the same code — dropping it at
    // the crossing would land the person on an empty white card.
    expect(pickQrScoped('scanQr', undefined, ur)).toBe(ur);
    expect(pickQrScoped('showQr', undefined, ur)).toBe(ur);
  });

  it('lets an explicit hand-over replace what the step showed', () => {
    expect(pickQrScoped('showQr', newerUr, ur)).toBe(newerUr);
  });

  it('drops the code the moment the stage leaves the pair', () => {
    // No other step may re-present a stale request code — and no stale
    // session tag may authorize a submit (the same rule carries both).
    expect(pickQrScoped('processing', undefined, ur)).toBeUndefined();
    expect(pickQrScoped('error', undefined, ur)).toBeUndefined();
    expect(pickQrScoped('off', undefined, ur)).toBeUndefined();
    expect(pickQrScoped('processing', undefined, 7)).toBeUndefined();
  });

  it('carries the session tag by the same rule', () => {
    expect(pickQrScoped('scanQr', undefined, 7)).toBe(7);
    expect(pickQrScoped('showQr', 8, 7)).toBe(8);
  });

  it('never invents one outside the pair, explicit or not', () => {
    expect(pickQrScoped('connecting', ur, undefined)).toBeUndefined();
  });
});

describe('resolveDeviceNotFoundLanding', () => {
  it('lands the Device-not-connected card when the burst never heard from the device', () => {
    // A call initiated with no device present fails the SDK's initial
    // search — nothing has spoken, so this is mapping-A's deviceNotFound.
    expect(
      resolveDeviceNotFoundLanding({
        wasVendorBurst: false,
        sawDeviceEventThisBurst: false,
      }),
    ).toBe('deviceNotFound');
  });

  it('keeps the disconnect notice for a device the burst has heard from', () => {
    // A later call in the same burst re-searches an unplugged device and
    // throws the very same 105 — that is a mid-burst unplug, and the
    // agreed split keeps it on the disconnect notice.
    expect(
      resolveDeviceNotFoundLanding({
        wasVendorBurst: false,
        sawDeviceEventThisBurst: true,
      }),
    ).toBe('disconnected');
  });

  it('never lands the outcome card on a vendor burst', () => {
    // The vendor track's deviceNotFound is the adapter's live retry ask,
    // not an ending — a 105 there keeps today's error path either way.
    expect(
      resolveDeviceNotFoundLanding({
        wasVendorBurst: true,
        sawDeviceEventThisBurst: false,
      }),
    ).toBe('disconnected');
    expect(
      resolveDeviceNotFoundLanding({
        wasVendorBurst: true,
        sawDeviceEventThisBurst: true,
      }),
    ).toBe('disconnected');
  });
});

describe('pickErrorMessage', () => {
  it('carries the words the error already localized', () => {
    // OK-59934: the hardware error layer resolves a class's translation
    // key into `.message`, and the stage suppresses the toast that used
    // to speak it — so the card has to.
    expect(
      pickErrorMessage({
        message:
          'Passphrase does not match the current wallet, please try again',
      }),
    ).toBe('Passphrase does not match the current wallet, please try again');
  });

  it('carries a raw SDK line too, rather than saying nothing', () => {
    expect(
      pickErrorMessage({ message: 'Protocol V2 USB read failed: transferIn' }),
    ).toBe('Protocol V2 USB read failed: transferIn');
  });

  it('declines what it cannot speak', () => {
    expect(pickErrorMessage(undefined)).toBeUndefined();
    expect(pickErrorMessage({})).toBeUndefined();
    expect(pickErrorMessage({ message: '   ' })).toBeUndefined();
    expect(pickErrorMessage({ message: 500 })).toBeUndefined();
    expect(pickErrorMessage('a bare string, not an error')).toBeUndefined();
  });
});

/** The scope's own beats, mirrored here: the deferred opening `connecting`
 * and the grace window a follow-up burst may cancel. */
const OPENING_BEAT_DEFER_MS = 120;
const OFF_GRACE_MS = 600;

const CONNECT_ID = 'PRB09B0058A';

type IStageWrite =
  | IDeviceStageState
  | ((prev: IDeviceStageState | undefined) => IDeviceStageState);

const stageAtom = deviceStageAtom as unknown as {
  get: jest.Mock<Promise<IDeviceStageState | undefined>, []>;
  set: jest.Mock<Promise<void>, [IStageWrite]>;
};
const firmwareWorkflowAtom = firmwareUpdateWorkflowRunningAtom as unknown as {
  get: jest.Mock<Promise<boolean>, []>;
};
const burstActiveFlag = jest.mocked(setDeviceStageBurstActive);

describe('DeviceStageBurstScope', () => {
  // The atom stands in for the real cross-runtime one: a single value the
  // scope reads back between beats, updater form included.
  let stage: IDeviceStageState | undefined;

  beforeEach(() => {
    jest.clearAllMocks();
    jest
      .spyOn(errorToastUtils, 'showToastOfError')
      .mockImplementation(() => undefined);
    jest.useFakeTimers();
    stage = undefined;
    stageAtom.get.mockImplementation(async () => stage);
    stageAtom.set.mockImplementation(async (next) => {
      stage = typeof next === 'function' ? next(stage) : next;
    });
    firmwareWorkflowAtom.get.mockResolvedValue(false);
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  /** Lets the deferred opening beat paint, so the stage is visibly on. */
  const paintOpeningBeat = () =>
    jest.advanceTimersByTimeAsync(OPENING_BEAT_DEFER_MS);

  /** Lets the scheduled exit run out. */
  const letTheExitRun = () => jest.advanceTimersByTimeAsync(OFF_GRACE_MS);

  it('rolls back a failed join so the explicit holder can close its stage', async () => {
    const scope = new DeviceStageBurstScope();
    const token = await scope.beginExplicit({ connectId: CONNECT_ID });
    await paintOpeningBeat();
    const error = new OneKeyLocalError('Stage broadcast failed');
    stageAtom.set.mockRejectedValueOnce(error);

    await expect(scope.begin({ connectId: CONNECT_ID })).rejects.toBe(error);
    expect(burstActiveFlag).toHaveBeenLastCalledWith(true);
    await scope.endExplicit({ token });
    await letTheExitRun();
    expect(stage?.step).toBe('off');
    expect(burstActiveFlag).toHaveBeenLastCalledWith(false);
  });

  it('releases a failed initial open and allows the next operation to close', async () => {
    const scope = new DeviceStageBurstScope();
    const error = new OneKeyLocalError('Stage read failed');
    stageAtom.get.mockRejectedValueOnce(error);

    await expect(scope.begin({ connectId: CONNECT_ID })).rejects.toBe(error);
    expect(burstActiveFlag).toHaveBeenLastCalledWith(false);
    await scope.begin({ connectId: CONNECT_ID });
    await paintOpeningBeat();
    expect(stage?.step).toBe('connecting');
    await scope.end();
    await letTheExitRun();
    expect(stage?.step).toBe('off');
  });

  it('lands an explicit success and releases its hold atomically', async () => {
    const scope = new DeviceStageBurstScope();
    const token = await scope.beginExplicit({ connectId: CONNECT_ID });
    await paintOpeningBeat();

    await scope.endExplicit({
      token,
      doneI18n: { key: ETranslations.global_done },
    });

    expect(stage).toMatchObject({
      step: 'done',
      doneI18n: { key: ETranslations.global_done },
    });
    await jest.advanceTimersByTimeAsync(1599);
    expect(stage?.step).toBe('done');
    await jest.advanceTimersByTimeAsync(1);
    expect(stage?.step).toBe('off');
  });

  it('does not land success after the person dismisses its explicit hold', async () => {
    const scope = new DeviceStageBurstScope();
    const token = await scope.beginExplicit({ connectId: CONNECT_ID });
    await paintOpeningBeat();

    await scope.userClose();
    await scope.endExplicit({
      token,
      doneI18n: { key: ETranslations.global_done },
    });

    expect(stage?.step).toBe('off');
  });

  it('names the burst a live hold stands in, and none for a stale or unopened one', async () => {
    const scope = new DeviceStageBurstScope();
    const token = await scope.beginExplicit({ connectId: CONNECT_ID });
    await paintOpeningBeat();
    expect(scope.getExplicitBurstId(token)).toBe(stage?.burstId);

    await scope.endExplicit({ token });
    expect(scope.getExplicitBurstId(token)).toBeUndefined();

    // Minted while the firmware workflow silences the stage: no stage
    // opened for it, so no exit is this hold's.
    firmwareWorkflowAtom.get.mockResolvedValue(true);
    const silenced = await scope.beginExplicit({ connectId: CONNECT_ID });
    expect(scope.getExplicitBurstId(silenced)).toBeUndefined();
  });

  it('replaces a previous success as soon as a new explicit burst begins', async () => {
    const scope = new DeviceStageBurstScope();
    const firstToken = await scope.beginExplicit({ connectId: CONNECT_ID });
    await paintOpeningBeat();
    await scope.endExplicit({
      token: firstToken,
      doneI18n: { key: ETranslations.global_done },
    });
    expect(stage?.step).toBe('done');

    const nextToken = await scope.beginExplicit({ connectId: CONNECT_ID });
    expect(stage?.step).toBe('connecting');

    await scope.endExplicit({ token: nextToken });
  });

  it('does not release a new burst when a dismissed join later fails', async () => {
    const scope = new DeviceStageBurstScope();
    await scope.begin({ connectId: CONNECT_ID });
    await paintOpeningBeat();
    let rejectWrite: ((error: Error) => void) | undefined;
    stageAtom.set.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          rejectWrite = reject;
        }),
    );
    const error = new OneKeyLocalError('Late stage broadcast failed');
    const joining = scope
      .begin({ connectId: CONNECT_ID })
      .catch((caught: unknown) => caught);
    await jest.advanceTimersByTimeAsync(0);
    expect(rejectWrite).toBeDefined();
    await scope.userClose();
    await scope.begin({ connectId: 'NEW_DEVICE' });
    await paintOpeningBeat();
    rejectWrite?.(error);
    await expect(joining).resolves.toBe(error);

    expect(burstActiveFlag).toHaveBeenLastCalledWith(true);
    await scope.end();
    await letTheExitRun();
    expect(stage?.step).toBe('off');
    expect(burstActiveFlag).toHaveBeenLastCalledWith(false);
  });

  it('leaves the next burst alone if an earlier end resumes after dismissal', async () => {
    const scope = new DeviceStageBurstScope();
    let wasDismissed!: () => boolean;
    await scope.begin({ connectId: CONNECT_ID }, (check) => {
      wasDismissed = check;
    });
    await paintOpeningBeat();

    let finishGateRead!: (running: boolean) => void;
    jest.spyOn(firmwareUpdateWorkflowRunningAtom, 'get').mockReturnValueOnce(
      new Promise<boolean>((resolve) => {
        finishGateRead = resolve;
      }),
    );
    const oldEnd = scope.end({}, wasDismissed);
    await scope.userClose();
    let wasNextDismissed!: () => boolean;
    await scope.begin({ connectId: 'NEXT_DEVICE' }, (check) => {
      wasNextDismissed = check;
    });
    await paintOpeningBeat();

    finishGateRead(false);
    await oldEnd;
    await letTheExitRun();
    expect(wasDismissed()).toBe(true);
    expect(wasNextDismissed()).toBe(false);
    expect(stage).toMatchObject({
      step: 'connecting',
      connectId: 'NEXT_DEVICE',
    });

    await scope.end();
    await letTheExitRun();
    expect(stage?.step).toBe('off');
  });

  it.each([false, true])(
    'closes skipped verification immediately without ending an outer flow (%s)',
    async (hasOuterFlow) => {
      const scope = new DeviceStageBurstScope();
      const token = hasOuterFlow
        ? await scope.beginExplicit({ connectId: CONNECT_ID })
        : undefined;
      await scope.begin({ connectId: CONNECT_ID });
      await scope.noteStep('authFailure', {
        authFailureReason: 'unknown',
      });

      await scope.noteAuthNarrativeResolved();
      expect(stage?.step).toBe('off');
      expect(stage?.authFailureReason).toBeUndefined();
      expect(burstActiveFlag).toHaveBeenLastCalledWith(true);
      await scope.end();

      if (token !== undefined) {
        expect(burstActiveFlag).toHaveBeenLastCalledWith(true);
        await scope.noteStep('confirm', { connectId: CONNECT_ID });
        expect(stage?.step).toBe('confirm');
        await scope.endExplicit({ token });
      }
      expect(burstActiveFlag).toHaveBeenLastCalledWith(false);
      await letTheExitRun();
      expect(stage?.step).toBe('off');
    },
  );

  it('does not close a newer ask when resolving an old verification failure', async () => {
    const scope = new DeviceStageBurstScope();
    await scope.begin({ connectId: CONNECT_ID });
    await scope.noteStep('authFailure', { authFailureReason: 'unknown' });
    await scope.noteStep('pinOnApp', { connectId: CONNECT_ID });

    await scope.noteAuthNarrativeResolved();
    expect(stage?.step).toBe('pinOnApp');
  });

  it('does not dismiss a newer failure while an earlier resolution is reading', async () => {
    const scope = new DeviceStageBurstScope();
    await scope.begin({ connectId: CONNECT_ID });
    await scope.noteStep('authFailure', { authFailureReason: 'unknown' });
    let releaseRead: (() => void) | undefined;
    stageAtom.get.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          releaseRead = () => resolve(stage);
        }),
    );
    const resolving = scope.noteAuthNarrativeResolved();
    await jest.advanceTimersByTimeAsync(0);
    expect(releaseRead).toBeDefined();
    await scope.noteStep('authFailure', {
      authFailureReason: 'unofficialDevice',
    });
    releaseRead?.();
    await resolving;
    expect(stage?.step).toBe('authFailure');
    expect(stage?.authFailureReason).toBe('unofficialDevice');
  });

  it('releases the burst even when the firmware workflow silences the stage mid-flight', async () => {
    // startUpdateWorkflow raises the flag and only THEN waits for the
    // hardware work in flight to drain, so this wrapper's end() runs
    // silenced. Its bookkeeping still has to happen: a gated end that
    // kept the layer left every later burst unable to reach its own exit.
    const scope = new DeviceStageBurstScope();
    await scope.begin({ connectId: CONNECT_ID });
    await paintOpeningBeat();
    expect(stage?.step).toBe('connecting');

    firmwareWorkflowAtom.get.mockResolvedValue(true);
    await scope.end();
    expect(burstActiveFlag).toHaveBeenLastCalledWith(false);
    // Silenced, the exit still lands: the update page owns the screen and
    // the capsule must not stand over it behind its touch wall.
    expect(stage?.step).toBe('off');

    // The update page cleared the flag in its own finally; the next burst
    // must behave like any other.
    firmwareWorkflowAtom.get.mockResolvedValue(false);
    await scope.begin({ connectId: CONNECT_ID });
    await paintOpeningBeat();
    await scope.end();
    await letTheExitRun();
    expect(stage?.step).toBe('off');
  });

  it('opens the burst when a hold minted while silenced is presented again', async () => {
    // Onboarding holds across the firmware page: the token minted while
    // the workflow silenced the stage held nothing, and presenting it
    // again after the update used to only merge identity — the resumed
    // flow ran without its stage.
    firmwareWorkflowAtom.get.mockResolvedValue(true);
    const scope = new DeviceStageBurstScope();
    const token = await scope.beginExplicit({ connectId: CONNECT_ID });
    await paintOpeningBeat();
    expect(stage).toBeUndefined();

    firmwareWorkflowAtom.get.mockResolvedValue(false);
    await expect(
      scope.beginExplicit({ connectId: CONNECT_ID, reuseToken: token }),
    ).resolves.toBe(token);
    await paintOpeningBeat();
    expect(stage?.step).toBe('connecting');

    // Presented once more, the open hold only refreshes identity.
    await scope.beginExplicit({ connectId: CONNECT_ID, reuseToken: token });
    await scope.endExplicit({ token });
    await letTheExitRun();
    expect(stage?.step).toBe('off');
  });

  it('takes down a checking beat no burst ever claimed, and nothing else', async () => {
    // A connect painted its checking beat, then handed off to the
    // bootloader dialog: no burst began, so no end() would ever land the
    // exit and the stage stood over the dialog until its close grant armed.
    const scope = new DeviceStageBurstScope();
    await scope.noteStep('connecting', { connectId: CONNECT_ID });
    expect(stage?.step).toBe('connecting');
    await scope.dismissUnowned();
    expect(stage?.step).toBe('off');

    // A stage a burst owns is left to that burst's own end.
    await scope.begin({ connectId: CONNECT_ID });
    await paintOpeningBeat();
    await scope.dismissUnowned();
    expect(stage?.step).toBe('connecting');
    await scope.end();
    await letTheExitRun();

    // An outcome owns its own exit, burst or not.
    await scope.noteStep('error', { connectId: CONNECT_ID });
    await scope.dismissUnowned();
    expect(stage?.step).toBe('error');
  });

  it('does not open when the firmware workflow takes the stage while begin is reading', async () => {
    // begin() passed the gate, then parked on its atom read; the workflow
    // raised the guard and silenced the stage meanwhile. The silence found
    // no pendingOpen yet, so the opening timer used to paint connecting
    // over the update page — and the caller was told the burst opened.
    const scope = new DeviceStageBurstScope();
    let releaseRead: (() => void) | undefined;
    stageAtom.get.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          releaseRead = () => resolve(stage);
        }),
    );
    const opening = scope.begin({ connectId: CONNECT_ID });
    await jest.advanceTimersByTimeAsync(0);
    expect(releaseRead).toBeDefined();

    firmwareWorkflowAtom.get.mockResolvedValue(true);
    await scope.silence();

    releaseRead?.();
    await expect(opening).resolves.toBe(false);
    await paintOpeningBeat();
    expect(stage).toBeUndefined();
    expect(burstActiveFlag).toHaveBeenLastCalledWith(false);

    // The rolled-back claim leaves nothing behind: the next burst after
    // the update page behaves like any other.
    firmwareWorkflowAtom.get.mockResolvedValue(false);
    await expect(scope.begin({ connectId: CONNECT_ID })).resolves.toBe(true);
    await paintOpeningBeat();
    expect(stage?.step).toBe('connecting');
    await scope.end();
    await letTheExitRun();
    expect(stage?.step).toBe('off');
  });

  it('answers whether the stage is behind the caller', async () => {
    // The air-gap flow paints its beats past the gate and must decide on this
    // answer, not on a gate read taken before begin(): the flag can flip in
    // between, and a QR card with no burst behind it has no exit.
    const scope = new DeviceStageBurstScope();
    await expect(scope.begin({ connectId: CONNECT_ID })).resolves.toBe(true);
    // A nested join answers the same way.
    await expect(scope.begin({ connectId: CONNECT_ID })).resolves.toBe(true);

    firmwareWorkflowAtom.get.mockResolvedValue(true);
    await expect(scope.begin({ connectId: CONNECT_ID })).resolves.toBe(false);
  });

  it('writes nothing to the stage while the firmware workflow owns the screen', async () => {
    firmwareWorkflowAtom.get.mockResolvedValue(true);
    const scope = new DeviceStageBurstScope();

    await scope.begin({ connectId: CONNECT_ID });
    await paintOpeningBeat();
    await scope.end();
    await letTheExitRun();

    expect(stageAtom.set).not.toHaveBeenCalled();
    expect(stage).toBeUndefined();
  });

  it('plays the device’s own asks during the firmware workflow and leaves on their close (OK-62087)', async () => {
    firmwareWorkflowAtom.get.mockResolvedValue(true);
    const scope = new DeviceStageBurstScope();
    // Nothing holds a burst: the workflow's wrapper is refused, yet the
    // device's PIN ask lands, the answer holds as processing, and the
    // call's close takes the stage down again.
    await expect(scope.begin({ connectId: CONNECT_ID })).resolves.toBe(false);
    await scope.onHardwareUiEvent({
      action: EHardwareUiStateAction.REQUEST_PIN,
      connectId: CONNECT_ID,
    });
    expect(stage?.step).toBe('pinOnApp');
    await scope.noteInputSubmitted();
    expect(stage?.step).toBe('processing');
    await scope.onHardwareUiEvent({
      action: EHardwareUiStateAction.CLOSE_UI_WINDOW,
      connectId: CONNECT_ID,
    });
    await letTheExitRun();
    expect(stage?.step).toBe('off');
  });

  const passphraseAsk = (deviceType: EDeviceType) =>
    ({ deviceType, connectId: CONNECT_ID }) as IHardwareUiPayload;

  it.each(['V1', 'V2'] as const)(
    'refreshes the communication name from a live V2 event, protocol=%s',
    async (protocol) => {
      const scope = new DeviceStageBurstScope();
      await scope.begin({ connectId: CONNECT_ID, deviceName: 'Pro2 Old' });
      await paintOpeningBeat();

      await scope.onHardwareUiEvent({
        action: EHardwareUiStateAction.REQUEST_BUTTON,
        connectId: CONNECT_ID,
        payload: {
          rawPayload: {
            device: {
              features: { protocol, bleName: 'Pro2 New', label: 'New label' },
            },
          },
        } as IHardwareUiPayload,
      });

      expect(stage?.step).toBe('confirm');
      expect(stage?.deviceName).toBe(
        protocol === 'V2' ? 'Pro2 New' : 'Pro2 Old',
      );
    },
  );

  it('reads the finish off the live device when no record names it', async () => {
    // A first-time device has no database row to read a serial from: the
    // SDK event's own features are the only place its finish exists.
    const scope = new DeviceStageBurstScope();
    await scope.begin({ connectId: CONNECT_ID, deviceType: EDeviceType.Pro2 });
    await paintOpeningBeat();
    expect(stage?.deviceColor).toBeUndefined();

    await scope.onHardwareUiEvent({
      action: EHardwareUiStateAction.REQUEST_PIN,
      connectId: CONNECT_ID,
      payload: {
        rawPayload: {
          device: {
            features: { protocol: 'V2', onekey_serial_no: 'P20001B' },
          },
        },
      } as IHardwareUiPayload,
    });
    expect(stage?.step).toBe('pinOnApp');
    expect(stage?.deviceColor).toBe('Silver');

    // Sticky like the model: a later beat that names no finish keeps it.
    await scope.onHardwareUiEvent({
      action: EHardwareUiStateAction.REQUEST_BUTTON,
      connectId: CONNECT_ID,
    });
    expect(stage?.deviceColor).toBe('Silver');
  });

  it('opens in the finish a Bluetooth scan named and keeps it when features name none', async () => {
    const scope = new DeviceStageBurstScope();
    await scope.begin({
      connectId: CONNECT_ID,
      deviceType: EDeviceType.Pro2,
      deviceColor: 'Orange',
    });
    await paintOpeningBeat();
    expect(stage?.deviceColor).toBe('Orange');

    // A later beat for the same device that names no finish keeps it.
    await scope.noteStep('connecting', {
      connectId: CONNECT_ID,
      deviceType: EDeviceType.Pro2,
    });
    expect(stage?.deviceColor).toBe('Orange');

    // Features without a serial name no finish; the scan's stays.
    await scope.onHardwareUiEvent({
      action: EHardwareUiStateAction.REQUEST_PIN,
      connectId: CONNECT_ID,
      payload: {
        rawPayload: { device: { features: { protocol: 'V2' } } },
      } as IHardwareUiPayload,
    });
    expect(stage?.step).toBe('pinOnApp');
    expect(stage?.deviceColor).toBe('Orange');
  });

  it("drops the last device's finish when an identity refresh switches devices on stage", async () => {
    const scope = new DeviceStageBurstScope();
    await scope.begin({
      connectId: 'FIRST_DEVICE',
      deviceType: EDeviceType.Pro2,
      deviceColor: 'Orange',
    });
    await paintOpeningBeat();
    expect(stage?.deviceColor).toBe('Orange');

    // A refresh for the same device keeps its finish.
    await scope.mergeDeviceIdentity({
      connectId: 'FIRST_DEVICE',
      deviceName: 'Pro 2 A1B2',
    });
    expect(stage?.deviceColor).toBe('Orange');

    // The refresh lands before the second device's connecting step.
    await scope.mergeDeviceIdentity({
      connectId: 'SECOND_DEVICE',
      deviceType: EDeviceType.Pro2,
    });
    expect(stage?.connectId).toBe('SECOND_DEVICE');
    expect(stage?.deviceColor).toBeUndefined();

    await scope.noteStep('connecting', {
      connectId: 'SECOND_DEVICE',
      deviceType: EDeviceType.Pro2,
    });
    expect(stage?.deviceColor).toBeUndefined();
  });

  it("drops the last device's finish when an identity refresh switches devices before the opening paints", async () => {
    const scope = new DeviceStageBurstScope();
    await scope.begin({
      connectId: 'FIRST_DEVICE',
      deviceType: EDeviceType.Pro2,
      deviceColor: 'Orange',
    });
    await scope.mergeDeviceIdentity({ connectId: 'SECOND_DEVICE' });
    await paintOpeningBeat();

    expect(stage?.connectId).toBe('SECOND_DEVICE');
    expect(stage?.deviceColor).toBeUndefined();
  });

  it('does not lend a finish to the next device when its scan names none', async () => {
    const scope = new DeviceStageBurstScope();
    await scope.begin({
      connectId: CONNECT_ID,
      deviceType: EDeviceType.Pro2,
      deviceColor: 'Orange',
    });
    await paintOpeningBeat();
    await scope.end();
    await letTheExitRun();
    expect(stage?.step).toBe('off');

    // Checking beat outside any burst, as the legacy connect page sends it.
    await scope.noteStep('connecting', {
      connectId: 'OTHER_DEVICE',
      deviceType: EDeviceType.Pro2,
    });
    expect(stage?.connectId).toBe('OTHER_DEVICE');
    expect(stage?.deviceColor).toBeUndefined();
  });

  it('refreshes a V2 auth narrative name without dismissing an unanswered PIN', async () => {
    const scope = new DeviceStageBurstScope();
    await scope.begin({ connectId: CONNECT_ID, deviceName: 'Pro2 Old' });
    await paintOpeningBeat();
    await scope.noteStep('authFailure', { authFailureReason: 'unknown' });
    const payload = {
      rawPayload: {
        device: { features: { protocol: 'V2', bleName: 'Pro2 New' } },
      },
    } as IHardwareUiPayload;

    await scope.onHardwareUiEvent({
      action: EHardwareUiStateAction.REQUEST_BUTTON,
      connectId: CONNECT_ID,
      payload,
    });
    expect(stage?.step).toBe('authFailure');
    expect(stage?.deviceName).toBe('Pro2 New');
    expect(stage?.authFailureReason).toBe('unknown');

    await scope.onHardwareUiEvent({
      action: EHardwareUiStateAction.REQUEST_PIN,
      connectId: CONNECT_ID,
      payload,
    });
    expect(stage?.step).toBe('pinOnApp');
    await scope.onHardwareUiEvent({
      action: EHardwareUiStateAction.ProcessLoading,
      connectId: CONNECT_ID,
      payload: {
        rawPayload: {
          device: { features: { protocol: 'V2', bleName: 'Pro2 Latest' } },
        },
      } as IHardwareUiPayload,
    });
    expect(stage?.step).toBe('pinOnApp');
  });

  it.each([EDeviceType.Pro, EDeviceType.Pro2, EDeviceType.Neo])(
    'lands a %s on its on-screen confirm once an app-typed passphrase is handed over',
    async (deviceType) => {
      // The firmware confirms a host passphrase with no ButtonRequest, so no
      // ui-button follows the submit — the stage used to sit on processing
      // while the device waited on the person.
      const scope = new DeviceStageBurstScope();
      await scope.begin({ connectId: CONNECT_ID });
      await scope.onHardwareUiEvent({
        action: EHardwareUiStateAction.REQUEST_PASSPHRASE,
        connectId: CONNECT_ID,
        payload: passphraseAsk(deviceType),
      });
      expect(stage?.step).toBe('passphraseOnApp');

      await scope.noteInputSubmitted({ hostPassphraseEntered: true });
      expect(stage?.step).toBe('confirm');
      expect(stage?.connectId).toBe(CONNECT_ID);

      // The person confirms on the device and the call ends: back to the
      // wait while the flow's next call runs.
      await scope.onHardwareUiEvent({
        action: EHardwareUiStateAction.CLOSE_UI_WINDOW,
        connectId: CONNECT_ID,
      });
      expect(stage?.step).toBe('processing');
      await scope.end();
      await letTheExitRun();
      expect(stage?.step).toBe('off');
    },
  );

  it.each([
    [
      'a Touch, whose own ButtonRequest paints the confirm',
      EDeviceType.Touch,
      true,
    ],
    ['a Classic 1S, which shows no confirm', EDeviceType.Classic1s, true],
    ['a Pro given an empty passphrase', EDeviceType.Pro, false],
  ])(
    'holds %s on processing after the passphrase submit',
    async (_label, deviceType, hostPassphraseEntered) => {
      const scope = new DeviceStageBurstScope();
      await scope.begin({ connectId: CONNECT_ID });
      await scope.onHardwareUiEvent({
        action: EHardwareUiStateAction.REQUEST_PASSPHRASE,
        connectId: CONNECT_ID,
        payload: passphraseAsk(deviceType),
      });
      await scope.noteInputSubmitted({ hostPassphraseEntered });
      expect(stage?.step).toBe('processing');
    },
  );

  it('keeps the plain wait for input that did not answer a passphrase ask', async () => {
    // A PIN typed on the app is followed by whatever the device asks next;
    // the confirm is the passphrase screen's alone.
    const scope = new DeviceStageBurstScope();
    await scope.begin({ connectId: CONNECT_ID });
    await scope.onHardwareUiEvent({
      action: EHardwareUiStateAction.REQUEST_PIN,
      connectId: CONNECT_ID,
      payload: passphraseAsk(EDeviceType.Pro),
    });
    await scope.noteInputSubmitted({ hostPassphraseEntered: true });
    expect(stage?.step).toBe('processing');
  });

  it('plays the install confirm tip as the confirm ask and steps aside for the transfer', async () => {
    firmwareWorkflowAtom.get.mockResolvedValue(true);
    const scope = new DeviceStageBurstScope();
    const tip = (message: EFirmwareUpdateTipMessages) =>
      ({ firmwareTipData: { message } }) as IHardwareUiPayload;
    await scope.onHardwareUiEvent({
      action: EHardwareUiStateAction.FIRMWARE_TIP,
      connectId: CONNECT_ID,
      payload: tip(EFirmwareUpdateTipMessages.ConfirmOnDevice),
    });
    expect(stage?.step).toBe('confirm');
    // Pro 2 / Touch post InstallingFirmware and the install's 0% tick
    // right behind the confirm tip, before the person has pressed
    // anything: the card stands through both.
    await scope.onHardwareUiEvent({
      action: EHardwareUiStateAction.FIRMWARE_TIP,
      connectId: CONNECT_ID,
      payload: tip(EFirmwareUpdateTipMessages.InstallingFirmware),
    });
    expect(stage?.step).toBe('confirm');
    await scope.onHardwareUiEvent({
      action: EHardwareUiStateAction.FIRMWARE_PROGRESS,
      connectId: CONNECT_ID,
      payload: {
        firmwareProgress: 0,
        firmwareProgressType: 'installingFirmware',
        firmwareTipData: {
          message: EFirmwareUpdateTipMessages.ConfirmOnDevice,
        },
      } as IHardwareUiPayload,
    });
    expect(stage?.step).toBe('confirm');
    // The transfer moving is the person's approval: the screen goes to
    // the page's progress bar.
    await scope.onHardwareUiEvent({
      action: EHardwareUiStateAction.FIRMWARE_PROGRESS,
      connectId: CONNECT_ID,
      payload: { firmwareProgress: 3 } as IHardwareUiPayload,
    });
    expect(stage?.step).toBe('off');
    // A late InstallingFirmware tip raises nothing by itself.
    await scope.onHardwareUiEvent({
      action: EHardwareUiStateAction.FIRMWARE_TIP,
      connectId: CONNECT_ID,
      payload: tip(EFirmwareUpdateTipMessages.InstallingFirmware),
    });
    expect(stage?.step).toBe('off');
    // A PIN the device still wants is not narration: it stands through
    // a tip that is not the confirm.
    await scope.onHardwareUiEvent({
      action: EHardwareUiStateAction.REQUEST_PIN,
      connectId: CONNECT_ID,
    });
    await scope.onHardwareUiEvent({
      action: EHardwareUiStateAction.FIRMWARE_TIP,
      connectId: CONNECT_ID,
      payload: tip(EFirmwareUpdateTipMessages.DownloadFirmware),
    });
    expect(stage?.step).toBe('pinOnApp');
  });

  it('keeps a yielded stage off the dialog through the interrupted call’s stragglers', async () => {
    // The bootloader hand-off: the connect flow holds a burst, the stage
    // yields to the dialog, and the features call it interrupted still
    // drains its close and a trailing tick through the event queue.
    // Neither may put a wait back over the dialog; the device asking
    // again is news and lifts the yield.
    const scope = new DeviceStageBurstScope();
    const token = await scope.beginExplicit({ connectId: CONNECT_ID });
    await paintOpeningBeat();
    expect(stage?.step).toBe('connecting');
    await scope.silence();
    expect(stage?.step).toBe('off');
    await scope.onHardwareUiEvent({
      action: EHardwareUiStateAction.CLOSE_UI_WINDOW,
      connectId: CONNECT_ID,
    });
    expect(stage?.step).toBe('off');
    await scope.onHardwareUiEvent({
      action: EHardwareUiStateAction.ProcessLoading,
      connectId: CONNECT_ID,
    });
    expect(stage?.step).toBe('off');
    await scope.onHardwareUiEvent({
      action: EHardwareUiStateAction.REQUEST_PIN,
      connectId: CONNECT_ID,
    });
    expect(stage?.step).toBe('pinOnApp');
    // Lifted: the hold's own beats play again.
    await scope.onHardwareUiEvent({
      action: EHardwareUiStateAction.CLOSE_UI_WINDOW,
      connectId: CONNECT_ID,
    });
    expect(stage?.step).toBe('processing');
    await scope.endExplicit({ token });
    await letTheExitRun();
    expect(stage?.step).toBe('off');
  });

  it('refuses a wait a straggler paints while the yield reads the stage', async () => {
    // The Ledger install sheet (OK-62656): the probe's last beat on the
    // third-party rail is still crossing the event queue when the dialog
    // asks the stage to yield. Landing between the yield's read and its
    // write, a `ui` wait used to claim the stage and repaint `processing`
    // under the hold. The yield now outranks it on this rail too
    // (OK-63224): the wait is refused outright, and the exit lands.
    const scope = new DeviceStageBurstScope();
    const token = await scope.beginExplicit({
      connectId: CONNECT_ID,
      vendor: EHardwareVendor.ledger,
    });
    await paintOpeningBeat();
    expect(stage?.step).toBe('connecting');
    stageAtom.get.mockImplementationOnce(async () => {
      const read = stage;
      await scope.onThirdPartyState({
        ui: {
          action: EThirdPartyHardwareUiAction.processing,
          vendor: EHardwareVendor.ledger,
        },
        install: undefined,
        batch: undefined,
      });
      expect(stage?.step).toBe('connecting');
      return read;
    });
    await expect(scope.silence()).resolves.toBe(true);
    expect(stage?.step).toBe('off');
    await scope.endExplicit({ token });
  });

  it('carries the QR fallback reason the card knows, and only on its own ask', async () => {
    const scope = new DeviceStageBurstScope();
    const token = await scope.beginExplicit({
      vendor: EHardwareVendor.keystone,
    });
    for (const [reason, expected] of [
      ['wallet-mismatch', 'wallet-mismatch'],
      ['device-locked', 'device-locked'],
      ['usb-unavailable', 'usb-unavailable'],
      ['payload-too-large', 'payload-too-large'],
      ['something-new', undefined],
      [undefined, undefined],
    ] as const) {
      await scope.onThirdPartyState({
        ui: {
          vendor: EHardwareVendor.keystone,
          action: EThirdPartyHardwareUiAction.requestKeystoneQrFallbackConfirm,
          payload: { requestId: 'fallback', reason },
        },
        install: undefined,
        batch: undefined,
      });
      expect(stage?.step).toBe('qrFallback');
      expect(stage?.qrFallbackReason).toBe(expected);
    }
    // Another ask's reason (e.g. a reconnect request) never reaches the card.
    await scope.onThirdPartyState({
      ui: {
        vendor: EHardwareVendor.keystone,
        action: EThirdPartyHardwareUiAction.requestDeviceNotFound,
        payload: { reason: 'wallet-mismatch' },
      },
      install: undefined,
      batch: undefined,
    });
    expect(stage?.qrFallbackReason).toBeUndefined();
    await scope.endExplicit({ token });
  });

  it('names the app on openApp only for a wallet-match check', async () => {
    const scope = new DeviceStageBurstScope();
    const token = await scope.beginExplicit({
      vendor: EHardwareVendor.ledger,
    });
    const openApp = (
      payload?: IThirdPartyHardwareUiState['payload'],
      action = EThirdPartyHardwareUiAction.openApp,
    ) =>
      scope.onThirdPartyState({
        ui: { vendor: EHardwareVendor.ledger, action, payload },
        install: undefined,
        batch: undefined,
      });

    await openApp({ appName: 'Bitcoin', openAppReason: 'walletMatch' });
    expect(stage?.step).toBe('openApp');
    expect(stage?.appName).toBe('Bitcoin');
    expect(stage?.openAppReason).toBe('walletMatch');

    for (const payload of [
      undefined,
      { appName: 'Bitcoin' },
      { openAppReason: 'walletMatch' as const },
    ]) {
      await openApp(payload);
      expect(stage?.step).toBe('openApp');
      expect(stage?.appName).toBeUndefined();
      expect(stage?.openAppReason).toBeUndefined();
    }

    // Another ask carrying the same payload never names an app.
    await openApp(
      { appName: 'Bitcoin', openAppReason: 'walletMatch' },
      EThirdPartyHardwareUiAction.unlockDevice,
    );
    expect(stage?.step).toBe('unlockDevice');
    expect(stage?.appName).toBeUndefined();
    expect(stage?.openAppReason).toBeUndefined();
    await scope.endExplicit({ token });
  });

  it('carries only the current QR fallback request id through the stage', async () => {
    const scope = new DeviceStageBurstScope();
    const token = await scope.beginExplicit({
      vendor: EHardwareVendor.keystone,
    });
    for (const requestId of ['fallback-first', 'fallback-next', undefined]) {
      await scope.onThirdPartyState({
        ui: {
          vendor: EHardwareVendor.keystone,
          action: EThirdPartyHardwareUiAction.requestKeystoneQrFallbackConfirm,
          payload: requestId ? { requestId } : undefined,
        },
        install: undefined,
        batch: undefined,
      });
      expect(stage?.step).toBe('qrFallback');
      expect(stage?.thirdPartyRequestId).toBe(requestId);
    }
    await scope.onThirdPartyState({
      ui: {
        vendor: EHardwareVendor.keystone,
        action: EThirdPartyHardwareUiAction.processing,
      },
      install: undefined,
      batch: undefined,
    });
    expect(stage?.thirdPartyRequestId).toBeUndefined();
    await scope.endExplicit({ token });
  });

  it('keeps a yielded stage off the Trezor BLE binding list until the device asks', async () => {
    // OK-63224: the flow's SDK call waits on the binding list, the stage
    // yields to it, and neither the probe's own waits (connecting,
    // processing) nor a prior call's outcomes (the ✓ done with its hold,
    // an error) may put the touch wall back over the list. The pairing
    // code is the device asking — that lifts the yield and rises over
    // the list; from there the probe's beats play again.
    const scope = new DeviceStageBurstScope();
    const token = await scope.beginExplicit({
      connectId: CONNECT_ID,
      vendor: EHardwareVendor.trezor,
    });
    await paintOpeningBeat();
    expect(stage?.step).toBe('connecting');
    await scope.silence();
    expect(stage?.step).toBe('off');
    for (const action of [
      EThirdPartyHardwareUiAction.connecting,
      EThirdPartyHardwareUiAction.processing,
      EThirdPartyHardwareUiAction.done,
      EThirdPartyHardwareUiAction.error,
    ]) {
      await scope.onThirdPartyState({
        ui: { action, vendor: EHardwareVendor.trezor },
        install: undefined,
        batch: undefined,
      });
      expect(stage?.step).toBe('off');
    }
    await scope.onThirdPartyState({
      ui: {
        action: EThirdPartyHardwareUiAction.requestTrezorThpPairing,
        vendor: EHardwareVendor.trezor,
      },
      install: undefined,
      batch: undefined,
    });
    expect(stage?.step).toBe('pairingCode');
    await scope.onThirdPartyState({
      ui: {
        action: EThirdPartyHardwareUiAction.processing,
        vendor: EHardwareVendor.trezor,
      },
      install: undefined,
      batch: undefined,
    });
    expect(stage?.step).toBe('processing');
    // Lifted for good: the rail's own ending plays, ✓ then off.
    await scope.endExplicit({ token });
    expect(stage?.step).toBe('done');
  });

  it("carries a code's note across the scan and back, and drops it with the code", async () => {
    const scope = new DeviceStageBurstScope();
    const token = await scope.beginExplicit({
      vendor: EHardwareVendor.keystone,
    });
    const valueUr = { type: 'bytes', cbor: 'a0' };
    const notice = { key: ETranslations.keystone_account_export__desc };

    await scope.qrShowCode({ valueUr, sessionId: 1, notice });
    expect(stage?.step).toBe('showQr');
    expect(stage?.qrNoticeI18n).toEqual(notice);

    await scope.qrProceedToScan();
    expect(stage?.step).toBe('scanQr');
    expect(stage?.qrNoticeI18n).toEqual(notice);

    await scope.qrBackToShow();
    expect(stage?.step).toBe('showQr');
    expect(stage?.qrNoticeI18n).toEqual(notice);

    // A newer code without a note does not inherit the old one.
    await scope.qrShowCode({ valueUr, sessionId: 2 });
    expect(stage?.qrNoticeI18n).toBeUndefined();

    await scope.qrShowCode({ valueUr, sessionId: 3, notice });
    await scope.qrNoteScanCompleted();
    expect(stage?.step).toBe('processing');
    expect(stage?.qrNoticeI18n).toBeUndefined();
    await scope.endExplicit({ token });
  });

  it('starts a camera-only session without retaining a previous request code or back target', async () => {
    const scope = new DeviceStageBurstScope();
    const token = await scope.beginExplicit({
      vendor: EHardwareVendor.keystone,
    });
    await scope.qrShowCode({
      valueUr: { type: 'bytes', cbor: 'a0' },
      sessionId: 1,
      notice: { key: ETranslations.keystone_account_export__desc },
    });
    await scope.qrStartScan({ sessionId: 2 });
    expect(stage?.step).toBe('scanQr');
    expect(stage?.qrSessionId).toBe(2);
    expect(stage?.qrValueUr).toBeUndefined();
    expect(stage?.qrNoticeI18n).toBeUndefined();
    await scope.qrBackToShow();
    expect(stage?.step).toBe('scanQr');
    await scope.endExplicit({ token });
  });

  it('leaves on a call-end close during the firmware workflow even behind a foreign hold', async () => {
    // Onboarding holds across the update page. Its hold must not turn the
    // update's call-end closes into a processing capsule over the page,
    // nor keep the confirm the device just had answered.
    const scope = new DeviceStageBurstScope();
    const token = await scope.beginExplicit({ connectId: CONNECT_ID });
    await paintOpeningBeat();
    firmwareWorkflowAtom.get.mockResolvedValue(true);
    await scope.silence();
    expect(stage?.step).toBe('off');
    await scope.onHardwareUiEvent({
      action: EHardwareUiStateAction.REQUEST_BUTTON,
      connectId: CONNECT_ID,
    });
    expect(stage?.step).toBe('confirm');
    await scope.onHardwareUiEvent({
      action: EHardwareUiStateAction.CLOSE_UI_WINDOW,
      connectId: CONNECT_ID,
    });
    await letTheExitRun();
    expect(stage?.step).toBe('off');
    firmwareWorkflowAtom.get.mockResolvedValue(false);
    await scope.endExplicit({ token });
  });

  it('keeps a failure the hardware layer never claimed off the stage', async () => {
    // A keyring/vault OneKeyLocalError rides out through the same finally
    // as a device failure. It still owns the legacy toast, so landing it
    // here would say the same internal sentence twice — and the probe
    // would delay the caller ~500ms to ask about a device that is fine.
    const isDeviceStillConnected = jest.fn(async () => true);
    const scope = new DeviceStageBurstScope({ isDeviceStillConnected });
    await scope.begin({ connectId: CONNECT_ID });
    await paintOpeningBeat();

    await scope.end({
      error: new OneKeyLocalError('Unable to build the transaction'),
    });

    expect(isDeviceStillConnected).not.toHaveBeenCalled();
    expect(stage?.step).not.toBe('error');
    // The burst still closes — only the outcome stays out.
    await letTheExitRun();
    expect(stage?.step).toBe('off');
  });

  it('still lands the outcome for a real hardware failure', async () => {
    const scope = new DeviceStageBurstScope();
    await scope.begin({ connectId: CONNECT_ID });
    await paintOpeningBeat();

    await scope.end({
      error: {
        $isHardwareError: true,
        code: HardwareErrorCode.ActionCancelled,
      },
    });

    expect(stage?.step).toBe('error');
    expect(stage?.errorReason).toBe('rejected');
  });

  it.each([
    [true, EThirdPartyDevicePermissionDeniedReason.permissionDenied, 'off'],
    [true, EThirdPartyDevicePermissionDeniedReason.bluetoothTurnedOff, 'off'],
    [true, undefined, 'error'],
    [false, EThirdPartyDevicePermissionDeniedReason.permissionDenied, 'error'],
  ] as const)(
    'routes native=%s permission reason=%s to %s',
    async (isNative, reason, expectedStep) => {
      jest.replaceProperty(platformEnv, 'isNative', isNative);
      const scope = new DeviceStageBurstScope();
      const token = await scope.beginExplicit({
        connectId: CONNECT_ID,
        vendor: EHardwareVendor.ledger,
      });
      await paintOpeningBeat();
      // Exercise the same serialization boundary as an explicit UI-owned burst.
      const error = JSON.parse(
        JSON.stringify(
          toPlainErrorObject(
            new ThirdPartyDevicePermissionDenied({
              reason,
              payload: { code: 10_303, error: 'Permission denied', params: {} },
            }),
          ),
        ),
      );
      await scope.endExplicit({ token, error });
      expect(stage?.step).toBe(expectedStep);
    },
  );

  it.each([
    HardwareErrorCode.DeviceNotOpenedPassphrase,
    HardwareErrorCode.NewFirmwareForceUpdate,
    HardwareErrorCode.BlePermissionError,
    HardwareErrorCode.BleLocationError,
    HardwareErrorCode.BleLocationServicesDisabled,
  ])('leaves the stage when recovery UI owns error %s', async (code) => {
    const scope = new DeviceStageBurstScope();
    await scope.begin({ connectId: CONNECT_ID });
    await paintOpeningBeat();

    await scope.end({
      error: {
        $isHardwareError: true,
        code,
      },
    });

    expect(stage?.step).toBe('off');
  });

  it.each([
    HardwareErrorCode.BleUnavailableWhileUsbConnected,
    HardwareErrorCode.DeviceCheckUnlockTypeError,
    HardwareErrorCode.DeviceCheckPassphraseStateError,
    HardwareErrorCode.DeviceCheckDeviceIdError,
  ])(
    'preserves error details across an explicit holder RPC for %s',
    async (code) => {
      const isDeviceStillConnected = jest.fn(async () => false);
      const scope = new DeviceStageBurstScope({ isDeviceStillConnected });
      const token = await scope.beginExplicit({ connectId: CONNECT_ID });
      await scope.begin({ connectId: CONNECT_ID });
      await paintOpeningBeat();
      const error = convertDeviceError({ code });
      error.info = { version: '5.0.0' };
      await scope.end({ error });
      expect(stage?.step).toBe('connecting');

      // Native requests JSON-encode their arguments. Error.message itself
      // is non-enumerable, so the UI must send the plain error metadata.
      const request = JSON.parse(
        JSON.stringify({ token, error: toPlainErrorObject(error) }),
      ) as { token: number; error: unknown };
      await scope.endExplicit(request);

      expect(stage).toMatchObject({
        step: 'error',
        errorMessage: error.message,
        errorI18n: { key: error.key, info: { version: '5.0.0' } },
      });
      expect(stage?.errorReason).toBeUndefined();
      expect(isDeviceStillConnected).not.toHaveBeenCalled();
      await scope.userClose();
      expect(stage?.errorI18n).toBeUndefined();
    },
  );

  // Third-party cancels land what OneKey's do: nothing.
  it('lands no outcome, ✓ or card, when a third-party call is cancelled', async () => {
    const scope = new DeviceStageBurstScope();
    await scope.begin({
      connectId: CONNECT_ID,
      vendor: EHardwareVendor.trezor,
    });
    await paintOpeningBeat();
    expect(stage?.step).toBe('connecting');
    const seen: Array<IDeviceStageState['step'] | undefined> = [];
    stageAtom.set.mockImplementation(async (next) => {
      stage = typeof next === 'function' ? next(stage) : next;
      seen.push(stage?.step);
    });

    await scope.end({
      error: convertDeviceError(
        { code: ThirdPartyHwErrorCode.UserAborted },
        { vendor: EHardwareVendor.trezor },
      ),
    });
    await letTheExitRun();

    expect(seen).not.toContain('done');
    expect(seen).not.toContain('error');
    expect(stage?.step).toBe('off');
  });

  it('closes the stage at once when the person declines a third-party pairing', async () => {
    const scope = new DeviceStageBurstScope();
    const token = await scope.beginExplicit({
      connectId: CONNECT_ID,
      vendor: EHardwareVendor.ledger,
    });
    await scope.begin({
      connectId: CONNECT_ID,
      vendor: EHardwareVendor.ledger,
    });
    await paintOpeningBeat();

    await scope.end({
      error: convertDeviceError(
        { code: ThirdPartyHwErrorCode.BlePairingCancelled },
        { vendor: EHardwareVendor.ledger },
      ),
    });

    expect(stage?.step).toBe('off');
    await scope.endExplicit({ token });
    expect(stage?.step).toBe('off');
  });

  it('releases an explicit holder for the original enable-passphrase dialog', async () => {
    const scope = new DeviceStageBurstScope();
    const token = await scope.beginExplicit({ connectId: CONNECT_ID });
    await scope.begin({ connectId: CONNECT_ID });
    await paintOpeningBeat();
    const error = convertDeviceError({
      code: HardwareErrorCode.DeviceNotOpenedPassphrase,
    });
    await scope.end({ error });
    await scope.endExplicit({
      token,
      error: JSON.parse(JSON.stringify(toPlainErrorObject(error))) as unknown,
    });
    expect(stage?.step).toBe('off');
  });

  it('yields to the enable-passphrase dialog when the inner call ends, before the holder releases', async () => {
    // The hidden-wallet flow holds an outer layer around the wrapper call
    // that finds passphrase disabled. The dialog rises from that call's
    // rejection — a UI round trip before the holder's own release — so the
    // stage must already be off by then, or the dialog lands under it.
    const scope = new DeviceStageBurstScope();
    const token = await scope.beginExplicit({ connectId: CONNECT_ID });
    await scope.begin({ connectId: CONNECT_ID });
    await paintOpeningBeat();
    expect(stage?.step).toBe('connecting');
    const error = convertDeviceError({
      code: HardwareErrorCode.DeviceNotOpenedPassphrase,
    });
    await scope.end({ error });
    expect(stage?.step).toBe('off');
    // The interrupted call's stragglers stay off the dialog.
    await scope.onHardwareUiEvent({
      action: EHardwareUiStateAction.CLOSE_UI_WINDOW,
      connectId: CONNECT_ID,
    });
    await scope.onHardwareUiEvent({
      action: EHardwareUiStateAction.ProcessLoading,
      connectId: CONNECT_ID,
    });
    expect(stage?.step).toBe('off');
    // The hold is still the holder's to release.
    expect(burstActiveFlag).toHaveBeenLastCalledWith(true);
    await scope.endExplicit({
      token,
      error: JSON.parse(JSON.stringify(toPlainErrorObject(error))) as unknown,
    });
    await letTheExitRun();
    expect(stage?.step).toBe('off');
    expect(burstActiveFlag).toHaveBeenLastCalledWith(false);
  });

  it("keeps the layer bookkeeping when the yield's off write fails", async () => {
    // The off write crosses the bg->UI bridge on split-runtime targets and
    // a flush failure propagates. The layer must still be released, or the
    // burst stays marked active after every later hold has ended — and the
    // caller's finally must see its own hardware error, not this one.
    const scope = new DeviceStageBurstScope();
    const token = await scope.beginExplicit({ connectId: CONNECT_ID });
    await scope.begin({ connectId: CONNECT_ID });
    await paintOpeningBeat();
    const error = convertDeviceError({
      code: HardwareErrorCode.DeviceNotOpenedPassphrase,
    });
    stageAtom.set.mockRejectedValueOnce(new Error('broadcast failed'));
    await expect(scope.end({ error })).resolves.toBeUndefined();
    await scope.endExplicit({
      token,
      error: JSON.parse(JSON.stringify(toPlainErrorObject(error))) as unknown,
    });
    await letTheExitRun();
    expect(stage?.step).toBe('off');
    expect(burstActiveFlag).toHaveBeenLastCalledWith(false);
  });

  it('keeps a yielded stage off when a straggler close lands during an authored narrative', async () => {
    // The authenticity flow authors its beats around the wrapper call. A
    // dialog-owned failure inside yields the stage; the interrupted call's
    // close must not put the narrative's beat back over the dialog — only
    // the device asking again may repaint, and that lifts the yield.
    const scope = new DeviceStageBurstScope();
    const token = await scope.beginExplicit({ connectId: CONNECT_ID });
    await scope.noteStep('authVerifying', { connectId: CONNECT_ID });
    await scope.begin({ connectId: CONNECT_ID });
    const error = convertDeviceError({
      code: HardwareErrorCode.DeviceNotOpenedPassphrase,
    });
    await scope.end({ error });
    expect(stage?.step).toBe('off');
    await scope.onHardwareUiEvent({
      action: EHardwareUiStateAction.CLOSE_UI_WINDOW,
      connectId: CONNECT_ID,
    });
    expect(stage?.step).toBe('off');
    await scope.onHardwareUiEvent({
      action: EHardwareUiStateAction.EnterPinOnDevice,
      connectId: CONNECT_ID,
    });
    expect(stage?.step).toBe('enterPin');
    await scope.endExplicit({
      token,
      error: JSON.parse(JSON.stringify(toPlainErrorObject(error))) as unknown,
    });
    await letTheExitRun();
    expect(stage?.step).toBe('off');
  });

  it('sends an off again when its broadcast failed and the next exit asks', async () => {
    // The atom changes in this runtime before it crosses to the UI, and a
    // flush failure propagates: this side reads `off` while the stage still
    // stands on screen. Without the re-send, the dialog's own yield and the
    // holder's release both find "nothing to take down".
    const emit = jest.spyOn(appEventBus, 'emit');
    const scope = new DeviceStageBurstScope();
    const token = await scope.beginExplicit({ connectId: CONNECT_ID });
    await scope.begin({ connectId: CONNECT_ID });
    await paintOpeningBeat();
    stageAtom.set.mockImplementationOnce(async (next) => {
      stage = typeof next === 'function' ? next(stage) : next;
      throw new OneKeyLocalError('broadcast failed');
    });
    const error = convertDeviceError({
      code: HardwareErrorCode.DeviceNotOpenedPassphrase,
    });
    await expect(scope.end({ error })).resolves.toBeUndefined();
    expect(stage?.step).toBe('off');
    expect(emit).not.toHaveBeenCalledWith(
      EAppEventBusNames.DeviceStageOff,
      expect.anything(),
    );

    // The dialog's UI-side yield: the off goes out again, and announces
    // itself this time.
    const writes = stageAtom.set.mock.calls.length;
    await expect(scope.silence()).resolves.toBe(true);
    expect(stageAtom.set.mock.calls.length).toBe(writes + 1);
    expect(emit).toHaveBeenCalledWith(EAppEventBusNames.DeviceStageOff, {
      burstId: 1,
    });
    // Delivered: a further exit has nothing left to send.
    await expect(scope.silence()).resolves.toBe(false);
    expect(stageAtom.set.mock.calls.length).toBe(writes + 1);

    await scope.endExplicit({
      token,
      error: JSON.parse(JSON.stringify(toPlainErrorObject(error))) as unknown,
    });
    await letTheExitRun();
    expect(burstActiveFlag).toHaveBeenLastCalledWith(false);
    emit.mockRestore();
  });

  it('keeps a failed exit from throwing out of a single-layer dialog-owned failure', async () => {
    // No outer hold: the last layer's own stand-down is the write that
    // fails. It must not replace the hardware error in the caller's
    // finally, and the burst still closes.
    const scope = new DeviceStageBurstScope();
    await scope.begin({ connectId: CONNECT_ID });
    await paintOpeningBeat();
    stageAtom.set.mockRejectedValueOnce(new Error('broadcast failed'));
    const error = convertDeviceError({
      code: HardwareErrorCode.DeviceNotOpenedPassphrase,
    });
    await expect(scope.end({ error })).resolves.toBeUndefined();
    expect(burstActiveFlag).toHaveBeenLastCalledWith(false);
  });

  it.each([
    ECustomOneKeyHardwareError.NeedFirmwareUpgradeFromWeb,
    ECustomOneKeyHardwareError.UnknownHardwareError,
  ])(
    'hands error %s to the existing action toast once the outer hold ends',
    async (code) => {
      const scope = new DeviceStageBurstScope();
      const token = await scope.beginExplicit({ connectId: CONNECT_ID });
      await scope.begin({ connectId: CONNECT_ID });
      await paintOpeningBeat();
      const error = Object.assign(new Error('Firmware recovery detail'), {
        $isHardwareError: true,
        code,
        autoToast: false,
        payload: { connectId: CONNECT_ID },
      });
      await scope.end({ error });
      expect(errorToastUtils.showToastOfError).not.toHaveBeenCalled();

      await scope.endExplicit({ token, error: toPlainErrorObject(error) });
      expect(stage?.step).toBe('off');
      expect(errorToastUtils.showToastOfError).toHaveBeenCalledTimes(1);
      expect(errorToastUtils.showToastOfError).toHaveBeenCalledWith(
        expect.objectContaining({
          message: error.message,
          code,
          autoToast: true,
          payload: { connectId: CONNECT_ID },
        }),
      );
      expect(error.autoToast).toBe(false);
    },
  );

  it.each([true, false])(
    'hands Portfolio firmware guidance to the action toast after RPC (connected=%s)',
    async (connected) => {
      const isDeviceStillConnected = jest.fn(async () => connected);
      const scope = new DeviceStageBurstScope({ isDeviceStillConnected });
      const token = await scope.beginExplicit({ connectId: CONNECT_ID });
      await scope.begin({ connectId: CONNECT_ID });
      await paintOpeningBeat();
      const error = convertDeviceError({
        code: HardwareErrorCode.CallMethodNeedUpgradeFirmware,
        connectId: CONNECT_ID,
        params: {
          method: 'uploadPortfolio',
          current: '1.0.2',
          require: '1.0.3',
        },
      });
      error.autoToast = false;
      await scope.end({ error });
      expect(errorToastUtils.showToastOfError).not.toHaveBeenCalled();

      const request = JSON.parse(
        JSON.stringify({ token, error: toPlainErrorObject(error) }),
      ) as { token: number; error: unknown };
      const ending = scope.endExplicit(request);
      await jest.advanceTimersByTimeAsync(500);
      await ending;

      expect(stage?.step).toBe('off');
      expect(errorToastUtils.showToastOfError).toHaveBeenCalledTimes(1);
      expect(errorToastUtils.showToastOfError).toHaveBeenCalledWith(
        expect.objectContaining({
          code: HardwareErrorCode.CallMethodNeedUpgradeFirmware,
          key: ETranslations.hardware_version_need_upgrade_error,
          info: { version: '1.0.3' },
          autoToast: true,
          payload: expect.objectContaining({ connectId: CONNECT_ID }),
        }),
      );
      expect(error.autoToast).toBe(false);
      expect(isDeviceStillConnected).not.toHaveBeenCalled();
    },
  );

  it('does not toast an old failure when a newer flow claims the stage during exit', async () => {
    const scope = new DeviceStageBurstScope();
    await scope.begin({ connectId: CONNECT_ID });
    await paintOpeningBeat();
    stageAtom.get.mockImplementationOnce(async () => {
      await scope.begin({ connectId: 'NEXT_DEVICE_ID' });
      await scope.noteStep('pinOnApp', { connectId: 'NEXT_DEVICE_ID' });
      return stage;
    });

    await scope.end({
      error: {
        $isHardwareError: true,
        code: ECustomOneKeyHardwareError.NeedFirmwareUpgradeFromWeb,
        message: 'Previous firmware error',
      },
    });

    expect(stage).toMatchObject({
      step: 'pinOnApp',
      connectId: 'NEXT_DEVICE_ID',
    });
    expect(errorToastUtils.showToastOfError).not.toHaveBeenCalled();
  });

  it('preserves a portfolio package rejection after RPC and cleanup', async () => {
    const scope = new DeviceStageBurstScope({
      isDeviceStillConnected: async () => false,
    });
    await scope.begin({ connectId: CONNECT_ID });
    await paintOpeningBeat();
    const error = convertDeviceError({
      code: HardwareErrorCode.RuntimeError,
      error: 'Failure_DataError,Invalid portfolio package',
    });
    const landedError: unknown = JSON.parse(
      JSON.stringify(toPlainErrorObject(error)),
    );

    await scope.end({ error: landedError });

    expect(stage).toMatchObject({
      step: 'error',
      errorMessage: error.message,
      errorI18n: { key: error.key, info: error.info },
    });
    expect(stage?.errorReason).toBeUndefined();
    expect(errorToastUtils.showToastOfError).not.toHaveBeenCalled();
  });

  it('preserves the unpaired error after RPC when Bluetooth has disconnected', async () => {
    const isDeviceStillConnected = jest.fn(async () => false);
    const scope = new DeviceStageBurstScope({ isDeviceStillConnected });
    const token = await scope.beginExplicit({ connectId: CONNECT_ID });
    await paintOpeningBeat();
    const error = convertDeviceError({
      code: HardwareErrorCode.BleDeviceNotBonded,
      error: 'device is not bonded',
    });
    const landedError: unknown = JSON.parse(
      JSON.stringify(toPlainErrorObject(error)),
    );

    await scope.endExplicit({ token, error: landedError });

    expect(stage).toMatchObject({
      step: 'error',
      errorMessage: error.message,
      errorI18n: { key: 'feedback.bluetooth_unpaired' },
    });
    expect(stage?.errorReason).toBeUndefined();
    expect(isDeviceStillConnected).not.toHaveBeenCalled();
    expect(errorToastUtils.showToastOfError).not.toHaveBeenCalled();
  });

  it('keeps an unknown transport failure on the disconnected stage when unplugged', async () => {
    const isDeviceStillConnected = jest.fn(async () => false);
    const scope = new DeviceStageBurstScope({ isDeviceStillConnected });
    await scope.begin({ connectId: CONNECT_ID });
    await paintOpeningBeat();
    await scope.end({
      error: convertDeviceError({
        code: HardwareErrorCode.RuntimeError,
        error: 'Protocol V2 USB read failed: transferIn',
      }),
    });
    expect(stage?.step).toBe('error');
    expect(stage?.errorReason).toBe('disconnected');
    expect(errorToastUtils.showToastOfError).not.toHaveBeenCalled();
  });

  it.each([undefined, CONNECT_ID])(
    'hands bootloader errors to recovery only with a device (%s)',
    async (connectId) => {
      const scope = new DeviceStageBurstScope();
      await scope.begin({ connectId: CONNECT_ID });
      await paintOpeningBeat();
      await scope.end({
        error: convertDeviceError({
          code: HardwareErrorCode.NotAllowInBootloaderMode,
          connectId,
        }),
      });
      expect(stage?.step).toBe(connectId ? 'off' : 'error');
    },
  );

  it('hands the stage over between explicit holders without leaking a layer', async () => {
    // The second holder supersedes the first: the first's layer has to
    // leave with its token, or its stale endExplicit releases nothing and
    // the stage stands until the person closes it.
    const scope = new DeviceStageBurstScope();
    const holderA = await scope.beginExplicit({ connectId: CONNECT_ID });
    await paintOpeningBeat();
    const holderB = await scope.beginExplicit({ connectId: CONNECT_ID });
    await paintOpeningBeat();

    await scope.endExplicit({ token: holderA });
    await letTheExitRun();
    expect(stage?.step).toBe('connecting');

    await scope.endExplicit({ token: holderB });
    await letTheExitRun();
    expect(stage?.step).toBe('off');
  });

  it('lets a follow-up burst keep the stage when the previous exit is already past its read', async () => {
    // The scheduled exit reads the atom, then writes off. A burst that
    // claims the stage between the two — the hidden-wallet follow-up at
    // the edge of the grace window — used to have its opening hidden while
    // its device call ran on without a PIN or confirm surface.
    const scope = new DeviceStageBurstScope();
    await scope.begin({ connectId: CONNECT_ID });
    await paintOpeningBeat();
    await scope.end();

    let releaseExitRead: (() => void) | undefined;
    stageAtom.get.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          releaseExitRead = () => resolve(stage);
        }),
    );
    // The exit fires and parks on its read.
    jest.advanceTimersByTime(OFF_GRACE_MS);
    expect(releaseExitRead).toBeDefined();

    await scope.begin({ connectId: CONNECT_ID });
    await paintOpeningBeat();
    expect(stage?.step).toBe('connecting');

    releaseExitRead?.();
    await jest.advanceTimersByTimeAsync(0);
    expect(stage?.step).toBe('connecting');
  });

  it('drops an ask that read the stage before the person closed it', async () => {
    // A queued REQUEST_PIN was already reading the atom when the close
    // landed. Painting it would reopen a stage no burst stands behind — the
    // call it belongs to was cancelled with the close.
    const scope = new DeviceStageBurstScope();
    await scope.begin({ connectId: CONNECT_ID });
    await paintOpeningBeat();

    let releaseAskRead: (() => void) | undefined;
    stageAtom.get.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          releaseAskRead = () => resolve(stage);
        }),
    );
    const ask = scope.onHardwareUiEvent({
      action: EHardwareUiStateAction.REQUEST_PIN,
      connectId: CONNECT_ID,
    });
    await jest.advanceTimersByTimeAsync(0);
    expect(releaseAskRead).toBeDefined();

    await scope.userClose();
    expect(stage?.step).toBe('off');

    releaseAskRead?.();
    await ask;
    expect(stage?.step).toBe('off');
  });

  it('drops completed transfer progress when a later processing step has no payload', async () => {
    const scope = new DeviceStageBurstScope();
    await scope.begin({ connectId: CONNECT_ID });
    await paintOpeningBeat();
    const payload: IHardwareUiPayload = {
      uiRequestType: EHardwareUiStateAction.DEVICE_PROGRESS,
      eventType: 'ui',
      deviceType: EDeviceType.Pro2,
      deviceId: 'stage-test-device',
      connectId: CONNECT_ID,
      deviceMode: EOneKeyDeviceMode.normal,
      rawPayload: undefined,
      requestPinType: 'PinEntry',
      deviceProgress: {
        progress: 100,
        totalBytes: 1024,
        transferredBytes: 1024,
      },
    };
    await scope.noteStep('processing', { payload });
    expect(stage?.payload?.deviceProgress?.progress).toBe(100);

    await scope.noteStep('processing');
    expect(stage?.payload?.deviceProgress).toBeUndefined();
    expect(stage?.payload?.requestPinType).toBe('PinEntry');

    await scope.noteStep('processing', {
      payload: {
        ...payload,
        deviceProgress: { progress: 50, totalBytes: 1024 },
      },
    });
    expect(stage?.payload?.deviceProgress?.progress).toBe(50);
  });

  it('keeps an ask on stage when a detached wait note lands after it', async () => {
    // showCheckingDeviceDialog / showDeviceProcessLoadingDialog `void`
    // their notes, so a fast device's REQUEST_PIN can paint first. The
    // late wait must not take the PIN card down: the device is waiting.
    const scope = new DeviceStageBurstScope();
    await scope.begin({ connectId: CONNECT_ID });
    await paintOpeningBeat();
    await scope.onHardwareUiEvent({
      action: EHardwareUiStateAction.REQUEST_PIN,
      connectId: CONNECT_ID,
    });
    expect(stage?.step).toBe('pinOnApp');

    await scope.noteStep('connecting', { connectId: CONNECT_ID });
    expect(stage?.step).toBe('pinOnApp');
    await scope.noteStep('processing', { connectId: CONNECT_ID });
    expect(stage?.step).toBe('pinOnApp');

    // A wait still refreshes a wait, and an ask still lands.
    await scope.onHardwareUiEvent({
      action: EHardwareUiStateAction.CLOSE_UI_WINDOW,
      connectId: CONNECT_ID,
    });
    expect(stage?.step).toBe('processing');
    await scope.noteStep('connecting', { connectId: CONNECT_ID });
    expect(stage?.step).toBe('connecting');
    await scope.noteStep('enterPin', { connectId: CONNECT_ID });
    expect(stage?.step).toBe('enterPin');
  });

  it('holds the wallet-type fork over a late wait and leaves it only by its answer', async () => {
    // Onboarding asks the fork right after a detached processing note
    // (showDeviceProcessLoadingDialog is `void`ed a bridge hop behind):
    // the card is an ask and must not be repainted by that wait. Its own
    // answer, and nothing else, moves the stage back to the wait.
    const scope = new DeviceStageBurstScope();
    await scope.begin({ connectId: CONNECT_ID });
    await paintOpeningBeat();
    await scope.noteStep('selectWalletType', { connectId: CONNECT_ID });
    expect(stage?.step).toBe('selectWalletType');

    await scope.noteStep('processing', { connectId: CONNECT_ID });
    expect(stage?.step).toBe('selectWalletType');

    await scope.noteWalletTypeSelected();
    expect(stage?.step).toBe('processing');

    // Answered once; a stray second answer touches whatever came next.
    await scope.noteStep('enterPassphrase', { connectId: CONNECT_ID });
    await scope.noteWalletTypeSelected();
    expect(stage?.step).toBe('enterPassphrase');
  });

  it('counts device activity so the container can tell a stalled wait from a busy one', async () => {
    // Account creation runs many short calls inside one held burst with
    // the capsule on `processing` throughout: each call's begin and end
    // must register as activity, or the idle clock would call the busy
    // wait stalled.
    const scope = new DeviceStageBurstScope();
    await scope.begin({ connectId: CONNECT_ID });
    await paintOpeningBeat();
    const painted = stage?.activitySeq ?? 0;
    expect(painted).toBeGreaterThan(0);

    await scope.begin({ connectId: CONNECT_ID });
    expect(stage?.activitySeq).toBe(painted + 1);
    await scope.end();
    expect(stage?.activitySeq).toBe(painted + 2);
    expect(stage?.step).toBe('connecting');

    // A repainted wait counts too.
    await scope.noteStep('processing', { connectId: CONNECT_ID });
    expect(stage?.activitySeq).toBe(painted + 3);
  });

  it('leaves the stage to the call that took the device from an interrupted one', async () => {
    // hd-core rejects the call ANOTHER call interrupts with
    // DeviceInterruptedFromOutside. That victim is never the person: its
    // end must not close the stage the new call is now waiting on — the
    // wallet-type fork vanished mid-onboarding this way, and the flow hung
    // on a card no one could answer.
    const scope = new DeviceStageBurstScope();
    await scope.begin({ connectId: CONNECT_ID });
    await paintOpeningBeat();
    await scope.begin({ connectId: CONNECT_ID });
    await scope.noteStep('selectWalletType', { connectId: CONNECT_ID });

    await scope.end({
      error: {
        $isHardwareError: true,
        code: HardwareErrorCode.DeviceInterruptedFromOutside,
      },
    });
    expect(stage?.step).toBe('selectWalletType');

    // On its own, the same error still lands no outcome — a silent exit.
    await scope.noteWalletTypeSelected();
    await scope.end({
      error: {
        $isHardwareError: true,
        code: HardwareErrorCode.DeviceInterruptedFromOutside,
      },
    });
    await letTheExitRun();
    expect(stage?.step).toBe('off');
  });

  it('keeps an app-authored card standing over a bystander call-end close', async () => {
    // The device-state read that precedes the fork can deliver its close
    // event after the card is painted; that close belongs to the call
    // that is over, not to the card the person is reading.
    const scope = new DeviceStageBurstScope();
    await scope.begin({ connectId: CONNECT_ID });
    await paintOpeningBeat();
    await scope.noteStep('selectWalletType', { connectId: CONNECT_ID });
    await scope.onHardwareUiEvent({
      action: EHardwareUiStateAction.CLOSE_UI_WINDOW,
      connectId: CONNECT_ID,
    });
    expect(stage?.step).toBe('selectWalletType');
    await scope.noteWalletTypeSelected();
    expect(stage?.step).toBe('processing');
  });

  it('keeps an app-authored card standing with no burst holding the stage', async () => {
    // Legacy onboarding paints the fork at depth 0: the device-state read
    // before it does not run through a wrapper, so nothing holds the
    // stage. That call's straggling close must not schedule the stage off
    // under a card the person has not answered — the flow would then wait
    // for a choice it has taken away from them.
    const scope = new DeviceStageBurstScope();
    await scope.noteStep('processing', { connectId: CONNECT_ID });
    await scope.noteStep('selectWalletType', { connectId: CONNECT_ID });

    await scope.onHardwareUiEvent({
      action: EHardwareUiStateAction.CLOSE_UI_WINDOW,
      connectId: CONNECT_ID,
    });
    await letTheExitRun();
    expect(stage?.step).toBe('selectWalletType');

    // Answered with nothing behind it: the wait stands for the grace, long
    // enough for the flow's first call to rejoin and no longer.
    await scope.noteWalletTypeSelected();
    expect(stage?.step).toBe('processing');
    await letTheExitRun();
    expect(stage?.step).toBe('off');
  });

  it('keeps an app-authored card standing over an answered PIN’s progress beat', async () => {
    // A real PIN window's close reaches the scope rewritten as progress
    // carrying `askCompleted` — the flag that resumes a narrative after
    // the device's own ask was answered. That PIN belongs to the call
    // that ran before the card (the device-state read that decided to
    // ask), so it must not paint Connecting over the question. The stage
    // stays on through such a repaint, so nothing would announce an exit
    // and the flow would wait on a card that is gone.
    const scope = new DeviceStageBurstScope();
    await scope.begin({ connectId: CONNECT_ID });
    await paintOpeningBeat();
    await scope.noteStep('selectWalletType', { connectId: CONNECT_ID });

    await scope.onHardwareUiEvent({
      action: EHardwareUiStateAction.ProcessLoading,
      connectId: CONNECT_ID,
      askCompleted: true,
    });
    expect(stage?.step).toBe('selectWalletType');

    // The device asking for something itself still outranks the card: a
    // request nobody can answer would strand the call that made it.
    await scope.onHardwareUiEvent({
      action: EHardwareUiStateAction.REQUEST_PIN,
      connectId: CONNECT_ID,
    });
    expect(stage?.step).toBe('pinOnApp');
  });

  it('keeps an app-authored card standing over an unresolved auth narrative', async () => {
    // An ask painted over a verification beat leaves `authoredAuthStep`
    // set — an ASK step never clears it, and the narrative's own resolver
    // declines to clear it once something else stands on stage. The next
    // call-end close would otherwise put the verification beat back over
    // a question the person is still reading.
    const scope = new DeviceStageBurstScope();
    await scope.beginExplicit({ connectId: CONNECT_ID });
    await scope.begin({ connectId: CONNECT_ID });
    await scope.noteStep('authFailure', { authFailureReason: 'unknown' });
    await scope.noteStep('selectWalletType', { connectId: CONNECT_ID });
    await scope.noteAuthNarrativeResolved();
    expect(stage?.step).toBe('selectWalletType');

    await scope.onHardwareUiEvent({
      action: EHardwareUiStateAction.CLOSE_UI_WINDOW,
      connectId: CONNECT_ID,
    });
    expect(stage?.step).toBe('selectWalletType');
  });

  it('paints no card the firmware workflow claimed mid-flight', async () => {
    // The takeover lands while the enablement read is still in flight:
    // its forceOff has already run and the update page owns the screen,
    // so writing the card here would put it back over that page — and
    // answering `true` would leave the caller waiting on it.
    const scope = new DeviceStageBurstScope();
    await scope.begin({ connectId: CONNECT_ID });
    await paintOpeningBeat();

    firmwareWorkflowAtom.get.mockImplementationOnce(async () => {
      await scope.silence();
      return false;
    });
    expect(
      await scope.noteStep('selectWalletType', { connectId: CONNECT_ID }),
    ).toBe(false);
    expect(stage?.step).toBe('off');
  });

  it('reports whether an authored card landed', async () => {
    // The caller waits for the card's answer, so it must hear when the
    // card was refused: the firmware workflow raising its flag between the
    // caller's own check and the paint left onboarding waiting forever on
    // a card nobody painted.
    const scope = new DeviceStageBurstScope();
    await scope.begin({ connectId: CONNECT_ID });
    await paintOpeningBeat();
    expect(
      await scope.noteStep('selectWalletType', { connectId: CONNECT_ID }),
    ).toBe(true);

    firmwareWorkflowAtom.get.mockResolvedValue(true);
    expect(
      await scope.noteStep('passphraseIntro', { connectId: CONNECT_ID }),
    ).toBe(false);
    expect(stage?.step).toBe('selectWalletType');
  });

  it('announces every exit so a flow awaiting a card stops waiting', async () => {
    const emit = jest.spyOn(appEventBus, 'emit');
    const scope = new DeviceStageBurstScope();
    await scope.begin({ connectId: CONNECT_ID });
    await paintOpeningBeat();
    await scope.userClose();
    expect(stage?.step).toBe('off');
    expect(emit).toHaveBeenCalledWith(EAppEventBusNames.DeviceStageOff, {
      burstId: 1,
    });
    emit.mockRestore();
  });

  it('clears a painted stage the moment the firmware workflow takes the screen', async () => {
    const scope = new DeviceStageBurstScope();
    await scope.begin({ connectId: CONNECT_ID });
    await paintOpeningBeat();
    expect(stage?.step).toBe('connecting');

    await scope.silence();
    expect(stage?.step).toBe('off');

    // The burst's own bookkeeping still lands on its end.
    firmwareWorkflowAtom.get.mockResolvedValue(true);
    await scope.end();
    expect(burstActiveFlag).toHaveBeenLastCalledWith(false);
    expect(stage?.step).toBe('off');
  });

  // The ✗ notice leaves the app live, so its retire — the readable hold
  // running out, or the person's close — can meet a retry the person
  // started from the page (OK-64696).
  describe('error outcome retire', () => {
    const rejected = {
      $isHardwareError: true,
      code: HardwareErrorCode.ActionCancelled,
    };

    const landNotice = async (scope: DeviceStageBurstScope) => {
      await scope.begin({ connectId: CONNECT_ID });
      await paintOpeningBeat();
      await scope.end({ error: rejected });
      expect(stage?.step).toBe('error');
    };

    /** The outcome as the UI keyed it when the hold armed or ✕ landed. */
    const seenOnStage = () => deviceStageOutcomeKey(stage);

    it('retires the ✗ the person saw and announces the exit', async () => {
      const scope = new DeviceStageBurstScope();
      await landNotice(scope);
      const emit = jest.spyOn(appEventBus, 'emit');

      await scope.retireErrorOutcome(seenOnStage());

      expect(stage?.step).toBe('off');
      expect(emit).toHaveBeenCalledWith(EAppEventBusNames.DeviceStageOff, {
        burstId: 1,
      });
      expect(scope.getLastOffAt()).toBeGreaterThan(0);
    });

    it('names the burst that left, and a hold opened after it stands in a new one', async () => {
      const scope = new DeviceStageBurstScope();
      await landNotice(scope);
      const emit = jest.spyOn(appEventBus, 'emit');
      const leftBurstId = stage?.burstId;

      await scope.retireErrorOutcome(seenOnStage());
      expect(emit).toHaveBeenCalledWith(EAppEventBusNames.DeviceStageOff, {
        burstId: leftBurstId,
      });

      const token = await scope.beginExplicit({ connectId: CONNECT_ID });
      expect(scope.getExplicitBurstId(token)).toBeDefined();
      expect(scope.getExplicitBurstId(token)).not.toBe(leftBurstId);
    });

    it('opens a new burst when the ✗ leaves while a begin is reading it', async () => {
      // The hold runs out as the person taps the page's retry: that exit
      // already announced the ✗'s burst, so the retry must not stand in
      // it — on split runtimes the announcement can land after the
      // retry's hold has opened.
      const scope = new DeviceStageBurstScope();
      await landNotice(scope);
      const seen = seenOnStage();
      const leftBurstId = stage?.burstId;
      stageAtom.get.mockImplementationOnce(async () => {
        const read = stage;
        await scope.retireErrorOutcome(seen);
        expect(stage?.step).toBe('off');
        return read;
      });

      const token = await scope.beginExplicit({ connectId: CONNECT_ID });

      expect(stage?.step).toBe('connecting');
      expect(stage?.burstId).not.toBe(leftBurstId);
      expect(scope.getExplicitBurstId(token)).toBe(stage?.burstId);
    });

    it("opens a new burst when the ✗ leaves between a retry's choice and its paint", async () => {
      // set() awaits before it writes, so the ✗'s retire can land after
      // begin chose to rejoin its burst: that off named the burst, and the
      // retry's hold must not stand in it.
      const scope = new DeviceStageBurstScope();
      await landNotice(scope);
      const seen = seenOnStage();
      const leftBurstId = stage?.burstId;
      const emit = jest.spyOn(appEventBus, 'emit');
      stageAtom.set.mockImplementationOnce(async (next) => {
        await scope.retireErrorOutcome(seen);
        expect(stage?.step).toBe('off');
        stage = typeof next === 'function' ? next(stage) : next;
      });

      const token = await scope.beginExplicit({ connectId: CONNECT_ID });

      expect(emit).toHaveBeenCalledWith(EAppEventBusNames.DeviceStageOff, {
        burstId: leftBurstId,
      });
      expect(stage?.step).toBe('connecting');
      expect(stage?.burstId).not.toBe(leftBurstId);
      expect(scope.getExplicitBurstId(token)).toBe(stage?.burstId);
    });

    it('counts an off at its write, before its broadcast reaches the UI', async () => {
      // A wrapper's grace exit is on its way to the UI as a new hold reads
      // the stage it is taking down. The hold is told its id before its
      // opening paint, so it has to see that exit when it chooses.
      const scope = new DeviceStageBurstScope();
      await scope.begin({ connectId: CONNECT_ID });
      await paintOpeningBeat();
      await scope.end();
      expect(stage?.step).toBe('connecting');
      const leftBurstId = stage?.burstId;
      let landOff: (() => void) | undefined;
      let deliverOff: (() => void) | undefined;
      stageAtom.set.mockImplementationOnce(
        (next) =>
          new Promise<void>((resolve) => {
            landOff = () => {
              stage = typeof next === 'function' ? next(stage) : next;
            };
            deliverOff = resolve;
          }),
      );
      await letTheExitRun();
      stageAtom.get.mockImplementationOnce(async () => {
        const read = stage;
        landOff?.();
        return read;
      });

      const token = await scope.beginExplicit({ connectId: CONNECT_ID });
      // Read as deviceStageBeginBurst reads it: right after the hold opens.
      const heldBurstId = scope.getExplicitBurstId(token);
      deliverOff?.();
      await paintOpeningBeat();

      expect(heldBurstId).toBeDefined();
      expect(heldBurstId).not.toBe(leftBurstId);
      expect(stage?.step).toBe('connecting');
      expect(stage?.burstId).toBe(heldBurstId);
    });

    it('replaces the ✗ at once when a new burst begins', async () => {
      const scope = new DeviceStageBurstScope();
      await landNotice(scope);

      await scope.begin({ connectId: CONNECT_ID });

      // No opening defer: a stale ✗ over a retry reads as the retry
      // failing too.
      expect(stage?.step).toBe('connecting');
    });

    it('leaves a retry that already owns the stage alone, and its own failure still lands', async () => {
      const scope = new DeviceStageBurstScope();
      await landNotice(scope);
      const seen = seenOnStage();
      await scope.begin({ connectId: CONNECT_ID });
      const emit = jest.spyOn(appEventBus, 'emit');

      await scope.retireErrorOutcome(seen);

      expect(stage?.step).toBe('connecting');
      expect(emit).not.toHaveBeenCalledWith(
        EAppEventBusNames.DeviceStageOff,
        expect.anything(),
      );
      await scope.end({ error: rejected });
      expect(stage?.step).toBe('error');
    });

    it('leaves a newer ✗ to its own hold', async () => {
      const scope = new DeviceStageBurstScope();
      await landNotice(scope);
      const first = seenOnStage();
      await scope.noteStep('error', {
        connectId: CONNECT_ID,
        errorReason: 'pinInvalid',
      });
      const second = seenOnStage();
      expect(second).not.toEqual(first);

      await scope.retireErrorOutcome(first);
      expect(stage?.errorReason).toBe('pinInvalid');

      await scope.retireErrorOutcome(second);
      expect(stage?.step).toBe('off');
    });

    it('never takes down an ask that lands while the retire is on its way', async () => {
      const scope = new DeviceStageBurstScope();
      await landNotice(scope);
      const seen = seenOnStage();
      stageAtom.set.mockImplementationOnce(async (next) => {
        // The device asks for its PIN between the person's tap (or the
        // timer) and the retire's own write.
        stage = { ...(stage as IDeviceStageState), step: 'pinOnApp' };
        stage = typeof next === 'function' ? next(stage) : next;
      });

      await scope.retireErrorOutcome(seen);

      expect(stage?.step).toBe('pinOnApp');
    });

    it('keeps an explicit hold, so the device can ask again and the holder lands its outcome', async () => {
      const scope = new DeviceStageBurstScope();
      const token = await scope.beginExplicit({ connectId: CONNECT_ID });
      await paintOpeningBeat();
      await scope.noteStep('error', {
        connectId: CONNECT_ID,
        errorReason: 'pinInvalid',
      });

      await scope.retireErrorOutcome(seenOnStage());
      expect(stage?.step).toBe('off');

      await scope.onHardwareUiEvent({
        action: EHardwareUiStateAction.REQUEST_PIN,
        connectId: CONNECT_ID,
      });
      expect(stage?.step).toBe('pinOnApp');
      await scope.endExplicit({
        token,
        doneI18n: { key: ETranslations.global_done },
      });
      expect(stage?.step).toBe('done');
    });

    it('sends an off that never reached the UI again when the person acts on the ✗', async () => {
      const scope = new DeviceStageBurstScope();
      await landNotice(scope);
      const seen = seenOnStage();
      const emit = jest.spyOn(appEventBus, 'emit');
      // The write lands here, then the broadcast to the UI fails: this
      // side reads off while the ✗ stays on the person's screen.
      stageAtom.set.mockImplementationOnce(async (next) => {
        stage = typeof next === 'function' ? next(stage) : next;
        throw new OneKeyLocalError('broadcast failed');
      });

      await scope.retireErrorOutcome(seen);
      expect(stage?.step).toBe('off');
      expect(emit).not.toHaveBeenCalledWith(
        EAppEventBusNames.DeviceStageOff,
        expect.anything(),
      );

      await scope.retireErrorOutcome(seen);
      expect(emit).toHaveBeenCalledWith(EAppEventBusNames.DeviceStageOff, {
        burstId: 1,
      });

      // Delivered now: a later retire has nothing left to send.
      emit.mockClear();
      await scope.retireErrorOutcome(seen);
      expect(emit).not.toHaveBeenCalledWith(
        EAppEventBusNames.DeviceStageOff,
        expect.anything(),
      );
    });
  });
});

describe('createLatestStateFeed', () => {
  const flush = () =>
    new Promise<void>((resolve) => {
      setTimeout(resolve, 0);
    });

  it('runs one read at a time and once more for the triggers that arrived meanwhile', async () => {
    let release: (() => void) | undefined;
    const run = jest.fn(
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
    );
    const feed = createLatestStateFeed(run);

    feed();
    expect(run).toHaveBeenCalledTimes(1);
    // Three atoms fire for one call boundary: one rerun, not three.
    feed();
    feed();
    feed();
    expect(run).toHaveBeenCalledTimes(1);

    release?.();
    await flush();
    expect(run).toHaveBeenCalledTimes(2);

    release?.();
    await flush();
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('keeps feeding after a read that failed', async () => {
    const run = jest
      .fn<Promise<void>, []>()
      .mockRejectedValueOnce(new Error('bridge not ready'))
      .mockResolvedValue(undefined);
    const feed = createLatestStateFeed(run);

    feed();
    await flush();
    feed();
    await flush();
    expect(run).toHaveBeenCalledTimes(2);
  });
});

import type {
  IOneKeyError,
  IOneKeyErrorI18nInfo,
} from '../src/errors/types/errorTypes';

export type IDeviceStageErrorI18n = Pick<
  IOneKeyError<IOneKeyErrorI18nInfo>,
  'key' | 'info'
>;

/**
 * DeviceStage integration-layer vocabulary (OK-59934).
 *
 * Mirrors the step union of
 * `packages/components/src/composite/DeviceStage/type.ts`. Kept in shared so
 * kit-bg (which must not import components) and kit can speak the same
 * vocabulary; the two unions are structurally identical, so values flow into
 * the component prop without casts.
 */
export type IDeviceStageStepValue =
  | 'off'
  | 'connecting'
  | 'enterPin'
  | 'pinOnApp'
  | 'selectWalletType'
  | 'passphraseIntro'
  | 'enterPassphrase'
  | 'passphraseOnApp'
  | 'showQr'
  | 'scanQr'
  | 'confirm'
  | 'genuineCheck'
  | 'authVerifying'
  | 'authSuccess'
  | 'authFailure'
  | 'processing'
  | 'error'
  | 'searching'
  | 'confirmOnDevice'
  | 'openApp'
  | 'unlockDevice'
  | 'done'
  | 'pairingCode'
  | 'deviceNotFound'
  | 'btcHighIndex'
  | 'qrFallback'
  | 'installConfirm'
  | 'installing'
  | 'installBatch';

/** The wallet-creation fork's answer: the selectWalletType step's exit. */
export type IDeviceStageWalletTypeValue = 'standard' | 'hidden';

/** How the person left the stage: the close button or drag, Escape,
 * Android back, or a help exit (native only, where the page it opens
 * lands underneath the stage). */
export type IDeviceStageExitViaValue =
  | 'close'
  | 'escape'
  | 'back'
  | 'troubleshoot'
  | 'support';

/** The transport a burst rides — what the capsule's channel badge reads. */
export type IDeviceStageConnectionTypeValue = 'bluetooth' | 'usb';

/** Why a Keystone request is offered as a QR (the SDK's QrFallbackReason).
 * Every reason but payload-too-large comes from a connected device the
 * wallet cannot use, so the card also offers a retry. */
export type IDeviceStageQrFallbackReasonValue =
  | 'payload-too-large'
  | 'wallet-mismatch'
  | 'device-locked'
  | 'usb-unavailable';

/** Why the device is opening an app, when the app knows: `walletMatch`
 * is a check that the connected Ledger holds this wallet. */
export type IDeviceStageOpenAppReasonValue = 'walletMatch';

export type IDeviceStageErrorReasonValue =
  | 'rejected'
  | 'pinInvalid'
  | 'disconnected'
  | 'busy';

/** What ended the authenticity check, by whose fault the check did not
 * stand. Terminal (the device or its firmware is the problem, Support is
 * the only exit): unofficialDevice, unofficialFirmware, defective. The
 * device stayed on the line but the check still failed (Retry and
 * Support, never a bypass): unknown. The device vanished mid-check
 * (Retry only — nothing to continue with): disconnected. The device did
 * its part and our side could not finish (Retry, or Continue anyway
 * behind a NOTE): network, unavailable. */
export type IDeviceStageAuthFailureReasonValue =
  | 'unofficialDevice'
  | 'unofficialFirmware'
  | 'defective'
  | 'network'
  | 'unknown'
  | 'unavailable'
  | 'disconnected';

/** One row of the authenticity checklist — certificate first, then each
 * firmware component. */
export type IDeviceStageAuthChecklistItem = {
  label: string;
  status: 'pending' | 'loading' | 'ok' | 'failed';
  /** The verified result — serial or version string — shown on ok. */
  value?: string;
  /** Release page for a verified component; the value becomes a link. */
  url?: string;
};

export type IDeviceStageConfirmDetail = {
  label: string;
  value: string;
  highlightEnds?: boolean;
  warning?: boolean;
};

/**
 * The confirm card's payload, registered by the business caller that
 * initiates the hardware call — the SDK's "press the button" event carries
 * no business context, so whoever knows the transaction registers what the
 * person must check against the device. One of the three shapes.
 */
export type IDeviceStageConfirmContent = {
  /** Field rows — transfer address / amount / fee. */
  details?: IDeviceStageConfirmDetail[];
  /** Text block — the signed original of a message signature. */
  message?: string;
  /** One-line sentence for payload-less device actions. */
  description?: string;
  /** Ink the description destructive (wipe device …). */
  descriptionDanger?: boolean;
  /** Place in a run of confirmations (approve-then-swap …). */
  count?: { current: number; total: number };
  /** When the request stops being valid (epoch ms), for one that lasts only
   * so long once signing starts (a Solana blockhash): the confirm capsule
   * counts down to it in place of the device's name. */
  expiresAt?: number;
};

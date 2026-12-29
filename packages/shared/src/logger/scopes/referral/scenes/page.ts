import type { IReferralBindMessageMismatch } from '@onekeyhq/shared/src/referralCode/bindMessageUtils';

import { BaseScene } from '../../../base/baseScene';
import { LogToLocal, LogToServer } from '../../../base/decorators';

export type IReferralLandingBindMethod = 'web_extension' | 'deep_link';

export type IReferralLandingButtonName =
  | 'download_app'
  | 'already_have_wallet'
  | 'bind_invite_code'
  | 'trade_now';

export type IClickReferralLandingButtonParams = {
  referralCode: string;
  landingPage: string;
  buttonName: IReferralLandingButtonName;
  bindMethod?: IReferralLandingBindMethod;
};

export type ICopyReferralCodeParams = {
  referralCode: string;
  landingPage: string;
};

export type IReferralPageOpenParams = {
  referralCode: string;
  landingPage: string;
  pageVariant: string;
};

export type IReferralBindSource =
  | 'onboarding_dialog'
  | 'home_block'
  | 'settings'
  | 'invite_home'
  // The empty Perks breakdown, not the invite home.
  | 'perks_empty'
  // The accept-invite dialog opened from an invite link.
  | 'invite_link';

export type IReferralBindErrorType =
  | 'invalid_format'
  | 'bind_window_expired'
  | 'server_rejected'
  | 'client_error';

export class PageScene extends BaseScene {
  @LogToServer()
  @LogToLocal({ level: 'info' })
  public enterReferralGuide(
    referralCode: string | undefined | null,
    utmSource: string | undefined | null,
  ) {
    return {
      referralCode: referralCode ?? '',
      utmSource: utmSource ?? '',
    };
  }

  @LogToServer()
  @LogToLocal({ level: 'info' })
  public enterReferralGuideFromDeepLink(
    referralCode: string | undefined | null,
    utmSource: string | undefined | null,
  ) {
    return {
      referralCode: referralCode ?? '',
      utmSource: utmSource ?? '',
    };
  }

  @LogToServer()
  @LogToLocal({ level: 'info' })
  public signupOneKeyID() {
    return {};
  }

  @LogToServer()
  @LogToLocal({ level: 'info' })
  public signupOneKeyIDResult(isSuccess: boolean) {
    return { isSuccess };
  }

  @LogToServer()
  @LogToLocal({ level: 'info' })
  public logoutOneKeyIDResult() {
    return {};
  }

  @LogToServer()
  @LogToLocal({ level: 'info' })
  public createReferralCode() {
    return {};
  }

  @LogToServer()
  @LogToLocal({ level: 'info' })
  public copyReferralCode(params?: ICopyReferralCodeParams) {
    return params ?? {};
  }

  @LogToServer()
  @LogToLocal({ level: 'info' })
  public enterReferralDashboard(referralCode: string | undefined | null) {
    return { referralCode };
  }

  @LogToServer()
  @LogToLocal({ level: 'info' })
  public shareReferralLink(
    shareMethod: 'copy' | 'share' | 'save' | 'x' | 'telegram',
  ) {
    return { shareMethod };
  }

  @LogToServer()
  @LogToLocal({ level: 'info' })
  public editReceivingAddress(params: {
    networkId: string;
    editMethod: 'new' | 'edit';
  }) {
    return params;
  }

  /**
   * The user changed whether invite links may show their nickname and avatar.
   * Fires only after the server accepts the new value.
   */
  @LogToServer()
  @LogToLocal({ level: 'info' })
  public toggleInviteProfilePublic(enabled: boolean) {
    return { enabled };
  }

  @LogToServer()
  @LogToLocal({ level: 'info' })
  public referralPageOpen(params: IReferralPageOpenParams) {
    return params;
  }

  @LogToServer()
  @LogToLocal({ level: 'info' })
  public enterFromReferralLink(params: {
    referralCode: string;
    landingPage: string;
    utmSource: string;
  }) {
    return params;
  }

  @LogToServer()
  @LogToLocal({ level: 'info' })
  public clickAcceptInviteButton(params: {
    referralCode: string;
    acceptMethod:
      | 'local_app'
      | 'web_extension'
      | 'web_no_extension'
      | 'web_get_extension';
  }) {
    return params;
  }

  @LogToServer()
  @LogToLocal({ level: 'info' })
  public clickReferralLandingButton(params: IClickReferralLandingButtonParams) {
    return params;
  }

  @LogToServer()
  @LogToLocal({ level: 'info' })
  public referralBindingCompleted(params: {
    referralCode: string;
    networkId: string;
    source?: IReferralBindSource;
  }) {
    return params;
  }

  // How often people move between the invite and Perks tabs, and whether
  // through the tabs or the cross-link at the end of each tab.
  @LogToServer()
  @LogToLocal({ level: 'info' })
  public referralTabSwitched(params: {
    from: string;
    to: string;
    source: 'tabs' | 'cross_link';
  }) {
    return params;
  }

  @LogToServer()
  @LogToLocal({ level: 'info' })
  public inviteHomeShown(params: { hasEarnings: boolean }) {
    return params;
  }

  // One Perks visit, after the page knows which state it is in. `entry` is
  // how this visit was opened; tab switches are also on referralTabSwitched.
  @LogToServer()
  @LogToLocal({ level: 'info' })
  public perksHomeShown(params: {
    status:
      | 'no_wallet'
      | 'no_evm'
      | 'empty'
      | 'has_rewards'
      | 'partial'
      | 'error';
    entry: 'tabs' | 'cross_link' | 'activity_hub' | 'route';
  }) {
    return params;
  }

  // Error rows reload and do not emit this.
  @LogToServer()
  @LogToLocal({ level: 'info' })
  public perksProductOpened(params: { product: 'perps' | 'swap' | 'earn' }) {
    return params;
  }

  // Once per banner per session. Autoplay would otherwise emit on every loop.
  @LogToServer()
  @LogToLocal({ level: 'info' })
  public perksBannerShown(params: { linkId: string }) {
    return params;
  }

  @LogToServer()
  @LogToLocal({ level: 'info' })
  public perksBannerPressed(params: { linkId: string }) {
    return params;
  }

  @LogToServer()
  @LogToLocal({ level: 'info' })
  public perksAddressCopied() {
    return {};
  }

  @LogToServer()
  @LogToLocal({ level: 'info' })
  public referralBindFailed(params: {
    source?: IReferralBindSource;
    errorType: IReferralBindErrorType;
    serverMessageId?: string;
  }) {
    return params;
  }

  // The bind message is not the expected text, so the user is asked to confirm
  // it. The reason is all this may carry: no message, address or code.
  @LogToServer()
  @LogToLocal({ level: 'info' })
  public referralBindMessageMismatch(params: {
    reason: IReferralBindMessageMismatch;
  }) {
    return params;
  }

  @LogToServer()
  @LogToLocal({ level: 'info' })
  public onboardingDialogShown(params: {
    walletId: string;
    walletType: string;
  }) {
    return params;
  }

  @LogToServer()
  @LogToLocal({ level: 'info' })
  public onboardingDialogSkipped(params: {
    walletId: string;
    walletType: string;
  }) {
    return params;
  }

  @LogToServer()
  @LogToLocal({ level: 'info' })
  public onboardingDialogSubmitted(params: {
    walletId: string;
    walletType: string;
    codeLength: number;
    /** True when the submitted code is the one we pre-filled untouched. */
    isAutoFilled?: boolean;
  }) {
    return params;
  }

  /**
   * Fires once per install when the store referrer is resolved. Carries no
   * referrer content — only whether a usable code was present — so campaign
   * strings never reach the analytics payload.
   */
  @LogToServer()
  @LogToLocal({ level: 'info' })
  public installReferralCaptured(params: { source: string; hasCode: boolean }) {
    return params;
  }

  /**
   * The stored invite code was presented to the user. `surface` separates the
   * onboarding dialog, which pre-fills the field outright, from the bind
   * dialog, which only shows it as a hint — their conversion rates are not
   * comparable without it.
   */
  @LogToServer()
  @LogToLocal({ level: 'info' })
  public installReferralOffered(params: {
    surface: 'onboarding_dialog' | 'bind_dialog';
    walletId?: string;
    walletType?: string;
  }) {
    return params;
  }

  /** The user bound the offered code rather than one of their own. */
  @LogToServer()
  @LogToLocal({ level: 'info' })
  public installReferralAccepted(params: {
    surface: 'onboarding_dialog' | 'bind_dialog';
  }) {
    return params;
  }

  @LogToServer()
  @LogToLocal({ level: 'info' })
  public onboardingDialogBindFailed(params: {
    walletId: string;
    walletType: string;
    errorReason: string;
  }) {
    return params;
  }
}

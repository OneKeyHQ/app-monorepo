import type { EPrimeAuthSessionSource } from './primeTypes';
import type { EOAuthSocialLoginProvider } from '../../src/consts/authConsts';

export type IIdentityExitPlanId = string & {
  readonly __identityExitPlanId: 'IIdentityExitPlanId';
};

export type IIdentityExitOAuthHandoff = string & {
  readonly __identityExitOAuthHandoff: 'IIdentityExitOAuthHandoff';
};

export type IKeylessOAuthSessionRollbackHandle = string & {
  readonly __keylessOAuthSessionRollbackHandle: 'IKeylessOAuthSessionRollbackHandle';
};

export type IExplicitLocalOneKeyIdLogoutProjection = {
  authSessionSource?: EPrimeAuthSessionSource;
  oneKeyIdAuthState?: 'loggedIn' | 'loggedOut';
  isLoggedIn: boolean;
  isLoggedInOnServer: boolean;
  onekeyUserId?: string;
};

export type IIdentityExitIntent =
  | {
      type: 'switchEnvironment';
      scene: 'devSettings';
    }
  | {
      type: 'logoutOneKeyId';
      scene: 'profile' | 'referral' | 'devSettings';
    }
  | {
      type: 'switchOneKeyIdAccount';
      scene: 'keylessOnboarding' | 'legacyOAuthBind';
    }
  | {
      type: 'removeKeyless';
      expectedWalletId: string;
      scene: 'accountSelector' | 'oneKeyIdLogin';
    }
  | {
      type: 'switchOAuth';
      expectedWalletId: string;
      nextProvider: EOAuthSocialLoginProvider;
      scene: 'oneKeyIdLogin';
    }
  | {
      type: 'recoverMalformedKeyless';
      expectedWalletId: string;
      scene: 'accountSelector';
      nextProvider?: never;
    }
  | {
      type: 'recoverMalformedKeyless';
      expectedWalletId: string;
      nextProvider: EOAuthSocialLoginProvider;
      scene: 'oneKeyIdLogin' | 'keylessOnboarding';
    };

export type IIdentityExitFlowResult =
  | { status: 'completed' }
  | { status: 'cancelled' }
  | { status: 'blocked'; message: string };

export type IIdentityExitPlan =
  | {
      status: 'completed';
      receipt: Extract<IIdentityExitReceipt, { status: 'completed' }>;
    }
  | {
      status: 'blocked';
      code:
        | 'STATE_UNAVAILABLE'
        | 'STATE_INCONSISTENT'
        | 'KEYLESS_DATA_MALFORMED'
        | 'INTENT_NOT_APPLICABLE';
      message: string;
    }
  | {
      status: 'ready';
      planId: IIdentityExitPlanId;
      expiresAt: number;
      presentation:
        | { type: 'oneKeyIdOnly' }
        | { type: 'switchEnvironment' }
        | {
            type: 'keylessOnly';
            currentProvider: EOAuthSocialLoginProvider;
          }
        | {
            type: 'linkedOneKeyIdAndKeyless';
            currentProvider: EOAuthSocialLoginProvider;
          }
        | {
            type: 'switchOAuthProvider';
            currentProvider: EOAuthSocialLoginProvider;
            nextProvider: EOAuthSocialLoginProvider;
            effect: 'keylessOnly' | 'linkedOneKeyIdAndKeyless';
          }
        | {
            type: 'recoverMalformedKeyless';
            nextProvider?: EOAuthSocialLoginProvider;
            oneKeyIdWillBeLoggedOut: boolean;
          };
      confirmation:
        | { type: 'normal' }
        | {
            type: 'keylessRemovalAcknowledgement';
            // Only an explicit true authorizes irreversible removal.
            expectedKeylessRetired?: boolean;
          };
    };

export type IExecuteIdentityExitParams = {
  planId: IIdentityExitPlanId;
  acknowledgement?: 'oneKeyIdLogout' | 'keylessWalletRemoval';
};

export type IStartIndependentOneKeyIdOAuth = {
  provider: EOAuthSocialLoginProvider;
  handoff: IIdentityExitOAuthHandoff;
  expiresAt: number;
};

export type IIdentityExitReceipt =
  | {
      status: 'completed';
      oneKeyIdLoggedOut: boolean;
      removedWalletId?: string;
      startIndependentOneKeyIdOAuth?: IStartIndependentOneKeyIdOAuth;
    }
  | {
      status: 'cancelled';
    }
  | {
      status: 'blocked';
      code: 'STATE_CHANGED';
      reason?: 'keylessRecoveryRetired';
      message: string;
    };

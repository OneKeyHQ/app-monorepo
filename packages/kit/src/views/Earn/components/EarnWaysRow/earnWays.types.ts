import type { IKeyOfIcons } from '@onekeyhq/components';
import type { IToken } from '@onekeyhq/shared/types/token';

/** What is short: the coin that pays the fee, or the amount's token. */
export type IEarnWayPurpose = 'fee' | 'balance';

export type IEarnWayKind =
  | 'bridge'
  | 'swap'
  | 'card'
  | 'receive'
  /** The desktop's one way in: the Receive window (OK-70234) */
  | 'topUp';

/** The token the form needs more of, and where the account needs it. */
export type IEarnWayNeed = {
  token: IToken;
  networkId: string;
  /** The account that has to hold it: the fee payer, or the paying account. */
  accountId: string;
  walletId: string;
  indexedAccountId?: string;
  /** What is missing, in display units; '0' while nothing is. */
  amount: string;
  /**
   * The coin itself is missing, in no set amount (the Earn guide with nothing
   * to pay with, D124; on the desktop a balance of zero before an amount is
   * typed): short until the account holds some, its labels naming no amount
   */
  open?: boolean;
  /** What the account holds there now, in display units, when known. */
  held?: string;
  /** One unit's price in USD; weighs another held coin against the need. */
  priceUsd?: string;
  /**
   * One unit's price in the user's currency, from a form with none in USD: the
   * top-up's swap reads it where `priceUsd` is missing
   */
  price?: string;
};

/** A balance the wallet holds elsewhere. An IEarnRouterPayToken fits as is. */
export type IEarnWaySource = {
  key: string;
  token: IToken;
  networkId: string;
  accountId?: string;
  /** The balance, in display units. */
  amount: string;
  /** One unit's price in USD; missing or '0' when unknown. */
  priceUsd?: string;
};

export type IEarnWay = {
  /** 'card', 'receive', 'topUp', or the kind and the source's key. */
  key: string;
  kind: IEarnWayKind;
  /** The held balance a bridge or swap spends; none where Swap picks it. */
  source?: IEarnWaySource;
  /** How much of the source to send, in display units, margin included. */
  fromAmount?: string;
};

export type IEarnWaysPhase =
  | 'idle'
  /** A bridge or swap runs: the row is locked and the button waits. */
  | 'funding'
  /** Card, Another wallet or the Receive window was opened; balances are polled, nothing locks. */
  | 'watching'
  /** The balance landed: the button says so, briefly. */
  | 'added';

/** A bridge or swap the row started and waits for. */
export type IEarnWaysFunding = {
  kind: IEarnWayKind;
  /** The held balance it spends */
  source: IEarnWaySource;
  /** The quote's wait, once Swap history lists the order */
  estimatedSeconds?: number;
};

export type IEarnWaysButton = {
  label: string;
  loading: boolean;
  disabled: boolean;
  icon?: IKeyOfIcons;
};

export type IEarnWaysState = {
  need: IEarnWayNeed | undefined;
  purpose: IEarnWayPurpose;
  /** Ways that can cover the need, in the row's order; held still while a bridge or swap runs. */
  ways: IEarnWay[];
  picked: IEarnWay | undefined;
  pick: (key: string) => void;
  phase: IEarnWaysPhase;
  locked: boolean;
  /**
   * While a bridge or swap from a held balance runs; the fee row shows it
   * (EarnWaysFundingValue).
   */
  funding: IEarnWaysFunding | undefined;
  /** The row has ways to show; never where the button opens the Receive window. */
  visible: boolean;
  /** The form's button belongs to the ways: show `button` and call run(). */
  active: boolean;
  button: IEarnWaysButton | undefined;
  /** Runs the picked way. */
  run: () => Promise<void>;
  /**
   * Nothing held covers the need: the two ways in from outside stand as the
   * form's two buttons, Buy the main one and Receive this one, and the row
   * shows neither (12-10)
   */
  secondary?: { key: string; label: string };
  /** Buy and Receive alone stand as the form's buttons: no row to pick in */
  buttonsOnly?: boolean;
  /** Runs a way by its key */
  runWay?: (key: string) => Promise<void>;
  /**
   * What the last whole payment brought (12-10): how much the need's balance
   * grew by once its order was over
   */
  landed?: string;
  /** Positive output of the matched, successful payment, before the balance cap. */
  landedOrderAmount?: string;
  /** Network names by id, for the row's labels. */
  networkNames: Record<string, string>;
};

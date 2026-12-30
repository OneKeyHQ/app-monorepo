import BigNumber from 'bignumber.js';

import type { IKeyOfIcons } from '@onekeyhq/components';
import type {
  ITransferInfo,
  ITransferPayload,
} from '@onekeyhq/kit-bg/src/vaults/types';
import { normalizeTokenContractAddress } from '@onekeyhq/shared/src/utils/tokenAddressUtils';
import {
  EParseTxComponentRole,
  EParseTxComponentType,
  ETransferDirection,
} from '@onekeyhq/shared/types/signatureConfirm';
import type {
  IDisplayComponent,
  IDisplayComponentAddress,
  IDisplayComponentApprove,
  IDisplayComponentDateTime,
  IDisplayComponentInternalAssets,
  IDisplayComponentNFT,
  IDisplayComponentToken,
  ISignatureConfirmDisplay,
} from '@onekeyhq/shared/types/signatureConfirm';
import type { IToken } from '@onekeyhq/shared/types/token';
import { EApproveType } from '@onekeyhq/shared/types/tx';

import {
  parseSafeExecCall,
  readSafeAddress,
  readSafeUint,
} from '../utils/safeTransaction';

import type { ISafeCall } from '../utils/safeTransaction';

export type ISignatureConfirmPageKind = 'transaction' | 'message';

export type ISignatureConfirmPageTitleKey =
  | 'send'
  | 'swap'
  | 'stake'
  | 'approval'
  | 'revoke'
  | 'order'
  | 'deployContract'
  | 'multisigSignature'
  | 'submitMultisigTransaction'
  | 'transferOwnership'
  | 'contractInteraction'
  | 'signMessage'
  | 'signatureRequest'
  | 'speedUp'
  | 'cancelTransaction';

export type ISignatureConfirmPageTitle =
  | { source: 'client'; key: ISignatureConfirmPageTitleKey }
  | { source: 'server'; text: string };

export type ISignatureConfirmPageAsset =
  | IDisplayComponentToken
  | IDisplayComponentNFT
  | IDisplayComponentInternalAssets;

// A tag is grey but for what SignGuard found: red for a malicious address, amber for the one the server names as the
// reason the request needs a look (a suspicious recipient).
export type ISignatureConfirmPageTag = {
  text: string;
  tone: 'risk' | 'caution' | 'neutral';
  // The server's mark for what the address is (a contract's), before its name as today's page shows it.
  icon?: IKeyOfIcons;
};

export type ISignatureConfirmPageHero =
  | {
      kind: 'asset';
      asset: ISignatureConfirmPageAsset;
      // What comes back of what the request sends away: the simulation shows less of the asset leaving than is signed.
      refund?: string;
    }
  | {
      kind: 'orderSide';
      side: 'sell' | 'buyAtLeast';
      asset: ISignatureConfirmPageAsset;
      // What an order buys, paid out to an address that isn't the one signing (S7.4).
      paidTo?: string;
    }
  | { kind: 'approval'; approval: IDisplayComponentApprove }
  | { kind: 'approvalNft'; asset: IDisplayComponentNFT }
  | { kind: 'collection'; name: string; revoke: boolean }
  | { kind: 'revoked'; asset: ISignatureConfirmPageAsset }
  // The pending send a cancel stops (T5.10).
  | { kind: 'cancelled'; asset: ISignatureConfirmPageAsset; to: string }
  | {
      kind: 'account';
      role: 'multisig' | 'newOwner';
      address: string;
      tags: ISignatureConfirmPageTag[];
      isNavigable?: boolean;
    }
  | { kind: 'text'; value: string }
  | { kind: 'message' }
  | { kind: 'unreadable' };

// The lead as the page draws it: several approvals of an unlimited amount can share one line.
export type ISignatureConfirmPageLeadLine =
  | ISignatureConfirmPageHero
  | { kind: 'approvalGroup'; approvals: IDisplayComponentApprove[] };

export type ISignatureConfirmPageAddressRole =
  | 'recipient'
  | 'spender'
  | 'revokeFrom'
  | 'contract'
  | 'counterparty';

export type ISignatureConfirmPageTimeRole =
  | 'signatureDeadline'
  | 'approvalExpiry'
  | 'orderExpiry'
  | 'other';

export type ISignatureConfirmPageRow =
  | { kind: 'network'; networkId: string }
  | { kind: 'fee' }
  | { kind: 'rent'; amount: string; symbol: string }
  // The coin the wallet's own token send attaches to pay the token's contracts, which return what they don't use.
  | { kind: 'refundableFee'; amount: string; symbol: string }
  | { kind: 'from' }
  | {
      kind: 'address';
      role: ISignatureConfirmPageAddressRole;
      // The server's label; empty for an address the app adds itself.
      label: string;
      address: string;
      // The network the address is on when it isn't the one the request is signed on: where a bridge is received.
      networkId?: string;
      tags: ISignatureConfirmPageTag[];
      // It can be looked up in the explorer: where the server says so, and for an address the app adds itself.
      isNavigable?: boolean;
    }
  | {
      kind: 'time';
      role: ISignatureConfirmPageTimeRole;
      label: string;
      value: number;
      format: string;
    }
  | { kind: 'tokenId'; value: string }
  | { kind: 'operation'; label: string; value: string }
  // What a multisig sends of the network's own coin, in its smallest unit (T5.12).
  | { kind: 'nativeValue'; value: string }
  // How the transaction is sent: through a relay that keeps it from being front-run (MEV protection, T2.5).
  | { kind: 'mev' }
  | { kind: 'data' }
  // The nonce alone, for a request whose data isn't worth a look.
  | { kind: 'nonce' }
  | { kind: 'message' };

export type ISignatureConfirmPageRecipient = {
  label: string;
  address: string;
  tags: ISignatureConfirmPageTag[];
  isNavigable?: boolean;
  asset?: ISignatureConfirmPageAsset;
};

// One of several transactions signed together: what it does, what it moves, and its own rows (who gets it, the contract
// it calls) and details; the network, the fee and the account are the page's.
export type ISignatureConfirmPageSection = {
  title: ISignatureConfirmPageTitle;
  hero: ISignatureConfirmPageHero[];
  rows: ISignatureConfirmPageRow[];
  more: ISignatureConfirmPageRow[];
};

export type ISignatureConfirmPageModel = {
  title: ISignatureConfirmPageTitle;
  hero: ISignatureConfirmPageHero[];
  rows: ISignatureConfirmPageRow[];
  // A bulk send's addresses, each with what it gets.
  recipients: ISignatureConfirmPageRecipient[];
  // Show more.
  more: ISignatureConfirmPageRow[];
  // Several transactions signed together, in the order they run: each one's lead and own rows under its number and
  // what it does. The page's rows and Show more then hold only what is once for them all.
  sections?: ISignatureConfirmPageSection[];
};

export type ISignatureConfirmPageInput = {
  kind: ISignatureConfirmPageKind;
  display: ISignatureConfirmDisplay | null | undefined;
  // The server's type for the request: send, swap, approveToken, permit, order, …; unknown when it can't name the call.
  parseType?: string;
  isLocalParsed?: boolean;
  networkId: string;
  accountAddress: string;
  // The site that sent the request; none for the wallet's own sends and revokes.
  origin?: string;
  // Transaction only: the address it calls (encodedTx.to).
  toAddress?: string;
  // Transaction only: what it calls it with (an EVM encodedTx.data).
  callData?: string;
  // Message only.
  typedData?: {
    domain?: { verifyingContract?: string };
    primaryType?: string;
    message?: unknown;
  };
  messageFormat?: 'text' | 'hex' | 'typedData';
  // Message only: the page's text is part of what the signature covers (Aptos signs a full message around the site's
  // words), so the rest is a row away.
  isMessageInPart?: boolean;
  // A transaction that opens the recipient's token account: the rent it costs as the chain charges it, in the network's
  // coin.
  accountRent?: { amount: string; symbol: string };
  // Transaction only: the custom nonce setting is on and this request's nonce can change.
  isNonceEditable?: boolean;
  // Transaction only: the network shows the transaction's raw data (Data ›).
  hasTxData?: boolean;
  // Transaction only: it goes out through the relay that protects it from MEV.
  hasMevProtection?: boolean;
  // The account signs on a device (a hardware or QR wallet) whose screen is checked against the page: nothing it may ask
  // to check is folded under Show more (S6.1).
  isDeviceSigned?: boolean;
  // Transaction only: an EVM call's own value as a line of the network's coin (buildTxValueLine). The coin leaving is
  // never shown as less: a call the server can't read that pays a contract leads with it (T2.11), and a Pay line read
  // short or blank gives way to it.
  txValue?: IDisplayComponentToken;
};

const TRANSACTION_TITLES: Record<string, ISignatureConfirmPageTitleKey> = {
  send: 'send',
  batchTransfer: 'send',
  swap: 'swap',
  stake: 'stake',
  approveToken: 'approval',
  revokeApproval: 'revoke',
  deployContract: 'deployContract',
  pushMultiSignature: 'submitMultisigTransaction',
  transferOwnership: 'transferOwnership',
  unknown: 'contractInteraction',
};

const MESSAGE_TITLES: Record<string, ISignatureConfirmPageTitleKey> = {
  permit: 'approval',
  // A Permit for nothing, which the server reads as a revoke.
  revokeApproval: 'revoke',
  order: 'order',
  multiSignature: 'multisigSignature',
};

const COUNTERPARTY_ROLES: Record<
  string,
  Exclude<ISignatureConfirmPageAddressRole, 'contract'>
> = {
  send: 'recipient',
  batchTransfer: 'recipient',
  approveToken: 'spender',
  permit: 'spender',
  revokeApproval: 'revokeFrom',
};

// Address roles the server may send: only the swap's receiver today; the others were agreed with the backend on 11-03.
const SERVER_ADDRESS_ROLES = new Set([
  'account',
  'recipient',
  'spender',
  'revokeFrom',
  'contract',
  'multisig',
  'newOwner',
]);

const SERVER_TIME_ROLES = new Set<string>([
  'signatureDeadline',
  'approvalExpiry',
  'orderExpiry',
]);

// Typed-data fields a parsed time can come from, by name.
const TIME_FIELDS: Record<string, ISignatureConfirmPageTimeRole> = {
  sigDeadline: 'signatureDeadline',
  deadline: 'signatureDeadline',
  expiration: 'approvalExpiry',
  validTo: 'orderExpiry',
  endTime: 'orderExpiry',
  expiry: 'orderExpiry',
};

const EVM_ADDRESS = /^0x[\da-f]{40}$/i;

// A SafeTx value as signed: what EIP-712 reads (hex or decimal, however padded), written as the page writes it. One it
// can't read keeps its own text, so a row never goes missing for how it is written.
function readSafeTxValue(value: unknown): string | undefined {
  if (value === undefined || value === null || value === '') {
    return undefined;
  }
  return readSafeUint(value)?.toFixed() ?? String(value);
}

// A Safe transaction the multisig account is asked to sign: the address it calls and the coin it sends, read from the
// signed message itself because the server describes neither. Anything that doesn't look like a SafeTx is left out.
function getSafeTx(input: ISignatureConfirmPageInput): ISafeCall | undefined {
  const { typedData } = input;
  if (
    typedData?.primaryType !== 'SafeTx' ||
    !typedData.message ||
    typeof typedData.message !== 'object'
  ) {
    return undefined;
  }
  const { to, value } = typedData.message as Record<string, unknown>;
  const amount = readSafeTxValue(value);
  let address: string | undefined;
  if (typeof to === 'string' && EVM_ADDRESS.test(to)) {
    // Written as the site wrote it, its checksum case kept.
    address = to;
  } else if (to !== undefined && to !== null && to !== '') {
    address = readSafeAddress(to) ?? String(to);
  }
  return {
    to: address,
    value: amount && new BigNumber(amount).isZero() ? undefined : amount,
  };
}

type IAddressPlace =
  | { place: 'drop' }
  | { place: 'hero'; role: 'multisig' | 'newOwner' }
  | {
      place: 'rows';
      role: Exclude<ISignatureConfirmPageAddressRole, 'contract'>;
    }
  | { place: 'contract' };

export function isSameAddress(a: string | undefined, b: string | undefined) {
  if (!a || !b) {
    return false;
  }
  // Hex addresses differ only in checksum case; base58 and other encodings are case-sensitive.
  return /^0x[0-9a-f]+$/i.test(a)
    ? a.toLowerCase() === b.toLowerCase()
    : a === b;
}

function toTags(
  component: IDisplayComponentAddress,
): ISignatureConfirmPageTag[] {
  return (component.tags ?? [])
    .filter((tag) => Boolean(tag.value))
    .map((tag) => {
      let tone: ISignatureConfirmPageTag['tone'] = 'neutral';
      if (tag.displayType === 'critical') {
        tone = 'risk';
      } else if (tag.isRiskReason) {
        tone = 'caution';
      }
      return {
        text: tag.value,
        tone,
        ...(tag.icon ? { icon: tag.icon } : null),
      };
    });
}

// An address the server flags, red or amber, is never folded under Show more.
export function isFlaggedAddress({
  tags,
}: {
  tags: ISignatureConfirmPageTag[];
}) {
  return tags.some(({ tone }) => tone !== 'neutral');
}

// The tags a reading gives one address ("Sent before", a name), for a page that shows the address without the rest of
// the reading (D4).
export function findAddressTags({
  components,
  address,
}: {
  components: IDisplayComponent[] | undefined;
  address: string;
}): ISignatureConfirmPageTag[] {
  const component = components?.find(
    (item): item is IDisplayComponentAddress =>
      item.type === EParseTxComponentType.Address &&
      isSameAddress(item.address, address),
  );
  return component ? toTags(component) : [];
}

function getTitle(
  input: ISignatureConfirmPageInput,
): ISignatureConfirmPageTitle {
  const { kind, display, parseType, isLocalParsed } = input;
  if (kind === 'message') {
    const key = display && parseType ? MESSAGE_TITLES[parseType] : undefined;
    if (key) {
      return { source: 'client', key };
    }
    // Any other message is named by whether it reads: text and typed data are a message to sign, bytes are not.
    return {
      source: 'client',
      key:
        input.messageFormat === 'text' || input.messageFormat === 'typedData'
          ? 'signMessage'
          : 'signatureRequest',
    };
  }
  if (!display) {
    return { source: 'client', key: 'contractInteraction' };
  }
  // A display the app built itself already carries the title of what it decoded.
  if (!isLocalParsed && parseType) {
    const key = TRANSACTION_TITLES[parseType];
    if (key) {
      return { source: 'client', key };
    }
  }
  return display.title
    ? { source: 'server', text: display.title }
    : { source: 'client', key: 'contractInteraction' };
}

function placeAddress(
  component: IDisplayComponentAddress,
  input: ISignatureConfirmPageInput,
  isAccount: boolean,
): IAddressPlace {
  const role = component.role as string | undefined;
  if (role === EParseTxComponentRole.SwapReceiver) {
    return isSameAddress(component.address, input.accountAddress)
      ? { place: 'drop' }
      : { place: 'rows', role: 'recipient' };
  }
  if (role && SERVER_ADDRESS_ROLES.has(role)) {
    if (role === 'account') return { place: 'drop' };
    if (role === 'contract') return { place: 'contract' };
    if (role === 'multisig' || role === 'newOwner') {
      return { place: 'hero', role };
    }
    return {
      place: 'rows',
      role: role as Exclude<ISignatureConfirmPageAddressRole, 'contract'>,
    };
  }
  // Without a role, an address is placed by what the app knows: the account signing, the contract called, the request's type.
  if (isAccount) {
    return { place: 'drop' };
  }
  const { parseType } = input;
  if (parseType === 'multiSignature' || parseType === 'pushMultiSignature') {
    return { place: 'hero', role: 'multisig' };
  }
  if (parseType === 'transferOwnership') {
    return { place: 'hero', role: 'newOwner' };
  }
  const target =
    input.kind === 'transaction'
      ? input.toAddress
      : input.typedData?.domain?.verifyingContract;
  // A plain send calls its recipient, so there the address it calls is not a contract.
  if (parseType !== 'send' && isSameAddress(component.address, target)) {
    return { place: 'contract' };
  }
  return {
    place: 'rows',
    role: COUNTERPARTY_ROLES[parseType ?? ''] ?? 'counterparty',
  };
}

function findFieldByValue(
  value: unknown,
  target: string,
  key?: string,
): string | undefined {
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findFieldByValue(item, target, key);
      if (found) return found;
    }
    return undefined;
  }
  if (value && typeof value === 'object') {
    for (const [childKey, child] of Object.entries(value)) {
      const found = findFieldByValue(child, target, childKey);
      if (found) return found;
    }
    return undefined;
  }
  return key !== undefined && String(value) === target ? key : undefined;
}

function getTimeRole(
  component: IDisplayComponentDateTime,
  input: ISignatureConfirmPageInput,
): ISignatureConfirmPageTimeRole {
  const role = (component as { role?: string }).role;
  if (role && SERVER_TIME_ROLES.has(role)) {
    return role as ISignatureConfirmPageTimeRole;
  }
  // A signature's two times differ only in their labels' wording, so match the value to the field it came from.
  const field = findFieldByValue(
    input.typedData?.message,
    String(component.value),
  );
  return (field && TIME_FIELDS[field]) || 'other';
}

function getAssets(component: IDisplayComponent): ISignatureConfirmPageAsset[] {
  switch (component.type) {
    case EParseTxComponentType.Token:
    case EParseTxComponentType.NFT:
    case EParseTxComponentType.InternalAssets:
      return [component];
    case EParseTxComponentType.Assets:
    case EParseTxComponentType.Simulation:
      return component.assets;
    default:
      return [];
  }
}

// What adds up with what: the same coin on the same network. NFTs don't add up.
function getCoinKey(asset: ISignatureConfirmPageAsset) {
  if (asset.type === EParseTxComponentType.Token) {
    return `${asset.networkId}:${asset.token.info.address}:${asset.token.info.symbol}`;
  }
  if (asset.type === EParseTxComponentType.InternalAssets && !asset.isNFT) {
    return `${asset.networkId ?? ''}:${asset.symbol}`;
  }
  return undefined;
}

// Which asset a line moves: a token by its network and address, the network's coin by no address (a server line marks it
// native or leaves the mark out, as the TON service takes it), an NFT by its item. A line the app read itself names one where its decoder read it from the request; one that names none
// stands for no other. Never by symbol: a token can be named after the coin.
function getAssetIdentity(
  asset: ISignatureConfirmPageAsset,
  networkId: string,
) {
  const network = asset.networkId ?? networkId;
  const tokenIdentity = (address: string) =>
    `token:${network}:${
      normalizeTokenContractAddress({
        networkId: network,
        contractAddress: address,
      }) ?? ''
    }`;
  switch (asset.type) {
    case EParseTxComponentType.Token: {
      const { address, isNative } = asset.token.info;
      return !address && isNative !== false
        ? `coin:${network}`
        : tokenIdentity(address);
    }
    case EParseTxComponentType.NFT:
      return `nft:${network}:${asset.nft.collectionAddress.toLowerCase()}:${asset.nft.itemId}`;
    default:
      if (asset.isNFT) {
        return undefined;
      }
      if (asset.isNative && !asset.tokenIdOnNetwork) {
        return `coin:${network}`;
      }
      return asset.tokenIdOnNetwork
        ? tokenIdentity(asset.tokenIdOnNetwork)
        : undefined;
  }
}

// What comes back is said only when it is at least this share of what is signed, so a dust refund adds no line.
const REFUND_SHOWN_SHARE = 0.05;

function withAmount(
  asset: ISignatureConfirmPageAsset,
  amount: BigNumber,
): ISignatureConfirmPageAsset {
  switch (asset.type) {
    case EParseTxComponentType.NFT:
      return { ...asset, amount: amount.toFixed() };
    case EParseTxComponentType.Token:
      return {
        ...asset,
        amountParsed: amount.toFixed(),
        amount: amount.shiftedBy(asset.token.info.decimals).toFixed(0),
      };
    default:
      return { ...asset, amountParsed: amount.toFixed() };
  }
}

function addCoinAmount(
  total: ISignatureConfirmPageAsset,
  asset: ISignatureConfirmPageAsset,
): ISignatureConfirmPageAsset {
  if (
    total.type === EParseTxComponentType.NFT ||
    asset.type === EParseTxComponentType.NFT
  ) {
    return total;
  }
  const isRaw = (value: string) => /^\d+$/.test(value);
  return {
    ...total,
    amountParsed: new BigNumber(total.amountParsed)
      .plus(asset.amountParsed)
      .toFixed(),
    amount:
      isRaw(total.amount) && isRaw(asset.amount)
        ? new BigNumber(total.amount).plus(asset.amount).toFixed()
        : total.amount,
  };
}

function getAmountParsed(asset: ISignatureConfirmPageAsset) {
  return asset.type === EParseTxComponentType.NFT
    ? asset.amount
    : asset.amountParsed;
}

// An EVM call's own value as a line of the network's coin: the least of the coin the page says leaves (the page model).
export function buildTxValueLine({
  value,
  nativeToken,
  networkId,
}: {
  value: string | undefined;
  nativeToken: IDisplayComponentToken['token'] | undefined;
  networkId: string;
}): IDisplayComponentToken | undefined {
  const amount = new BigNumber(value ?? Number.NaN);
  if (!nativeToken || !amount.gt(0)) {
    return undefined;
  }
  return {
    type: EParseTxComponentType.Token,
    label: '',
    token: nativeToken,
    amount: amount.toFixed(),
    amountParsed: amount.shiftedBy(-nativeToken.info.decimals).toFixed(),
    networkId,
    showNetwork: false,
    transferDirection: ETransferDirection.Out,
  };
}

function isRefundableFee(
  component: IDisplayComponent,
): component is IDisplayComponentInternalAssets {
  return (
    component.type === EParseTxComponentType.InternalAssets &&
    Boolean(component.isRefundableFee) &&
    component.transferDirection === ETransferDirection.Out
  );
}

// The wallet's own token send can attach some of the network's coin to pay the token's contracts, which return what they
// don't use (a TON Jetton send attaches it to the sender's own Jetton wallet). The app reads it as a second amount sent
// to a second address, which would lay a send to one address out as a send to several. It is a row under the network
// fee instead, and the address paid nothing else is left out unless the server flags it. A site's request keeps both as
// they are read: there the site picks the amount.
function takeRefundableFees(
  input: ISignatureConfirmPageInput,
  components: IDisplayComponent[],
): { components: IDisplayComponent[]; fees: ISignatureConfirmPageRow[] } {
  const fees =
    input.kind === 'transaction' &&
    !input.origin &&
    input.isLocalParsed &&
    input.parseType === 'send'
      ? components.filter(isRefundableFee)
      : [];
  const rest = components.filter(
    (component) =>
      !isRefundableFee(component) &&
      !(
        component.type === EParseTxComponentType.Address &&
        component.role === EParseTxComponentRole.RefundableFee &&
        !isFlaggedAddress({ tags: toTags(component) })
      ),
  );
  // It is the fee of what the send moves: with nothing else leaving, it stays the amount sent.
  const hasOtherOutflow = rest.some(
    (component) =>
      component.type === EParseTxComponentType.InternalAssets &&
      component.transferDirection === ETransferDirection.Out,
  );
  if (!fees.length || !hasOtherOutflow) {
    return { components, fees: [] };
  }
  const totals = new Map<string, BigNumber>();
  for (const fee of fees) {
    totals.set(
      fee.symbol,
      (totals.get(fee.symbol) ?? new BigNumber(0)).plus(fee.amountParsed),
    );
  }
  return {
    components: rest,
    fees: Array.from(totals, ([symbol, amount]) => ({
      kind: 'refundableFee' as const,
      amount: amount.toFixed(),
      symbol,
    })),
  };
}

export function buildSignatureConfirmPageModel(
  input: ISignatureConfirmPageInput,
): ISignatureConfirmPageModel {
  const { kind, display, parseType } = input;
  const { components, fees: refundableFees } = takeRefundableFees(
    input,
    display?.components ?? [],
  );
  const isTransaction = kind === 'transaction';
  const isDescribedSignature =
    !isTransaction &&
    (parseType === 'permit' ||
      parseType === 'revokeApproval' ||
      parseType === 'order' ||
      parseType === 'multiSignature');
  const hasSimulation = components.some(
    (component) =>
      component.type === EParseTxComponentType.Simulation &&
      component.assets.length > 0,
  );
  const isBulkSend = parseType === 'batchTransfer';
  // A send the app read itself to more than one address (a UTXO send to several, which the server doesn't read) lists
  // every amount, then every address, each in its send's order. It reads as a bulk send: each amount by the address it
  // goes to, their total above them.
  const localSendAmounts =
    input.isLocalParsed && parseType === 'send'
      ? components.filter(
          (component): component is IDisplayComponentInternalAssets =>
            component.type === EParseTxComponentType.InternalAssets &&
            component.transferDirection === ETransferDirection.Out &&
            !component.isNFT,
        )
      : [];
  const localRecipientCount = localSendAmounts.length
    ? components.filter(
        (component) =>
          component.type === EParseTxComponentType.Address &&
          component.role !== EParseTxComponentRole.Account &&
          !isSameAddress(component.address, input.accountAddress),
      ).length
    : 0;
  // Something coming back means it isn't a send to several: a Bitcoin signature that commits each input only to its own
  // payout (SIGHASH_SINGLE) gives up inputs and names where each payout lands, and those payouts lead as received.
  const hasLocalInflow = components.some(
    (component) =>
      component.type === EParseTxComponentType.InternalAssets &&
      component.transferDirection === ETransferDirection.In,
  );
  const isLocalMultiSend =
    !hasLocalInflow &&
    localSendAmounts.length > 1 &&
    localRecipientCount === localSendAmounts.length;
  let localRecipientIndex = 0;

  // Beside a simulation the top says each asset once. What leaves is drawn as the simulation draws it, at the larger of
  // what the request signs away and what the simulation shows leaving, so the page never shows less than is signed;
  // what comes back of the rest is said under it. A blank simulated amount never stands in for a signed one.
  const outflowIdentity = (asset: ISignatureConfirmPageAsset) =>
    asset.transferDirection === ETransferDirection.Out
      ? getAssetIdentity(asset, input.networkId)
      : undefined;
  // The request's own lines that would lead: not a revoke's, an NFT approval's, an order's, or a send to several.
  const isLeadAsset = (asset: ISignatureConfirmPageAsset) =>
    parseType !== 'revokeApproval' &&
    !(
      parseType === 'approveToken' && asset.type === EParseTxComponentType.NFT
    ) &&
    !(!isTransaction && parseType === 'order') &&
    !isBulkSend &&
    !isLocalMultiSend;
  // What the request's own lines name leaving, and what it signs away: the same, but the coin at least the call's value.
  const requestOutflows = new Map<string, BigNumber>();
  const simulatedOutflows = new Map<string, BigNumber>();
  const addOutflow = (
    totals: Map<string, BigNumber>,
    identity: string,
    amount: BigNumber,
  ) =>
    totals.set(
      identity,
      (totals.get(identity) ?? new BigNumber(0)).plus(amount),
    );
  for (const component of components) {
    const isSimulation = component.type === EParseTxComponentType.Simulation;
    for (const asset of getAssets(component)) {
      const identity = outflowIdentity(asset);
      const amount = new BigNumber(getAmountParsed(asset)).abs();
      if (identity && isSimulation) {
        if (hasSimulation) {
          addOutflow(simulatedOutflows, identity, amount);
        }
      } else if (identity && isLeadAsset(asset) && amount.isFinite()) {
        addOutflow(requestOutflows, identity, amount);
      }
    }
  }
  const signedOutflows = new Map(requestOutflows);
  const txValueIdentity = input.txValue
    ? outflowIdentity(input.txValue)
    : undefined;
  const txValueAmount = new BigNumber(input.txValue?.amountParsed ?? 0);
  if (txValueIdentity) {
    signedOutflows.set(
      txValueIdentity,
      BigNumber.max(requestOutflows.get(txValueIdentity) ?? 0, txValueAmount),
    );
  }
  // A request line leaving an asset the simulation shows leaving is drawn in the simulation's line.
  const isDrawnBySimulation = (asset: ISignatureConfirmPageAsset) => {
    const identity = outflowIdentity(asset);
    return Boolean(identity && simulatedOutflows.has(identity));
  };
  // Where no simulation line of the coin draws it, the call's own value leads in place of request lines naming less of the
  // coin leaving, or none.
  const isTxValueLeading = Boolean(
    input.txValue &&
    txValueIdentity &&
    !isDrawnBySimulation(input.txValue) &&
    (requestOutflows.get(txValueIdentity) ?? new BigNumber(0)).isLessThan(
      txValueAmount,
    ),
  );
  const drawnOutflows = new Set<string>();
  const simulationLine = (
    asset: ISignatureConfirmPageAsset,
  ): ISignatureConfirmPageHero | undefined => {
    const identity = outflowIdentity(asset);
    const signed = identity ? signedOutflows.get(identity) : undefined;
    const simulated = identity
      ? (simulatedOutflows.get(identity) ?? new BigNumber(Number.NaN))
      : new BigNumber(Number.NaN);
    const isRead = simulated.isFinite();
    // Lines of an asset that can't be added up (one is blank) and that nothing signed stands beside keep their own.
    if (!identity || (!signed && !isRead)) {
      return { kind: 'asset', asset };
    }
    // Its first line carries every line of the asset.
    if (drawnOutflows.has(identity)) {
      return undefined;
    }
    drawnOutflows.add(identity);
    if (!signed) {
      return simulated.isEqualTo(new BigNumber(getAmountParsed(asset)).abs())
        ? { kind: 'asset', asset }
        : { kind: 'asset', asset: withAmount(asset, simulated) };
    }
    const shown = isRead && simulated.gte(signed) ? simulated : signed;
    const returned =
      isRead && signed.gt(simulated) ? signed.minus(simulated) : undefined;
    // NFTs come back whole or not at all, so a count left over says nothing worth a line.
    const refund =
      asset.type !== EParseTxComponentType.NFT &&
      returned?.div(signed).gte(REFUND_SHOWN_SHARE)
        ? returned.toFixed()
        : undefined;
    if (
      !refund &&
      shown.isEqualTo(new BigNumber(getAmountParsed(asset)).abs())
    ) {
      return { kind: 'asset', asset };
    }
    return { kind: 'asset', asset: withAmount(asset, shown), refund };
  };

  const hero: ISignatureConfirmPageHero[] = [];
  const counterparts: ISignatureConfirmPageRow[] = [];
  const recipients: ISignatureConfirmPageRecipient[] = [];
  const orderTimes: ISignatureConfirmPageRow[] = [];
  const approvalTimes: ISignatureConfirmPageRow[] = [];
  const contracts: ISignatureConfirmPageRow[] = [];
  // A contract flagged red isn't folded: with a clean site and request, its row can be the only warning on the page.
  const flaggedContracts: ISignatureConfirmPageRow[] = [];
  const details: ISignatureConfirmPageRow[] = [];
  const nfts: IDisplayComponentNFT[] = [];
  let accountSeen = false;
  let pendingRecipientAsset: ISignatureConfirmPageAsset | undefined;
  let orderPaidTo: string | undefined;

  for (const component of components) {
    switch (component.type) {
      case EParseTxComponentType.Simulation:
        for (const asset of component.assets) {
          const line = simulationLine(asset);
          if (line) {
            hero.push(line);
          }
        }
        break;
      case EParseTxComponentType.Approve:
        hero.push({ kind: 'approval', approval: component });
        break;
      case EParseTxComponentType.Token:
      case EParseTxComponentType.NFT:
      case EParseTxComponentType.InternalAssets:
      case EParseTxComponentType.Assets:
        for (const asset of getAssets(component)) {
          if (asset.type === EParseTxComponentType.NFT) {
            nfts.push(asset);
          }
          if (parseType === 'revokeApproval') {
            hero.push({ kind: 'revoked', asset });
          } else if (
            parseType === 'approveToken' &&
            asset.type === EParseTxComponentType.NFT
          ) {
            hero.push({ kind: 'approvalNft', asset });
          } else if (!isTransaction && parseType === 'order') {
            hero.push({
              kind: 'orderSide',
              side:
                asset.transferDirection === ETransferDirection.In
                  ? 'buyAtLeast'
                  : 'sell',
              asset,
            });
          } else if (isBulkSend) {
            // Each amount of a bulk send comes right before the address it goes to.
            pendingRecipientAsset = asset;
          } else if (isLocalMultiSend) {
            // Each joins its address below, and their total heads the page.
          } else if (
            isTxValueLeading &&
            outflowIdentity(asset) === txValueIdentity
          ) {
            // The call's own value stands for it at the top.
          } else if (
            !hasSimulation ||
            (asset.transferDirection === ETransferDirection.Out &&
              !isDrawnBySimulation(asset))
          ) {
            hero.push({ kind: 'asset', asset });
          }
          // With a simulation, a swap's Pay and Receive lines repeat it; what leaves of an asset it shows is drawn in
          // its line.
        }
        break;
      case EParseTxComponentType.Address: {
        // The row the app adds for the account says so itself; a server's is told by its address.
        const isAccount: boolean =
          !accountSeen &&
          (component.role === EParseTxComponentRole.Account ||
            isSameAddress(component.address, input.accountAddress));
        accountSeen = accountSeen || isAccount;
        const placed = placeAddress(component, input, isAccount);
        if (
          component.role === EParseTxComponentRole.SwapReceiver &&
          placed.place === 'rows'
        ) {
          orderPaidTo = component.address;
        }
        const row = {
          kind: 'address' as const,
          label: component.label,
          address: component.address,
          networkId: component.networkId,
          tags: toTags(component),
          isNavigable: component.isNavigable,
        };
        if (placed.place === 'hero') {
          hero.push({
            kind: 'account',
            role: placed.role,
            address: row.address,
            tags: row.tags,
            isNavigable: row.isNavigable,
          });
        } else if (placed.place === 'contract') {
          (isFlaggedAddress(row) ? flaggedContracts : contracts).push({
            ...row,
            role: 'contract',
          });
        } else if (placed.place === 'rows') {
          if (isBulkSend && placed.role === 'recipient') {
            recipients.push({
              label: row.label,
              address: row.address,
              tags: row.tags,
              isNavigable: row.isNavigable,
              asset: pendingRecipientAsset,
            });
            pendingRecipientAsset = undefined;
          } else if (isLocalMultiSend && placed.role === 'recipient') {
            recipients.push({
              label: row.label,
              address: row.address,
              tags: row.tags,
              isNavigable: row.isNavigable,
              asset: localSendAmounts[localRecipientIndex],
            });
            localRecipientIndex += 1;
          } else {
            counterparts.push({ ...row, role: placed.role });
          }
        }
        break;
      }
      case EParseTxComponentType.DateTime: {
        const role = getTimeRole(component, input);
        const row: ISignatureConfirmPageRow = {
          kind: 'time',
          role,
          label: component.label,
          value: component.value,
          format: component.format,
        };
        if (role === 'orderExpiry') orderTimes.push(row);
        else if (role === 'approvalExpiry') approvalTimes.push(row);
        else details.push(row);
        break;
      }
      case EParseTxComponentType.Default:
        if (parseType === 'approveToken' || parseType === 'revokeApproval') {
          // A whole collection reads as its name only.
          hero.push({
            kind: 'collection',
            name: component.value,
            revoke: parseType === 'revokeApproval',
          });
        } else if (parseType === 'deployContract') {
          hero.push({ kind: 'text', value: component.value });
        } else {
          details.push({
            kind: 'operation',
            label: component.label,
            value: component.value,
          });
        }
        break;
      default:
        break;
    }
  }

  if (parseType === 'order' && orderPaidTo) {
    for (const line of hero) {
      if (line.kind === 'orderSide' && line.side === 'buyAtLeast') {
        line.paidTo = orderPaidTo;
      }
    }
  }

  // Opening the recipient's token account costs rent in the network's coin, which the server shows as that coin going
  // out: it reads as the rent, under the network fee, rather than an amount sent. A reading without that line still
  // says the rent; one with the coin going out by another amount keeps its own line, so the page never gives two figures.
  const rents: ISignatureConfirmPageRow[] = [];
  const { accountRent } = input;
  if (accountRent) {
    const isCoinOut = (line: ISignatureConfirmPageHero) =>
      line.kind === 'asset' &&
      line.asset.type === EParseTxComponentType.Token &&
      Boolean(line.asset.token.info.isNative) &&
      line.asset.transferDirection === ETransferDirection.Out;
    const rentIndex = hero.findIndex(
      (line) =>
        isCoinOut(line) &&
        line.kind === 'asset' &&
        new BigNumber(getAmountParsed(line.asset)).isEqualTo(
          accountRent.amount,
        ),
    );
    if (rentIndex >= 0) {
      hero.splice(rentIndex, 1);
      rents.push({ kind: 'rent', ...accountRent });
    } else if (!hero.some(isCoinOut)) {
      rents.push({ kind: 'rent', ...accountRent });
    }
  }

  // A send to several addresses says at the top what it sends in all: a bulk send's simulation when the server gives one,
  // otherwise what its addresses get added up, one line per coin. NFTs don't add up, so a send of them says none.
  let isTxValueTotalled = false;
  if ((isBulkSend || isLocalMultiSend) && !hasSimulation && recipients.length) {
    const totals = new Map<string, ISignatureConfirmPageAsset>();
    const isSummable = recipients.every(({ asset }) => {
      // By the asset each row moves, so the coin is one total whatever each row calls it.
      const key =
        asset && getCoinKey(asset)
          ? (getAssetIdentity(asset, input.networkId) ?? getCoinKey(asset))
          : undefined;
      if (!asset || !key) {
        return false;
      }
      const total = totals.get(key);
      totals.set(key, total ? addCoinAmount(total, asset) : asset);
      return true;
    });
    if (isSummable) {
      for (const asset of totals.values()) {
        // The coin leaving is the call's own value, which bounds what its recipients can get; their rows keep what the
        // server read for each.
        if (
          input.txValue &&
          txValueIdentity &&
          outflowIdentity(asset) === txValueIdentity
        ) {
          isTxValueTotalled = true;
          hero.push({ kind: 'asset', asset: input.txValue });
        } else {
          hero.push({ kind: 'asset', asset });
        }
      }
    }
  }
  if (isTxValueLeading && input.txValue && !isTxValueTotalled) {
    hero.unshift({ kind: 'asset', asset: input.txValue });
  }

  if (!isTransaction && !isDescribedSignature) {
    // The server doesn't describe a plain message or other typed data: the app shows the message itself.
    hero.unshift({ kind: 'message' });
  } else if (isTransaction && hero.length === 0) {
    hero.push({ kind: 'unreadable' });
  }

  // What is on the page and what folds under Show more, the same for every request. On the page: the frame (network, fee,
  // rent, from), what happens (the hero, how long an approval or an order lasts) and everyone the request deals with (its
  // parties, the contracts the server lists, anything flagged). Under Show more: how it is done (the token ID, the method,
  // other times, how it is sent, the raw data and nonce, a described message). A request about an account or code itself
  // keeps its details on the page, and one a device must confirm keeps everything there; the wallet's own sends and
  // revokes fold only their raw data and nonce.
  const isWalletOwn = !input.origin;
  const isWalletOwnSimple =
    isTransaction &&
    isWalletOwn &&
    (parseType === 'send' || parseType === 'revokeApproval');
  const singleNft = nfts.length === 1 ? nfts[0] : undefined;
  // The address the request calls, where the server names none: who the request deals with if nobody else is named. Where
  // someone is, the page already says who it deals with, and the address (the token an approval or a send is about) is
  // left out, as today's page leaves it.
  let calledAddress: ISignatureConfirmPageRow | undefined;
  if (
    isTransaction &&
    contracts.length === 0 &&
    flaggedContracts.length === 0 &&
    input.toAddress &&
    !hero.some(
      (line) =>
        line.kind === 'account' && isSameAddress(line.address, input.toAddress),
    ) &&
    !counterparts.some(
      (row) =>
        row.kind === 'address' && isSameAddress(row.address, input.toAddress),
    )
  ) {
    calledAddress = {
      kind: 'address',
      role: 'contract',
      label: '',
      address: input.toAddress,
      tags: [],
      isNavigable: true,
    };
  }
  // The hero names an account (a new owner, the multisig) or code (a deploy): what the request does is in its details, the
  // contract it changes among them.
  const isAboutAccountOrCode = hero.some(
    (line) => line.kind === 'account' || line.kind === 'text',
  );
  const isAnyoneNamed =
    counterparts.length > 0 ||
    recipients.length > 0 ||
    hero.some((line) => line.kind === 'account');
  const isCalledOnPage =
    Boolean(calledAddress) && (!isAnyoneNamed || isAboutAccountOrCode);
  // The wallet's own send names the token it sends, which the page already shows.
  const contractsOnPage = isWalletOwnSimple ? [] : contracts;
  let more: ISignatureConfirmPageRow[] = [
    ...(isWalletOwnSimple ? contracts : []),
    ...(singleNft?.nft.itemId
      ? [{ kind: 'tokenId' as const, value: singleNft.nft.itemId }]
      : []),
    ...details,
  ];
  if (isTransaction) {
    // MEV protection is how the transaction is sent, which changes neither what it costs nor what it does.
    if (input.hasMevProtection) {
      more.push({ kind: 'mev' });
    }
    // The row holds the nonce and Data ›; a network with neither (Solana, Tron…) leaves nothing to fold under it.
    if (input.hasTxData || input.isNonceEditable) {
      more.push({ kind: 'data' });
    }
  } else if (isDescribedSignature) {
    more.push({ kind: 'message' });
  }
  if (isWalletOwnSimple) {
    // The raw data and nonce stay where a site's request has them; an NFT the wallet sends still names its contract and
    // token ID.
    const isNftSend = parseType === 'send' && Boolean(singleNft);
    more = more.filter(
      (row) =>
        row.kind === 'data' ||
        (isNftSend && (row.kind === 'address' || row.kind === 'tokenId')),
    );
  }

  const rows: ISignatureConfirmPageRow[] = [
    { kind: 'network', networkId: input.networkId },
    ...orderTimes,
    ...(isTransaction ? [{ kind: 'fee' as const }] : []),
    ...rents,
    ...refundableFees,
    { kind: 'from' },
    ...counterparts,
    ...approvalTimes,
    ...flaggedContracts,
    ...contractsOnPage,
    ...(isCalledOnPage && calledAddress ? [calledAddress] : []),
  ];
  if (input.isDeviceSigned || isAboutAccountOrCode) {
    rows.push(...more);
    more = [];
  }
  let safeTx: ISafeCall | undefined;
  if (parseType === 'multiSignature') {
    safeTx = getSafeTx(input);
  } else if (parseType === 'pushMultiSignature') {
    safeTx = parseSafeExecCall(input.callData);
  }
  if (safeTx) {
    // What the multisig account is asked to do sits under the network (T5.12, T5.13): the operation, the address it calls
    // and what it sends.
    const operations = rows.filter((row) => row.kind === 'operation');
    if (!operations.length && safeTx.operation) {
      operations.push({
        kind: 'operation',
        label: '',
        value: safeTx.operation,
      });
    }
    const others = rows.filter(
      (row) => row.kind !== 'operation' && row.kind !== 'network',
    );
    rows.splice(
      0,
      rows.length,
      { kind: 'network', networkId: input.networkId },
      ...operations,
      ...(safeTx.to
        ? [
            {
              kind: 'address' as const,
              role: 'counterparty' as const,
              label: '',
              address: safeTx.to,
              tags: [],
              isNavigable: true,
            },
          ]
        : []),
      ...(safeTx.value
        ? [{ kind: 'nativeValue' as const, value: safeTx.value }]
        : []),
      ...others,
    );
  }
  if (
    !isTransaction &&
    !isDescribedSignature &&
    (input.messageFormat === 'typedData' || input.isMessageInPart)
  ) {
    // Typed data keeps its raw message on the page, under the fields the app shows; text shown in part keeps the whole of
    // what is signed there too.
    rows.push({ kind: 'message' });
  }

  return {
    title: getTitle(input),
    hero,
    rows,
    recipients,
    more,
  };
}

// What a page of several transactions has once for them all, in the order one page has it: the network, the fee of them
// all, the rent and the account; MEV protection and Data › (its page lists every transaction's data).
const PAGE_WIDE_ROW_KINDS: ISignatureConfirmPageRow['kind'][] = [
  'network',
  'fee',
  'rent',
  'from',
  'mev',
  'data',
];

function isPageWideRow(row: ISignatureConfirmPageRow) {
  return PAGE_WIDE_ROW_KINDS.includes(row.kind);
}

// The page-wide rows of them all, each once, in their order. Rent is the exception that adds up: each transaction pays
// for the account it opens, so the page says what they pay in all, as its fee does.
function takePageWide(rows: ISignatureConfirmPageRow[]) {
  const taken: ISignatureConfirmPageRow[] = [];
  const seen = new Set<string>();
  for (const row of rows.filter(isPageWideRow)) {
    if (row.kind === 'rent') {
      const index = taken.findIndex(
        (other) => other.kind === 'rent' && other.symbol === row.symbol,
      );
      const other = taken[index];
      if (other?.kind === 'rent') {
        taken[index] = {
          ...other,
          amount: new BigNumber(other.amount).plus(row.amount).toFixed(),
        };
      } else {
        taken.push(row);
      }
    } else {
      const key =
        row.kind === 'network' ? `network:${row.networkId}` : row.kind;
      if (!seen.has(key)) {
        seen.add(key);
        taken.push(row);
      }
    }
  }
  return taken.toSorted(
    (a, b) =>
      PAGE_WIDE_ROW_KINDS.indexOf(a.kind) - PAGE_WIDE_ROW_KINDS.indexOf(b.kind),
  );
}

// Several transactions keep each approval as it was built, as today's page does: an amount edited in one couldn't be
// built into the others signed with it.
function keepApprovalsAsBuilt(hero: ISignatureConfirmPageHero[]) {
  return hero.map((line) =>
    line.kind === 'approval' && line.approval.isEditable
      ? { ...line, approval: { ...line.approval, isEditable: false } }
      : line,
  );
}

// Several transactions signed on one page (the wallet's swap and the approval it needs, sent together when their fees
// can't be estimated together): each one in the order they run, under its number and what it does, as OKX shows them
// (10-28), with what it moves and its own rows, who gets it or the contract it calls, in one page's order; its details
// under Show more by its number too. The network, the fee of them all and the account are the page's, once. Its title
// is the last one's, what the others are for.
export function combineSignatureConfirmPageModels(
  models: ISignatureConfirmPageModel[],
): ISignatureConfirmPageModel | undefined {
  if (models.length <= 1) {
    return models[0];
  }
  const heroes = models.map((model) => keepApprovalsAsBuilt(model.hero));
  return {
    title: models[models.length - 1].title,
    hero: heroes.flat(),
    rows: takePageWide(models.flatMap((model) => model.rows)),
    recipients: models.flatMap((model) => model.recipients),
    more: takePageWide(models.flatMap((model) => model.more)),
    sections: models.map((model, index) => ({
      title: model.title,
      hero: heroes[index],
      rows: model.rows.filter((row) => !isPageWideRow(row)),
      more: model.more.filter((row) => !isPageWideRow(row)),
    })),
  };
}

// An approval of an unlimited amount outright, whose line says Unlimited; one that raises an allowance by an unlimited
// amount says +Unlimited instead.
export function isUnlimitedApproval(approval: IDisplayComponentApprove) {
  if (
    approval.approveType === EApproveType.IncreaseAllowance ||
    approval.approveType === EApproveType.IncreaseApproval
  ) {
    return false;
  }
  return (
    approval.isInfiniteAmount ||
    !new BigNumber(approval.amountParsed).isFinite()
  );
}

// What an approval puts at stake: what the wallet holds of the token, up to the amount it allows, at the token's price.
// Unknown without a balance or a price.
function getApprovalValueAtRisk(approval: IDisplayComponentApprove) {
  const held = new BigNumber(
    approval.balanceParsed ?? approval.token.balanceParsed ?? Number.NaN,
  );
  const allowed = isUnlimitedApproval(approval)
    ? held
    : BigNumber.min(approval.amountParsed, held);
  const value = allowed.times(approval.token.price ?? Number.NaN);
  return value.isFinite() ? value : undefined;
}

const APPROVAL_GROUP_MIN = 3;

// Several approvals in one request lead with what they put at stake, so their order isn't the site's to pick: the most
// of the wallet's value first, those without a balance or a price last, ties as asked. Three or more that all allow an
// unlimited amount say Unlimited once over their tokens. Approvals whose amount can be changed keep their order and
// lines, since a tap on one edits it.
export function getLeadLines(
  hero: ISignatureConfirmPageHero[],
): ISignatureConfirmPageLeadLine[] {
  const approvals = hero.flatMap((line) =>
    line.kind === 'approval' ? [line.approval] : [],
  );
  if (
    approvals.length < 2 ||
    approvals.some((approval) => approval.isEditable)
  ) {
    return hero;
  }
  const ranked = approvals
    .map((approval, index) => ({
      approval,
      index,
      value: getApprovalValueAtRisk(approval),
    }))
    .toSorted((a, b) => {
      if (a.value && b.value && !a.value.isEqualTo(b.value)) {
        return a.value.isGreaterThan(b.value) ? -1 : 1;
      }
      if (Boolean(a.value) !== Boolean(b.value)) {
        return a.value ? -1 : 1;
      }
      return a.index - b.index;
    })
    .map(({ approval }) => approval);
  const isGroup =
    ranked.length >= APPROVAL_GROUP_MIN && ranked.every(isUnlimitedApproval);
  const lines: ISignatureConfirmPageLeadLine[] = [];
  let next = 0;
  for (const line of hero) {
    if (line.kind !== 'approval') {
      lines.push(line);
    } else {
      if (!isGroup) {
        lines.push({ kind: 'approval', approval: ranked[next] });
      } else if (next === 0) {
        lines.push({ kind: 'approvalGroup', approvals: ranked });
      }
      next += 1;
    }
  }
  return lines;
}

// What the wallet send's form knew of a token it sends: none for an NFT, or a send that doesn't name its token.
export function getWalletSendPreview({
  transferPayload,
  transferInfo,
}: {
  transferPayload?: ITransferPayload;
  transferInfo?: ITransferInfo;
}) {
  const tokenInfo = transferPayload?.tokenInfo ?? transferInfo?.tokenInfo;
  const toAddress = transferPayload?.originalRecipient ?? transferInfo?.to;
  const amount = transferPayload?.amountToSend;
  if (transferPayload?.isNFT || !tokenInfo || !toAddress || !amount) {
    return undefined;
  }
  return { tokenInfo, amount, toAddress, price: transferPayload?.tokenPrice };
}

// A send the wallet already knows (its own form, a pending send in its history), as the hero shows it: its worth only
// where the form knew the token's price.
function knownSendAsset({
  networkId,
  tokenInfo,
  amount,
  price,
}: {
  networkId: string;
  tokenInfo: IToken;
  amount: string;
  price?: string;
}): IDisplayComponentToken {
  return {
    type: EParseTxComponentType.Token,
    label: '',
    token: {
      info: tokenInfo,
      balance: '0',
      balanceParsed: '0',
      fiatValue: '0',
      price: Number(price) || 0,
    },
    amount,
    amountParsed: amount,
    networkId,
    showNetwork: false,
    transferDirection: ETransferDirection.Out,
  };
}

// The wallet's own send keeps the image its form showed for the token it sends: the read request can carry another one
// for the same token (a chain's own coin), and the hero would change it in place as the request is read.
export function keepWalletSendTokenImage(
  model: ISignatureConfirmPageModel,
  tokenInfo: IToken,
): ISignatureConfirmPageModel {
  const logoURI = tokenInfo.logoURI;
  if (!logoURI) {
    return model;
  }
  const addressOf = (token: IToken) =>
    token.isNative ? '' : token.address.toLowerCase();
  let isChanged = false;
  const hero = model.hero.map((line) => {
    if (line.kind !== 'asset') {
      return line;
    }
    const { asset } = line;
    if (asset.type === EParseTxComponentType.Token) {
      const { info } = asset.token;
      if (
        addressOf(info) !== addressOf(tokenInfo) ||
        info.logoURI === logoURI
      ) {
        return line;
      }
      isChanged = true;
      return {
        ...line,
        asset: {
          ...asset,
          token: { ...asset.token, info: { ...info, logoURI } },
        },
      };
    }
    // A chain's own coin is read as an internal asset, named by its symbol rather than an address.
    if (
      asset.type === EParseTxComponentType.InternalAssets &&
      !asset.isNFT &&
      asset.symbol.toLowerCase() === tokenInfo.symbol.toLowerCase() &&
      asset.icon !== logoURI
    ) {
      isChanged = true;
      return { ...line, asset: { ...asset, icon: logoURI } };
    }
    return line;
  });
  return isChanged ? { ...model, hero } : model;
}

// The wallet's own send keeps the price its form knew where the app reads the request itself (a network the parse
// request shows nothing for): that line names no price, so the worth the preview showed would go out as the request is
// read. Only the form's token takes it, told as the page tells assets apart and never by its symbol alone: a token by
// its network and address, the address compared as that network compares addresses, so a line that names no address
// is no token's; the network's coin, which has no one address to go by (none, or its denomination), by the decoder's
// mark, and a line it left unmarked only where it names no other token. A line the parse request read keeps what that
// request says of its price.
export function keepWalletSendPrice(
  model: ISignatureConfirmPageModel,
  {
    tokenInfo,
    price,
    networkId,
  }: { tokenInfo: IToken; price?: string; networkId: string },
): ISignatureConfirmPageModel {
  if (!price || !new BigNumber(price).gt(0)) {
    return model;
  }
  const addressOnNetwork = (contractAddress: string | undefined) =>
    normalizeTokenContractAddress({ networkId, contractAddress });
  const isFormToken = (asset: IDisplayComponentInternalAssets) => {
    if (
      asset.isNFT ||
      asset.symbol.toLowerCase() !== tokenInfo.symbol.toLowerCase() ||
      (asset.networkId !== undefined && asset.networkId !== networkId)
    ) {
      return false;
    }
    const isAtFormAddress =
      Boolean(asset.tokenIdOnNetwork) &&
      addressOnNetwork(asset.tokenIdOnNetwork) ===
        addressOnNetwork(tokenInfo.address);
    if (tokenInfo.isNative) {
      return asset.isNative ?? (!asset.tokenIdOnNetwork || isAtFormAddress);
    }
    return asset.isNative !== true && isAtFormAddress;
  };
  let isChanged = false;
  const hero = model.hero.map((line) => {
    if (
      line.kind !== 'asset' ||
      line.asset.type !== EParseTxComponentType.InternalAssets ||
      line.asset.price !== undefined ||
      !isFormToken(line.asset)
    ) {
      return line;
    }
    isChanged = true;
    return { ...line, asset: { ...line.asset, price } };
  });
  return isChanged ? { ...model, hero } : model;
}

// The wallet's own send while its request is still being read: what the form knew — the amount, the network, the
// account and the recipient — shows at once, and the fee fills in place (S1.3). The read page takes over in place, its
// tags joining the recipient.
export function buildWalletSendPreviewModel({
  networkId,
  tokenInfo,
  amount,
  toAddress,
  price,
  hasTxData,
  isNonceEditable,
  isDeviceSigned,
}: {
  networkId: string;
  tokenInfo: IToken;
  amount: string;
  toAddress: string;
  price?: string;
  // As the read page has them: the row of the raw data and nonce, on the page where a device confirms the send.
  hasTxData?: boolean;
  isNonceEditable?: boolean;
  isDeviceSigned?: boolean;
}): ISignatureConfirmPageModel {
  const more: ISignatureConfirmPageRow[] =
    hasTxData || isNonceEditable ? [{ kind: 'data' }] : [];
  return {
    title: { source: 'client', key: 'send' },
    hero: [
      {
        kind: 'asset',
        asset: knownSendAsset({ networkId, tokenInfo, amount, price }),
      },
    ],
    rows: [
      { kind: 'network', networkId },
      { kind: 'fee' },
      { kind: 'from' },
      {
        kind: 'address',
        role: 'recipient',
        label: '',
        address: toAddress,
        tags: [],
      },
      ...(isDeviceSigned ? more : []),
    ],
    recipients: [],
    more: isDeviceSigned ? [] : more,
  };
}

// A pending send's speed-up or cancel (T2.9, T5.10): what the pending send moves, its network fee new and old, its nonce.
// A speed-up says where the send goes; a cancel shows the send it stops, struck through.
export function buildReplaceTxPageModel({
  networkId,
  isCancel,
  send,
}: {
  networkId: string;
  isCancel: boolean;
  send?: {
    tokenInfo: IToken;
    amount: string;
    toAddress: string;
    toTags?: ISignatureConfirmPageTag[];
  };
}): ISignatureConfirmPageModel {
  let hero: ISignatureConfirmPageHero[] = [];
  if (send) {
    const asset = knownSendAsset({
      networkId,
      tokenInfo: send.tokenInfo,
      amount: send.amount,
    });
    hero = isCancel
      ? [{ kind: 'cancelled', asset, to: send.toAddress }]
      : [{ kind: 'asset', asset }];
  }
  // The frame every page has, then where a send still going goes, and last the nonce: the pending send it replaces.
  const rows: ISignatureConfirmPageRow[] = [
    { kind: 'network', networkId },
    { kind: 'fee' },
    { kind: 'from' },
    ...(send && !isCancel
      ? [
          {
            kind: 'address' as const,
            role: 'recipient' as const,
            label: '',
            address: send.toAddress,
            tags: send.toTags ?? [],
          },
        ]
      : []),
    { kind: 'nonce' },
  ];
  return {
    title: {
      source: 'client',
      key: isCancel ? 'cancelTransaction' : 'speedUp',
    },
    hero,
    rows,
    recipients: [],
    more: [],
  };
}

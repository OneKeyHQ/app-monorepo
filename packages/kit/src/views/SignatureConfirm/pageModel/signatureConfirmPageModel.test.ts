import fs from 'fs';
import path from 'path';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import {
  EParseTxComponentRole,
  EParseTxComponentType,
  ETransferDirection,
} from '@onekeyhq/shared/types/signatureConfirm';
import type {
  IDisplayComponent,
  IDisplayComponentApprove,
  IDisplayComponentInternalAssets,
  IDisplayComponentSimulation,
  IDisplayComponentToken,
  ISignatureConfirmDisplay,
} from '@onekeyhq/shared/types/signatureConfirm';
import { EApproveType } from '@onekeyhq/shared/types/tx';

import {
  buildReplaceTxPageModel,
  buildSignatureConfirmPageModel,
  buildTxValueLine,
  buildWalletSendPreviewModel,
  combineSignatureConfirmPageModels,
  findAddressTags,
  getLeadLines,
  getWalletSendPreview,
  keepWalletSendPrice,
  keepWalletSendTokenImage,
} from './signatureConfirmPageModel';

import type {
  ISignatureConfirmPageAsset,
  ISignatureConfirmPageHero,
  ISignatureConfirmPageInput,
  ISignatureConfirmPageLeadLine,
  ISignatureConfirmPageModel,
  ISignatureConfirmPageRow,
  ISignatureConfirmPageTag,
} from './signatureConfirmPageModel';

// Real replies from the test parse API (11-03), with the accounts swapped for well-known test addresses.
type IFixture = {
  name: string;
  about: string;
  request: {
    path: 'parse-transaction' | 'parse-signature';
    networkId: string;
    accountAddress: string;
    origin?: string;
    encodedTx?: { to?: string; data?: string; value?: string };
    data?: unknown;
  };
  reply: {
    data?: {
      type?: string;
      display?: ISignatureConfirmDisplay;
    } | null;
  };
};

type IPageSummary = {
  title: string;
  hero: string[];
  rows: string[];
  recipients?: string[];
  more: string[];
};

const FIXTURE_DIR = path.join(__dirname, '__fixtures__');
const fixtures: IFixture[] = fs
  .readdirSync(FIXTURE_DIR)
  .filter((file) => file.endsWith('.json'))
  .map(
    (file) =>
      JSON.parse(
        fs.readFileSync(path.join(FIXTURE_DIR, file), 'utf8'),
      ) as IFixture,
  );

function toInput(fixture: IFixture): ISignatureConfirmPageInput {
  const { request, reply } = fixture;
  const isMessage = request.path === 'parse-signature';
  const typedData =
    isMessage && request.data && typeof request.data === 'object'
      ? (request.data as ISignatureConfirmPageInput['typedData'])
      : undefined;
  let messageFormat: ISignatureConfirmPageInput['messageFormat'];
  if (isMessage) {
    if (typedData) messageFormat = 'typedData';
    else messageFormat = String(request.data).startsWith('0x') ? 'hex' : 'text';
  }
  return {
    kind: isMessage ? 'message' : 'transaction',
    display: reply.data?.display,
    parseType: reply.data?.type,
    networkId: request.networkId,
    accountAddress: request.accountAddress,
    origin: request.origin,
    toAddress: request.encodedTx?.to,
    callData: request.encodedTx?.data,
    typedData,
    messageFormat,
    // Only an EVM network shows a transaction's raw data, as its vault settings say.
    hasTxData: request.networkId.startsWith('evm--'),
    // The server names the relay that protects a swap from MEV.
    hasMevProtection: Boolean(reply.data?.display?.mevProtectionProvider),
  };
}

const short = (address: string) => `${address.slice(0, 6)}…`;

function assetText(asset: ISignatureConfirmPageAsset) {
  if (asset.type === EParseTxComponentType.NFT) {
    return asset.nft.metadata?.name || asset.nft.collectionName;
  }
  if (asset.type === EParseTxComponentType.InternalAssets) {
    return `${asset.amountParsed} ${asset.symbol}`;
  }
  return `${asset.amountParsed} ${asset.token.info.symbol}`;
}

function tagsText(tags: ISignatureConfirmPageTag[]) {
  return tags.length
    ? ` [${tags
        .map((tag) => {
          if (tag.tone === 'risk') {
            return `${tag.text}!`;
          }
          return tag.tone === 'caution' ? `${tag.text}?` : tag.text;
        })
        .join(', ')}]`
    : '';
}

function heroText(line: ISignatureConfirmPageHero) {
  switch (line.kind) {
    case 'asset': {
      let sign = '';
      if (line.asset.transferDirection === 'out') sign = '−';
      if (line.asset.transferDirection === 'in') sign = '+';
      const refund = line.refund ? ` (refund ${line.refund})` : '';
      return `${sign}${assetText(line.asset)}${refund}`;
    }
    case 'orderSide':
      return `${line.side} ${assetText(line.asset)}${
        line.paidTo ? ` to ${short(line.paidTo)}` : ''
      }`;
    case 'approval':
      return `approve ${
        line.approval.isInfiniteAmount
          ? 'unlimited'
          : line.approval.amountParsed
      } ${line.approval.token.info.symbol}${
        line.approval.isEditable ? ' (editable)' : ''
      }`;
    case 'approvalNft':
      return `approve ${assetText(line.asset)}`;
    case 'collection':
      return `${line.revoke ? 'revoke ' : ''}collection ${line.name}`;
    case 'revoked':
      return `revoke ${
        line.asset.type === EParseTxComponentType.Token
          ? line.asset.token.info.symbol
          : assetText(line.asset)
      }`;
    case 'cancelled':
      return `cancel ${assetText(line.asset)} to ${short(line.to)}`;
    case 'account':
      return `${line.role} ${short(line.address)}${tagsText(line.tags)}`;
    case 'text':
      return `text ${line.value}`;
    default:
      return line.kind;
  }
}

function rowText(row: ISignatureConfirmPageRow) {
  switch (row.kind) {
    case 'network':
      return 'network';
    case 'rent':
      return `rent ${row.amount} ${row.symbol}`;
    case 'refundableFee':
      return `refundableFee ${row.amount} ${row.symbol}`;
    case 'address':
      return `${row.role} ${short(row.address)}${tagsText(row.tags)}`;
    case 'time':
      return row.role;
    case 'tokenId':
      return `tokenId ${row.value}`;
    case 'operation':
      return `operation ${row.value}`;
    case 'nativeValue':
      return `nativeValue ${row.value}`;
    default:
      return row.kind;
  }
}

function summarize(model: ISignatureConfirmPageModel): IPageSummary {
  const summary: IPageSummary = {
    title:
      model.title.source === 'client'
        ? model.title.key
        : `server: ${model.title.text}`,
    hero: model.hero.map(heroText),
    rows: model.rows.map(rowText),
    more: model.more.map(rowText),
  };
  if (model.recipients.length) {
    summary.recipients = model.recipients.map(
      (recipient) =>
        `${short(recipient.address)}${
          recipient.asset ? ` ${assetText(recipient.asset)}` : ''
        }${tagsText(recipient.tags)}`,
    );
  }
  return summary;
}

// The pages these replies make, reviewed against the frozen canvas (11-03). A new fixture needs its page written here.
const EXPECTED: Record<
  string,
  IPageSummary & { input?: Partial<ISignatureConfirmPageInput> }
> = {
  // T2.11 AddLiquidity
  add_liquidity: {
    title: 'contractInteraction',
    hero: ['unreadable'],
    rows: [
      'network',
      'fee',
      'from',
      'contract 0x1b02… [SushiSwap, Initial interact]',
    ],
    more: ['operation addLiquidityETH', 'data'],
  },
  // T1.5 Approve
  approve_1000: {
    title: 'approval',
    hero: ['approve 1000 USDC (editable)'],
    rows: [
      'network',
      'fee',
      'from',
      'spender 0x68b3… [Uniswap, Initial interact]',
    ],
    more: ['data'],
  },
  // Approve to a wallet
  approve_eoa: {
    title: 'approval',
    hero: ['approve unlimited USDC (editable)'],
    rows: [
      'network',
      'fee',
      'from',
      'spender 0x7099… [EOA!, Initial interact]',
    ],
    more: ['data'],
  },
  // T1.5 Approve · unlimited
  approve_max: {
    title: 'approval',
    hero: ['approve unlimited USDC (editable)'],
    rows: [
      'network',
      'fee',
      'from',
      'spender 0x68b3… [Uniswap, Initial interact]',
    ],
    more: ['data'],
  },
  // T5.2 ApproveNft
  approve_nft: {
    title: 'approval',
    hero: ['approve BoredApeYachtClub'],
    rows: ['network', 'fee', 'from', 'spender 0x1e00… [OpenSea]'],
    more: ['tokenId 1', 'data'],
  },
  // T2.3 Bridge
  bridge: {
    title: 'contractInteraction',
    hero: ['−0.0001 ETH'],
    rows: [
      'network',
      'fee',
      'from',
      'contract 0x0000… [Arbitrum, Initial interact]',
    ],
    more: ['operation withdrawEth', 'data'],
  },
  // T2.8 BulkSend
  bulk_send: {
    title: 'send',
    hero: ['−0.00005 ETH'],
    rows: [
      'network',
      'fee',
      'from',
      'contract 0xd152… [Disperse.app, Interacted before]',
    ],
    recipients: ['0x7099… 0.00002 ETH', '0x3e5c… 0.00003 ETH [Contract]'],
    more: ['data'],
  },
  // T5.10 CancelTx
  cancel: {
    title: 'send',
    hero: ['−0 ETH'],
    rows: ['network', 'fee', 'from', 'recipient 0xf39f… [Transferred]'],
    more: ['data'],
  },
  // T5.8 Claim
  claim: {
    title: 'send',
    hero: ['−0 ETH'],
    rows: [
      'network',
      'fee',
      'from',
      'recipient 0x67a2… [Arbitrum, Initial Transfer]',
    ],
    more: ['data'],
  },
  // T5.8 Claim · a reward claim that runs
  claim_aave: {
    title: 'contractInteraction',
    hero: ['unreadable'],
    rows: [
      'network',
      'fee',
      'from',
      'contract 0x929e… [Aave, Initial interact]',
    ],
    more: ['operation claimAllRewardsToSelf', 'data'],
  },
  // T5.11 Deploy
  deploy: {
    title: 'deployContract',
    hero: ['text You are deploying a smart contract'],
    rows: ['network', 'fee', 'from', 'data'],
    more: [],
  },
  // T1.8 Permit
  eip2612: {
    title: 'approval',
    hero: ['approve 1000 USDC'],
    rows: ['network', 'from', 'spender 0x68b3… [Uniswap, Initial interact]'],
    more: ['signatureDeadline', 'message'],
  },
  // 6.10d · the same Permit for nothing, which the server reads as a revoke: named and laid out as a revoke, its message
  // under Show more
  permit_revoke: {
    title: 'revoke',
    hero: ['revoke USDC'],
    rows: ['network', 'from', 'revokeFrom 0x68b3… [Uniswap]'],
    more: ['message'],
  },
  // T2.7 Lightning · pay an invoice
  lightning: {
    title: 'contractInteraction',
    hero: ['unreadable'],
    rows: ['network', 'fee', 'from'],
    more: [],
  },
  // T2.10 · ltc_change2
  ltc_change2: {
    title: 'send',
    hero: ['−0.001 LTC'],
    rows: ['network', 'fee', 'from', 'recipient MDemoR… [Initial Transfer]'],
    more: [],
  },
  // T2.10 BatchPsbt · two recipients and change
  ltc_multi: {
    title: 'contractInteraction',
    hero: ['unreadable'],
    rows: ['network', 'fee', 'from'],
    more: [],
  },
  // T2.10 · ltc_multi2
  ltc_multi2: {
    title: 'contractInteraction',
    hero: ['unreadable'],
    rows: ['network', 'fee', 'from'],
    more: [],
  },
  // T2.10 BatchPsbt · UTXO (backend LTC sample)
  ltc_send: {
    title: 'send',
    hero: ['−0.00268184 LTC'],
    rows: ['network', 'fee', 'from', 'recipient MDemoR… [Initial Transfer]'],
    more: [],
  },
  // T5.3 ApproveCollection
  nft_all: {
    title: 'approval',
    hero: ['collection BoredApeYachtClub'],
    rows: ['network', 'fee', 'from', 'spender 0x1e00… [OpenSea]'],
    more: ['data'],
  },
  // T1.4 NftSend
  nft_send: {
    title: 'send',
    hero: ['−BoredApeYachtClub'],
    rows: ['network', 'fee', 'from', 'recipient 0x7099… [Transferred]'],
    more: ['tokenId 1', 'data'],
  },
  // (3) order paid to another address
  order_other: {
    title: 'order',
    hero: ['sell 100 USDC', 'buyAtLeast 0.03 WETH to 0x7099…'],
    rows: [
      'network',
      'orderExpiry',
      'from',
      'recipient 0x7099…',
      'contract 0x9008… [CoW Protocol, Initial interact]',
    ],
    more: ['message'],
  },
  // T1.11 SignOrder (receiver = you)
  order_self: {
    title: 'order',
    hero: ['sell 100 USDC', 'buyAtLeast 0.03 WETH'],
    rows: [
      'network',
      'orderExpiry',
      'from',
      'contract 0x9008… [CoW Protocol, Initial interact]',
    ],
    more: ['message'],
  },
  // S2.20 PermitWallet
  permit2_eoa: {
    title: 'approval',
    hero: ['approve 1000 USDC'],
    rows: [
      'network',
      'from',
      'spender 0x7099… [EOA!, Interacted before]',
      'approvalExpiry',
    ],
    more: ['signatureDeadline', 'message'],
  },
  // T1.8 Permit2 (site not verified)
  permit2_router_unverified: {
    title: 'approval',
    hero: ['approve 1000 USDC'],
    rows: [
      'network',
      'from',
      'spender 0x68b3… [Uniswap, Initial interact]',
      'approvalExpiry',
    ],
    more: ['signatureDeadline', 'message'],
  },
  // T5.1 PermitBatch
  permit_batch: {
    title: 'approval',
    hero: ['approve unlimited USDC', 'approve unlimited USDT'],
    rows: [
      'network',
      'from',
      'spender 0x68b3… [Uniswap, Initial interact]',
      'approvalExpiry',
    ],
    more: ['signatureDeadline', 'message'],
  },
  // T1.9 SignText
  personal_sign: {
    title: 'signMessage',
    hero: ['message'],
    rows: ['network', 'from'],
    more: [],
  },
  // T1.12 SignRaw
  raw_hash: {
    title: 'signatureRequest',
    hero: ['message'],
    rows: ['network', 'from'],
    more: [],
  },
  // T1.6 Revoke
  revoke: {
    title: 'revoke',
    hero: ['revoke USDC'],
    rows: ['network', 'fee', 'from', 'revokeFrom 0x68b3… [Uniswap]'],
    more: ['data'],
  },
  // T5.4 RevokeBatch
  revoke_batch: {
    title: 'revoke',
    hero: ['revoke USDC', 'revoke USDT'],
    rows: ['network', 'fee', 'from', 'revokeFrom 0x68b3… [Uniswap]'],
    more: ['data'],
  },
  // T5.6 RevokeCollection
  revoke_collection: {
    title: 'revoke',
    hero: ['revoke collection BoredApeYachtClub'],
    rows: ['network', 'fee', 'from', 'revokeFrom 0x1e00… [OpenSea]'],
    more: ['data'],
  },
  // T5.5 RevokeNft
  revoke_nft: {
    title: 'revoke',
    hero: ['revoke BoredApeYachtClub'],
    rows: ['network', 'fee', 'from', 'contract 0xbc4c…'],
    more: ['tokenId 1', 'data'],
  },
  // T5.13 SafeExec
  safe_exec: {
    title: 'submitMultisigTransaction',
    hero: ['multisig 0x3e5c…'],
    rows: [
      'network',
      'operation CALL',
      'counterparty 0x7099…',
      'nativeValue 10000000000000',
      'fee',
      'from',
      'data',
    ],
    more: [],
  },
  // T5.12 SafeSign
  safe_sign: {
    title: 'multisigSignature',
    hero: ['multisig 0x3e5c…'],
    rows: [
      'network',
      'operation CALL',
      'counterparty 0x7099…',
      'nativeValue 10000000000000',
      'from',
      'message',
    ],
    more: [],
  },
  // T5.9 OrderNft
  seaport: {
    title: 'order',
    hero: ['sell BoredApeYachtClub', 'buyAtLeast 9.75 ETH'],
    rows: [
      'network',
      'orderExpiry',
      'from',
      'contract 0x0000… [OpenSea, Initial interact]',
    ],
    more: ['tokenId 1', 'message'],
  },
  // T1.3 WalletFloat · native send
  send_native: {
    title: 'send',
    hero: ['−0.0001 ETH'],
    rows: ['network', 'fee', 'from', 'recipient 0x7099… [Transferred]'],
    more: ['data'],
  },
  // T1.10 SignTyped
  sign_typed: {
    title: 'signMessage',
    hero: ['message'],
    rows: ['network', 'from', 'contract 0x0000… [Initial interact]', 'message'],
    more: ['operation Login'],
  },
  // T1.13 SignEth (sign-in)
  sign_in_message: {
    title: 'signMessage',
    hero: ['message'],
    rows: ['network', 'from'],
    more: [],
  },
  // T2.6 · a real Jupiter swap (USDC → SOL)
  sol_jupiter: {
    title: 'contractInteraction',
    hero: ['unreadable'],
    rows: ['network', 'fee', 'from'],
    more: [],
  },
  // T2.1 SendTag · Solana send with a memo
  sol_memo: {
    title: 'contractInteraction',
    hero: ['unreadable'],
    rows: ['network', 'fee', 'from'],
    more: [],
  },
  // T2.2 SendRent · USDC to a new account
  sol_rent: {
    input: { accountRent: { amount: '0.00148844', symbol: 'SOL' } },
    title: 'send',
    hero: ['−0.005 USDC'],
    rows: [
      'network',
      'fee',
      'rent 0.00148844 SOL',
      'from',
      'recipient AtWSNZ… [Initial Transfer]',
    ],
    more: [],
  },
  // Solana (backend sample)
  sol_sample: {
    title: 'send',
    hero: ['−0.010009961 SOL'],
    rows: ['network', 'fee', 'from', 'recipient DemoRe… [Transferred]'],
    more: [],
  },
  // T2.6 SignOnly · a program the server can’t read
  sol_unknown: {
    title: 'contractInteraction',
    hero: ['unreadable'],
    rows: ['network', 'fee', 'from'],
    more: [],
  },
  // T2.4 Stake
  stake: {
    title: 'stake',
    hero: ['−0.0001 ETH', '+0.000099999999999999 stETH'],
    rows: [
      'network',
      'fee',
      'from',
      'contract 0xae7a… [Lido, Interacted before]',
    ],
    more: ['data'],
  },
  // (3) swap paid to another address
  swap_other: {
    title: 'contractInteraction',
    hero: ['−0.0001 ETH'],
    rows: [
      'network',
      'fee',
      'from',
      'contract 0x68b3… [Uniswap, Initial interact]',
    ],
    more: ['operation exactInputSingle', 'data'],
  },
  // T1.1 Main · dApp swap
  swap_self: {
    title: 'contractInteraction',
    hero: ['−0.0001 ETH', '+0.224065 USDC'],
    rows: [
      'network',
      'fee',
      'from',
      'contract 0x68b3… [Uniswap, Initial interact]',
    ],
    more: ['operation exactInputSingle', 'data'],
  },
  // T1.3 · token send (backend sample)
  token_send: {
    title: 'send',
    hero: ['−1.281969 USDC'],
    rows: ['network', 'fee', 'from', 'recipient 0x7099… [Transferred]'],
    more: ['data'],
  },
  // T2.1 SendTag · TON with a comment
  ton_memo: {
    title: 'contractInteraction',
    hero: ['unreadable'],
    rows: ['network', 'fee', 'from'],
    more: [],
  },
  // T5.14 TransferOwner
  transfer_owner: {
    title: 'transferOwnership',
    hero: ['newOwner 0x7099… [Transferred]'],
    rows: ['network', 'fee', 'from', 'contract 0x3e5c…', 'data'],
    more: [],
  },
  // T1.5 · a Tron approval (unlimited USDT)
  tron_approve: {
    title: 'approval',
    hero: ['approve unlimited USDT'],
    rows: ['network', 'fee', 'from', 'spender TKzxdS… [SUN.io]'],
    more: [],
  },
  // T1.2 TronSend (backend sample)
  tron_send: {
    title: 'send',
    hero: ['−2.460038 TRX'],
    rows: ['network', 'fee', 'from', 'recipient TDemoR… [Transferred]'],
    more: [],
  },
  // T1.2 TronSend · USDT
  tron_usdt: {
    title: 'send',
    hero: ['−1 USDT'],
    rows: ['network', 'fee', 'from', 'recipient TDemoR… [Transferred]'],
    more: [],
  },
  // Contract interaction
  unknown_call: {
    title: 'contractInteraction',
    hero: ['unreadable'],
    rows: [
      'network',
      'fee',
      'from',
      'contract 0x68b3… [Uniswap, Initial interact]',
    ],
    more: ['data'],
  },
  // T5.7 Wrap (unwrap)
  unwrap: {
    title: 'swap',
    hero: ['−0.0001 WETH', '+0.0001 ETH'],
    rows: [
      'network',
      'fee',
      'from',
      'contract 0x82af… [Wrapped Ether, Interacted before]',
    ],
    more: ['mev', 'data'],
  },
  // T1.1 Main · Uniswap site swap
  ur_a: {
    title: 'swap',
    hero: ['−0.0001 ETH', '+0.22407 USDC'],
    rows: [
      'network',
      'fee',
      'from',
      'contract 0xa51a… [Uniswap, Interacted before]',
    ],
    more: ['mev', 'data'],
  },
  // T1.1 Main · Uniswap site swap
  ur_b: {
    title: 'swap',
    hero: ['−0.0001 ETH', '+0.224077 USDC'],
    rows: [
      'network',
      'fee',
      'from',
      'contract 0x5e32… [Uniswap, Interacted before]',
    ],
    more: ['mev', 'data'],
  },
  // T1.1 Main · Uniswap site swap
  ur_c: {
    title: 'contractInteraction',
    hero: ['−0.0001 ETH', '+0.224077 USDC'],
    rows: [
      'network',
      'fee',
      'from',
      'contract 0x4c60… [Uniswap, Initial interact]',
    ],
    more: ['operation execute', 'data'],
  },
  // T1.1 Main · Uniswap site swap
  ur_other: {
    title: 'swap',
    hero: ['−0.0001 ETH'],
    rows: [
      'network',
      'fee',
      'from',
      'contract 0xa51a… [Uniswap, Interacted before]',
    ],
    more: ['mev', 'data'],
  },
  // T5.7 Wrap
  wrap: {
    title: 'swap',
    hero: ['−0.0001 ETH', '+0.0001 WETH'],
    rows: [
      'network',
      'fee',
      'from',
      'contract 0x82af… [Wrapped Ether, Interacted before]',
    ],
    more: ['mev', 'data'],
  },
  // T2.1 SendTag · XRP with a destination tag
  xrp_tag: {
    title: 'contractInteraction',
    hero: ['unreadable'],
    rows: ['network', 'fee', 'from'],
    more: [],
  },
};

const OWN = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266';
const OTHER = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';
const CONTRACT = '0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC';

function addressComponent(
  value: string,
  extra: Partial<
    Extract<IDisplayComponent, { type: EParseTxComponentType.Address }>
  > = {},
): IDisplayComponent {
  return {
    type: EParseTxComponentType.Address,
    label: 'Address',
    address: value,
    tags: [],
    ...extra,
  };
}

function page(
  components: IDisplayComponent[],
  input: Partial<ISignatureConfirmPageInput> = {},
) {
  return summarize(
    buildSignatureConfirmPageModel({
      kind: 'transaction',
      display: { title: 'Server title', components, alerts: [] },
      parseType: 'unknown',
      networkId: 'evm--1',
      accountAddress: OWN,
      origin: 'https://app.example.org',
      toAddress: CONTRACT,
      hasTxData: true,
      ...input,
    }),
  );
}

describe('buildSignatureConfirmPageModel', () => {
  it('keeps the network an address is on when it is not the one signed on (where a bridge is received)', () => {
    const model = buildSignatureConfirmPageModel({
      kind: 'transaction',
      display: {
        title: 'Bridge',
        components: [
          addressComponent(OTHER, {
            label: 'Received address',
            networkId: 'evm--10',
          }),
          addressComponent(CONTRACT),
        ],
        alerts: [],
      },
      parseType: 'swap',
      networkId: 'evm--1',
      accountAddress: OWN,
      origin: 'https://app.example.org',
      toAddress: CONTRACT,
      hasTxData: true,
    });
    const rows = [...model.rows, ...model.more].flatMap((row) =>
      row.kind === 'address' ? [[row.address, row.networkId]] : [],
    );
    expect(rows).toContainEqual([OTHER, 'evm--10']);
    expect(rows).toContainEqual([CONTRACT, undefined]);
  });

  it('has a reviewed page for every fixture', () => {
    expect(new Set(Object.keys(EXPECTED))).toEqual(
      new Set(fixtures.map((fixture) => fixture.name)),
    );
  });

  it.each(fixtures.map((fixture) => [fixture.name, fixture] as const))(
    'lays out %s',
    (name, fixture) => {
      const { input, ...expected } = EXPECTED[name];
      expect(
        summarize(
          buildSignatureConfirmPageModel({ ...toInput(fixture), ...input }),
        ),
      ).toEqual(expected);
    },
  );

  it.each(fixtures.map((fixture) => [fixture.name, fixture] as const))(
    'keeps everything on the page for a device to be checked against: %s (S6.1)',
    (name, fixture) => {
      const { input, ...expected } = EXPECTED[name];
      const onDevice = summarize(
        buildSignatureConfirmPageModel({
          ...toInput(fixture),
          ...input,
          isDeviceSigned: true,
        }),
      );
      expect(onDevice.more).toEqual([]);
      expect([...onDevice.rows].toSorted()).toEqual(
        [...expected.rows, ...expected.more].toSorted(),
      );
    },
  );

  it('reads what a multisig does from the call that submits it (T5.13)', () => {
    const word = (hex: string) => hex.padStart(64, '0');
    const exec = (value: string, operation: string) =>
      `0x6a761202${word(OTHER.slice(2).toLowerCase())}${word(value)}${word('140')}${word(operation)}${word('0')}`;
    const rows = (callData: string | undefined) =>
      page([addressComponent(OWN), addressComponent(CONTRACT)], {
        parseType: 'pushMultiSignature',
        callData,
      }).rows;
    expect(rows(exec('0', '1'))).toEqual([
      'network',
      'operation DELEGATECALL',
      'counterparty 0x7099…',
      'fee',
      'from',
      'data',
    ]);
    expect(rows(exec('de0b6b3a7640000', '0'))).toEqual([
      'network',
      'operation CALL',
      'counterparty 0x7099…',
      'nativeValue 1000000000000000000',
      'fee',
      'from',
      'data',
    ]);
    // Anything else says nothing: another call, an operation Safe doesn't have, an address that isn't one, no data.
    const unread = ['network', 'fee', 'from', 'data'];
    expect(rows(exec('0', '1').replace('6a761202', 'a9059cbb'))).toEqual(
      unread,
    );
    expect(rows(exec('0', '2'))).toEqual(unread);
    expect(rows(`0x6a761202${'f'.repeat(64 * 5)}`)).toEqual(unread);
    expect(rows(undefined)).toEqual(unread);
    // The multisig reads its address's low 20 bytes, whatever stands above them.
    expect(
      rows(
        exec('0', '1').replace(
          `0x6a761202${'0'.repeat(24)}`,
          `0x6a761202${'f'.repeat(24)}`,
        ),
      ),
    ).toEqual(rows(exec('0', '1')));
  });

  it('reads a multisig signature’s call however its amount and address are written (T5.12)', () => {
    const rows = (message: Record<string, unknown>) =>
      page([addressComponent(CONTRACT)], {
        kind: 'message',
        parseType: 'multiSignature',
        messageFormat: 'typedData',
        typedData: {
          primaryType: 'SafeTx',
          domain: { chainId: '1', verifyingContract: CONTRACT },
          types: {},
          message: { data: '0x', operation: '0', ...message },
        } as ISignatureConfirmPageInput['typedData'],
      }).rows;
    const canonical = rows({ to: OTHER, value: '1000000000000000000' });
    expect(canonical).toContain('counterparty 0x7099…');
    expect(canonical).toContain('nativeValue 1000000000000000000');
    // EIP-712 signs these the same: a hex value and an address padded to 32 bytes.
    expect(
      rows({
        to: `0x${OTHER.slice(2).toLowerCase().padStart(64, '0')}`,
        value: '0xde0b6b3a7640000',
      }),
    ).toEqual(canonical);
    // What can't be read still shows, as it was written.
    expect(rows({ to: OTHER, value: 'lots' })).toContain('nativeValue lots');
  });

  it('offers the explorer where the server does, and for what the app adds itself', () => {
    const build = (
      components: IDisplayComponent[],
      parseType: ISignatureConfirmPageInput['parseType'],
    ) =>
      buildSignatureConfirmPageModel({
        kind: 'transaction',
        display: { title: '', alerts: [], components },
        parseType,
        networkId: 'evm--1',
        accountAddress: OWN,
        origin: 'https://app.example.org',
        toAddress: CONTRACT,
        hasTxData: true,
      });
    const addresses = (model: ISignatureConfirmPageModel) =>
      [...model.rows, ...model.more].flatMap((row) =>
        row.kind === 'address' ? [[row.role, Boolean(row.isNavigable)]] : [],
      );
    // The server's addresses, as it says.
    for (const isNavigable of [true, false]) {
      expect(
        addresses(
          build(
            [addressComponent(OWN), addressComponent(OTHER, { isNavigable })],
            'approveToken',
          ),
        ),
      ).toEqual([['spender', isNavigable]]);
    }
    // The address the request calls, which the app adds where nobody else is named.
    expect(addresses(build([addressComponent(OWN)], 'unknown'))).toEqual([
      ['contract', true],
    ]);
  });

  it('follows the server role over the address it matches', () => {
    expect(
      page(
        [
          addressComponent(OWN),
          addressComponent(CONTRACT, {
            role: 'spender' as EParseTxComponentRole,
          }),
        ],
        {
          parseType: 'approveToken',
        },
      ).rows,
    ).toEqual(['network', 'fee', 'from', 'spender 0x3C44…']);
  });

  it('keeps only a critical tag as a risk', () => {
    expect(
      page(
        [
          addressComponent(OTHER, {
            tags: [
              { value: 'Initial interact', displayType: 'warning' },
              { value: 'EOA', displayType: 'critical' },
              { value: '', displayType: 'success' },
            ],
          }),
        ],
        { parseType: 'approveToken', toAddress: undefined },
      ).rows,
    ).toEqual([
      'network',
      'fee',
      'from',
      'spender 0x7099… [Initial interact, EOA!]',
    ]);
  });

  it('marks in amber only the tag the server names as the risk, and leads the details with its address', () => {
    const tags = [
      {
        value: 'Suspicious address',
        displayType: 'warning' as const,
        isRiskReason: true,
      },
      { value: 'Initial Transfer', displayType: 'warning' as const },
    ];
    expect(
      page([addressComponent(OTHER, { tags })], { parseType: 'send' }).rows,
    ).toContain('recipient 0x7099… [Suspicious address?, Initial Transfer]');
  });

  it('keeps the mark the server gives a contract before its name (OK-69388)', () => {
    const model = buildSignatureConfirmPageModel({
      kind: 'transaction',
      display: {
        title: 'Swap',
        components: [
          addressComponent(CONTRACT, {
            tags: [
              {
                value: 'Uniswap V3: Router',
                displayType: 'default',
                icon: 'CodeBracketsOutline',
              },
              { value: 'Verified', displayType: 'success' },
            ],
          }),
        ],
        alerts: [],
      },
      parseType: 'unknown',
      networkId: 'evm--1',
      accountAddress: OWN,
      origin: 'https://app.example.org',
      toAddress: CONTRACT,
      hasTxData: true,
    });
    const tags = model.rows.flatMap((row) =>
      row.kind === 'address' ? row.tags : [],
    );
    expect(tags).toEqual([
      {
        text: 'Uniswap V3: Router',
        tone: 'neutral',
        icon: 'CodeBracketsOutline',
      },
      { text: 'Verified', tone: 'neutral' },
    ]);
  });

  it('keeps a contract flagged amber on the page too', () => {
    expect(
      page([
        addressComponent(CONTRACT, {
          tags: [
            {
              value: 'Suspicious contract',
              displayType: 'warning',
              isRiskReason: true,
            },
          ],
        }),
      ]),
    ).toMatchObject({
      rows: [
        'network',
        'fee',
        'from',
        'contract 0x3C44… [Suspicious contract?]',
      ],
      more: ['data'],
    });
  });

  it('keeps a contract flagged red on the page instead of folding it', () => {
    const tags = [
      { value: 'Malicious address', displayType: 'critical' as const },
      { value: 'Initial interact', displayType: 'warning' as const },
    ];
    const flaggedRow =
      'contract 0x3C44… [Malicious address!, Initial interact]';
    expect(page([addressComponent(CONTRACT, { tags })])).toMatchObject({
      rows: ['network', 'fee', 'from', flaggedRow],
      more: ['data'],
    });
    // It comes after what an approval is about.
    expect(
      page([addressComponent(OTHER), addressComponent(CONTRACT, { tags })], {
        parseType: 'approveToken',
      }).rows.slice(-2),
    ).toEqual(['spender 0x7099…', flaggedRow]);
    // The wallet's own send drops its other details, but not this.
    expect(
      page(
        [
          addressComponent(OTHER),
          addressComponent(CONTRACT, {
            tags,
            role: 'contract' as unknown as EParseTxComponentRole,
          }),
        ],
        { parseType: 'send', origin: undefined, toAddress: OTHER },
      ),
    ).toMatchObject({
      rows: ['network', 'fee', 'from', 'recipient 0x7099…', flaggedRow],
      more: ['data'],
    });
  });

  it('puts every contract the server lists on the page, whatever the request changes, and folds how it is done', () => {
    const contract = addressComponent(CONTRACT, {
      tags: [
        { value: 'OpenSea', displayType: 'default' },
        { value: 'Initial interact', displayType: 'warning' },
      ],
    });
    // What the swap fixture's simulation says it changes.
    const changes =
      fixtures
        .find((item) => item.name === 'swap_self')
        ?.reply.data?.display?.components.filter(
          (component) => component.type === EParseTxComponentType.Simulation,
        ) ?? [];
    for (const components of [[...changes, contract], [contract]]) {
      expect(page(components)).toMatchObject({
        rows: [
          'network',
          'fee',
          'from',
          'contract 0x3C44… [OpenSea, Initial interact]',
        ],
        more: ['data'],
      });
    }
  });

  it('names the address a request calls only where nobody else is named', () => {
    // A swap's own call, with nothing it names: the address it calls is who it deals with.
    expect(page([]).rows).toEqual([
      'network',
      'fee',
      'from',
      'contract 0x3C44…',
    ]);
    // An approval names its spender: the address it calls, the token, is left out, as today's page leaves it.
    expect(
      page([addressComponent(OTHER)], { parseType: 'approveToken' }),
    ).toMatchObject({
      rows: ['network', 'fee', 'from', 'spender 0x7099…'],
      more: ['data'],
    });
  });

  it('keeps an account that comes back later as the other side', () => {
    expect(
      page([addressComponent(OWN), addressComponent(OWN)], {
        parseType: 'send',
        toAddress: undefined,
      }).rows,
    ).toEqual(['network', 'fee', 'from', 'recipient 0xf39F…']);
  });

  it('says the rent once, whether or not the reading shows the coin going out', () => {
    const fixture = fixtures.find(
      (item) => item.name === 'sol_rent',
    ) as IFixture;
    const input = toInput(fixture);
    // The reading with the coin going out by `amount`, or without that line.
    const withCoin = (amount?: string) =>
      summarize(
        buildSignatureConfirmPageModel({
          ...input,
          accountRent: { amount: '0.00148844', symbol: 'SOL' },
          display: input.display && {
            ...input.display,
            components: input.display.components.map((component) =>
              component.type === EParseTxComponentType.Assets
                ? {
                    ...component,
                    assets: component.assets.flatMap((asset) => {
                      if (
                        asset.type !== EParseTxComponentType.Token ||
                        !asset.token.info.isNative
                      ) {
                        return [asset];
                      }
                      return amount ? [{ ...asset, amountParsed: amount }] : [];
                    }),
                  }
                : component,
            ),
          },
        }),
      );
    const without = withCoin();
    expect(without.hero).toEqual(['−0.005 USDC']);
    expect(without.rows).toContain('rent 0.00148844 SOL');
    const other = withCoin('0.00203928');
    expect(other.hero).toEqual(['−0.005 USDC', '−0.00203928 SOL']);
    expect(other.rows.filter((row) => row.startsWith('rent'))).toEqual([]);
  });

  it('folds MEV protection under Show more ahead of the data, and keeps it on the page where nothing folds', () => {
    expect(page([], { hasMevProtection: true })).toMatchObject({
      rows: ['network', 'fee', 'from', 'contract 0x3C44…'],
      more: ['mev', 'data'],
    });
    expect(
      page([], { hasMevProtection: true, isDeviceSigned: true }),
    ).toMatchObject({
      rows: ['network', 'fee', 'from', 'contract 0x3C44…', 'mev', 'data'],
      more: [],
    });
  });

  it('keeps the wallet’s own send and revoke their data row, which holds the nonce, where a site’s request has it', () => {
    const walletOwn = (
      parseType: string,
      input: Partial<ISignatureConfirmPageInput>,
    ) =>
      page([addressComponent(OTHER)], {
        parseType,
        origin: undefined,
        toAddress: OTHER,
        ...input,
      }).more;
    for (const parseType of ['send', 'revokeApproval']) {
      expect(walletOwn(parseType, {})).toEqual(['data']);
      expect(walletOwn(parseType, { isNonceEditable: true })).toEqual(['data']);
      // A network with neither (Solana, Tron…) folds nothing.
      expect(walletOwn(parseType, { hasTxData: false })).toEqual([]);
      expect(
        walletOwn(parseType, { hasTxData: false, isNonceEditable: true }),
      ).toEqual(['data']);
    }
    expect(page([], { isNonceEditable: true }).more).toEqual(['data']);
  });

  it('previews the wallet send from its form as the read page lays it out', () => {
    const preview = (input: {
      hasTxData?: boolean;
      isNonceEditable?: boolean;
      isDeviceSigned?: boolean;
    }) =>
      summarize(
        buildWalletSendPreviewModel({
          networkId: 'evm--1',
          tokenInfo: {
            address: '',
            decimals: 18,
            isNative: true,
            logoURI: '',
            name: 'Ethereum',
            symbol: 'ETH',
          },
          amount: '0.0001',
          toAddress: OTHER,
          ...input,
        }),
      );
    expect(preview({ hasTxData: true })).toEqual({
      title: 'send',
      hero: ['−0.0001 ETH'],
      // The read page adds the recipient's tags, as for a token send.
      rows: ['network', 'fee', 'from', 'recipient 0x7099…'],
      more: ['data'],
    });
    // The data row is where the read page has it: none on a network with neither, on the page for a device to check.
    expect(preview({}).more).toEqual([]);
    expect(preview({ isNonceEditable: true }).more).toEqual(['data']);
    expect(preview({ hasTxData: true, isDeviceSigned: true })).toMatchObject({
      rows: ['network', 'fee', 'from', 'recipient 0x7099…', 'data'],
      more: [],
    });
  });

  it("carries the price the wallet send's form showed, for the amount's worth before the request is read", () => {
    const tokenInfo = {
      address: '',
      decimals: 18,
      isNative: true,
      logoURI: '',
      name: 'Ethereum',
      symbol: 'ETH',
    };
    const known = getWalletSendPreview({
      transferPayload: {
        amountToSend: '0.0008',
        isMaxSend: false,
        isNFT: false,
        originalRecipient: OTHER,
        tokenInfo,
        tokenPrice: '1553.35',
      },
    });
    expect(known?.price).toBe('1553.35');
    const priceOf = (price?: string) => {
      const line = buildWalletSendPreviewModel({
        networkId: 'evm--42161',
        tokenInfo,
        amount: '0.0008',
        toAddress: OTHER,
        price,
      }).hero[0];
      return line.kind === 'asset' &&
        line.asset.type === EParseTxComponentType.Token
        ? line.asset.token.price
        : undefined;
    };
    expect(priceOf(known?.price)).toBe(1553.35);
    // A form that knew no price leaves the worth to the read request.
    expect(priceOf(undefined)).toBe(0);
  });

  it("keeps the image the wallet send's form showed once its request is read", () => {
    const formToken = {
      address: '',
      decimals: 18,
      isNative: true,
      logoURI: 'list-eth.png',
      name: 'Ethereum',
      symbol: 'ETH',
    };
    const preview = buildWalletSendPreviewModel({
      networkId: 'evm--81457',
      tokenInfo: { ...formToken, logoURI: 'chain.png' },
      amount: '0.0001',
      toAddress: OTHER,
    });
    const read = (
      asset: ISignatureConfirmPageAsset,
    ): ISignatureConfirmPageModel => ({
      ...preview,
      hero: [{ kind: 'asset', asset }],
    });
    const imageOf = (model: ISignatureConfirmPageModel) => {
      const line = model.hero[0];
      if (line.kind !== 'asset') return undefined;
      if (line.asset.type === EParseTxComponentType.InternalAssets) {
        return line.asset.icon;
      }
      if (line.asset.type === EParseTxComponentType.Token) {
        return line.asset.token.info.logoURI;
      }
      return undefined;
    };
    const internal = (symbol: string): ISignatureConfirmPageAsset => ({
      type: EParseTxComponentType.InternalAssets,
      label: '',
      name: symbol,
      icon: 'parsed-native.png',
      symbol,
      amount: '0.0001',
      amountParsed: '0.0001',
      networkId: 'evm--81457',
    });
    const token = (
      address: string,
      isNative?: boolean,
    ): ISignatureConfirmPageAsset => ({
      type: EParseTxComponentType.Token,
      label: '',
      token: {
        info: { ...formToken, address, isNative, logoURI: 'parsed.png' },
        balance: '0',
        balanceParsed: '0',
        fiatValue: '0',
        price: 0,
      },
      amount: '0.0001',
      amountParsed: '0.0001',
      networkId: 'evm--81457',
      showNetwork: false,
    });
    // A chain's own coin read as an internal asset, or as a token with no address: the form's image stays.
    expect(
      imageOf(keepWalletSendTokenImage(read(internal('ETH')), formToken)),
    ).toBe('list-eth.png');
    expect(imageOf(keepWalletSendTokenImage(read(token('')), formToken))).toBe(
      'list-eth.png',
    );
    // Another asset keeps its own.
    const other = read(internal('WETH'));
    expect(keepWalletSendTokenImage(other, formToken)).toBe(other);
    const contract = read(token('0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2'));
    expect(keepWalletSendTokenImage(contract, formToken)).toBe(contract);
  });

  it("keeps the worth the wallet send's form showed where the app reads the request itself", () => {
    // A network the parse request shows nothing for: the app's own decoder reads the send, and its line names no price.
    const formToken = {
      address: '',
      decimals: 7,
      isNative: true,
      logoURI: 'coin.png',
      name: 'Stellar',
      symbol: 'XLM',
    };
    const networkId = 'stellar--mainnet';
    const known = { networkId, tokenInfo: formToken, price: '0.25' };
    const preview = buildWalletSendPreviewModel({
      networkId,
      tokenInfo: formToken,
      amount: '4',
      toAddress: OTHER,
      price: known.price,
    });
    const read = (
      asset: ISignatureConfirmPageAsset,
    ): ISignatureConfirmPageModel => ({
      ...preview,
      hero: [{ kind: 'asset', asset }],
    });
    const priceOf = (model: ISignatureConfirmPageModel) => {
      const line = model.hero[0];
      if (line.kind !== 'asset') return undefined;
      if (line.asset.type === EParseTxComponentType.InternalAssets) {
        return line.asset.price;
      }
      if (line.asset.type === EParseTxComponentType.Token) {
        return line.asset.token.price;
      }
      return undefined;
    };
    const internal = (
      overrides?: Partial<IDisplayComponentInternalAssets>,
    ): ISignatureConfirmPageAsset => ({
      type: EParseTxComponentType.InternalAssets,
      label: '',
      name: 'Stellar',
      icon: 'coin.png',
      symbol: 'XLM',
      amount: '',
      amountParsed: '4',
      transferDirection: ETransferDirection.Out,
      tokenIdOnNetwork: '',
      isNative: true,
      ...overrides,
    });
    // The preview showed the worth; the read line goes on showing it.
    expect(priceOf(preview)).toBe(0.25);
    expect(priceOf(keepWalletSendPrice(read(internal()), known))).toBe('0.25');
    // A chain's own coin can be named by its denomination, and a decoder can leave out which token it read.
    expect(
      priceOf(
        keepWalletSendPrice(
          read(internal({ tokenIdOnNetwork: 'basecoin' })),
          known,
        ),
      ),
    ).toBe('0.25');
    expect(
      priceOf(
        keepWalletSendPrice(
          read(internal({ tokenIdOnNetwork: undefined, isNative: undefined })),
          known,
        ),
      ),
    ).toBe('0.25');

    // A token is the form's only at the form's address.
    const formIssued = {
      ...formToken,
      address: 'USDC:GFORMISSUER',
      isNative: false,
      symbol: 'USDC',
    };
    const knownIssued = { networkId, tokenInfo: formIssued, price: '1' };
    const issued = (tokenIdOnNetwork: string) =>
      read(internal({ symbol: 'USDC', isNative: false, tokenIdOnNetwork }));
    expect(
      priceOf(keepWalletSendPrice(issued(formIssued.address), knownIssued)),
    ).toBe('1');
    const lookalike = issued('USDC:GOTHERISSUER');
    expect(keepWalletSendPrice(lookalike, knownIssued)).toBe(lookalike);

    // Nothing else takes the form's price: another asset, the coin beside a token of its symbol, an NFT.
    const other = read(internal({ symbol: 'AQUA', isNative: false }));
    expect(keepWalletSendPrice(other, known)).toBe(other);
    const coin = read(internal({ symbol: 'USDC', isNative: true }));
    expect(keepWalletSendPrice(coin, knownIssued)).toBe(coin);
    const nft = read(internal({ isNFT: true }));
    expect(keepWalletSendPrice(nft, known)).toBe(nft);
    // A form that knew no price has none to keep.
    const unpriced = read(internal());
    for (const price of [undefined, '', '0', 'NaN']) {
      expect(
        keepWalletSendPrice(unpriced, {
          networkId,
          tokenInfo: formToken,
          price,
        }),
      ).toBe(unpriced);
    }
    // A line the parse request read keeps what that request says of its price, with or without one.
    const parsed = read({
      type: EParseTxComponentType.Token,
      label: '',
      token: {
        info: formToken,
        balance: '0',
        balanceParsed: '0',
        fiatValue: '0',
        price: 0,
      },
      amount: '4',
      amountParsed: '4',
      networkId: 'stellar--mainnet',
      showNetwork: false,
    });
    expect(keepWalletSendPrice(parsed, known)).toBe(parsed);
  });

  describe("the wallet send form's price goes only to the line of the form's token", () => {
    const line = (
      overrides?: Partial<IDisplayComponentInternalAssets>,
    ): ISignatureConfirmPageHero => ({
      kind: 'asset',
      asset: {
        type: EParseTxComponentType.InternalAssets,
        label: '',
        name: '',
        icon: '',
        symbol: 'USDC',
        amount: '',
        amountParsed: '4',
        transferDirection: ETransferDirection.Out,
        ...overrides,
      },
    });
    const token = (
      overrides?: Partial<IDisplayComponentToken['token']['info']>,
    ) => ({
      address: CONTRACT,
      decimals: 6,
      isNative: false,
      logoURI: '',
      name: '',
      symbol: 'USDC',
      ...overrides,
    });
    // The price each line shows after the form's is kept, in the lines' order.
    const pricesKept = (
      known: Parameters<typeof keepWalletSendPrice>[1],
      hero: ISignatureConfirmPageHero[],
    ) => {
      const preview = buildWalletSendPreviewModel({
        networkId: known.networkId,
        tokenInfo: known.tokenInfo,
        amount: '4',
        toAddress: OTHER,
        price: known.price,
      });
      return keepWalletSendPrice({ ...preview, hero }, known).hero.map(
        (shown) =>
          shown.kind === 'asset' &&
          shown.asset.type === EParseTxComponentType.InternalAssets
            ? shown.asset.price
            : undefined,
      );
    };

    it('a token only at its address, never by its symbol alone', () => {
      const known = { networkId: 'evm--1', tokenInfo: token(), price: '1' };
      expect(
        pricesKept(known, [
          // The form's token, its address in another case: this network's addresses are the same in any case.
          line({ tokenIdOnNetwork: CONTRACT.toLowerCase() }),
          // Another issuer's token of the same symbol.
          line({ tokenIdOnNetwork: OTHER }),
          // Lines that name no address are no token's, whatever they are called.
          line({ tokenIdOnNetwork: undefined }),
          line({ tokenIdOnNetwork: '', isNative: false }),
          // The network's coin, were it called the same and given the address.
          line({ tokenIdOnNetwork: CONTRACT, isNative: true }),
          // The same address on another network is another token.
          line({ tokenIdOnNetwork: CONTRACT, networkId: 'evm--10' }),
          // The coin that pays beside it.
          line({ symbol: 'ETH', tokenIdOnNetwork: '', isNative: true }),
        ]),
      ).toEqual([
        '1',
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
      ]);
    });

    it("an address by its letters' case where the network tells addresses apart by it", () => {
      const known = {
        networkId: 'tron--0x2b6653dc',
        tokenInfo: token({ address: 'TFormTokenAddressAbC' }),
        price: '1',
      };
      expect(
        pricesKept(known, [
          line({ tokenIdOnNetwork: 'TFormTokenAddressAbC' }),
          line({ tokenIdOnNetwork: 'TFORMTOKENADDRESSABC' }),
          line({ tokenIdOnNetwork: 'tformtokenaddressabc' }),
        ]),
      ).toEqual(['1', undefined, undefined]);
    });

    it("the network's coin by the decoder's mark, and an unmarked line only where it names no other token", () => {
      const coin = { networkId: 'evm--1', price: '3000' };
      const known = {
        ...coin,
        tokenInfo: token({ address: '', isNative: true, symbol: 'ETH' }),
      };
      expect(
        pricesKept(known, [
          line({ symbol: 'ETH', tokenIdOnNetwork: '', isNative: true }),
          // A decoder can leave out which token it read.
          line({ symbol: 'ETH' }),
          // A token named after the coin, at an address of its own.
          line({ symbol: 'ETH', tokenIdOnNetwork: CONTRACT }),
          line({ symbol: 'ETH', tokenIdOnNetwork: CONTRACT, isNative: false }),
        ]),
      ).toEqual(['3000', '3000', undefined, undefined]);

      // A coin that goes by its denomination: an unmarked line is the coin at that denomination only.
      const denominated = {
        ...coin,
        networkId: 'cosmos--testchain-1',
        tokenInfo: token({
          address: 'basecoin',
          isNative: true,
          symbol: 'COIN',
        }),
      };
      expect(
        pricesKept(denominated, [
          line({ symbol: 'COIN', tokenIdOnNetwork: 'basecoin' }),
          line({ symbol: 'COIN', tokenIdOnNetwork: 'ibc/OTHERCOIN' }),
          line({
            symbol: 'COIN',
            tokenIdOnNetwork: 'ibc/OTHERCOIN',
            isNative: true,
          }),
        ]),
      ).toEqual(['3000', undefined, '3000']);
    });
  });

  it('leads a speed-up with the pending send, and a cancel with the send it stops', () => {
    const replace = (isCancel: boolean, withSend = true) =>
      summarize(
        buildReplaceTxPageModel({
          networkId: 'evm--1',
          isCancel,
          send: withSend
            ? {
                tokenInfo: {
                  address: '',
                  decimals: 0,
                  isNative: true,
                  logoURI: '',
                  name: 'Ethereum',
                  symbol: 'ETH',
                },
                amount: '0.25',
                toAddress: OTHER,
              }
            : undefined,
        }),
      );
    // T2.9 SpeedUp
    expect(replace(false)).toEqual({
      title: 'speedUp',
      hero: ['−0.25 ETH'],
      rows: ['network', 'fee', 'from', 'recipient 0x7099…', 'nonce'],
      more: [],
    });
    // T5.10 CancelTx
    expect(replace(true)).toEqual({
      title: 'cancelTransaction',
      hero: ['cancel 0.25 ETH to 0x7099…'],
      rows: ['network', 'fee', 'from', 'nonce'],
      more: [],
    });
    // A pending send that moves nothing the app can show (a contract call) keeps only its rows.
    expect(replace(false, false)).toEqual({
      title: 'speedUp',
      hero: [],
      rows: ['network', 'fee', 'from', 'nonce'],
      more: [],
    });
  });

  it("names a speed-up's recipient with the tags its send's reading gave it", () => {
    const toTags = findAddressTags({
      components: [
        addressComponent(OWN),
        addressComponent(OTHER.toLowerCase(), {
          tags: [{ value: 'Transferred', displayType: 'default' }],
        }),
      ],
      address: OTHER,
    });
    expect(toTags).toEqual([{ text: 'Transferred', tone: 'neutral' }]);
    expect(findAddressTags({ components: undefined, address: OTHER })).toEqual(
      [],
    );
    expect(
      summarize(
        buildReplaceTxPageModel({
          networkId: 'evm--1',
          isCancel: false,
          send: {
            tokenInfo: {
              address: '',
              decimals: 0,
              isNative: true,
              logoURI: '',
              name: 'Ethereum',
              symbol: 'ETH',
            },
            amount: '0.25',
            toAddress: OTHER,
            toTags,
          },
        }),
      ).rows,
    ).toEqual([
      'network',
      'fee',
      'from',
      'recipient 0x7099… [Transferred]',
      'nonce',
    ]);
  });

  it('adds up a bulk send at the top when the server gives no simulation', () => {
    const input = toInput(
      fixtures.find((fixture) => fixture.name === 'bulk_send') as IFixture,
    );
    const withoutSimulation = {
      ...input,
      display: input.display
        ? {
            ...input.display,
            components: input.display.components.filter(
              (component) =>
                component.type !== EParseTxComponentType.Simulation,
            ),
          }
        : input.display,
    };
    const { hero, recipients } = summarize(
      buildSignatureConfirmPageModel(withoutSimulation),
    );
    expect(hero).toEqual(['−0.00005 ETH']);
    expect(recipients).toEqual(EXPECTED.bulk_send.recipients);
  });

  it('lays out a send the app read itself to several addresses as a bulk send', () => {
    const amount = (amountParsed: string): IDisplayComponent => ({
      type: EParseTxComponentType.InternalAssets,
      label: 'Asset',
      name: 'Litecoin',
      icon: '',
      symbol: 'LTC',
      amount: '',
      amountParsed,
      networkId: 'ltc--0',
      isNFT: false,
      transferDirection: ETransferDirection.Out,
    });
    const to = (address: string): IDisplayComponent => ({
      type: EParseTxComponentType.Address,
      label: 'To',
      address,
      tags: [],
      highlight: true,
    });
    const local: Partial<ISignatureConfirmPageInput> = {
      isLocalParsed: true,
      parseType: 'send',
      networkId: 'ltc--0',
      accountAddress: 'MOwnAccount',
      origin: undefined,
      toAddress: undefined,
      hasTxData: false,
    };
    const account: IDisplayComponent = {
      type: EParseTxComponentType.Address,
      label: 'Account address',
      address: 'MOwnAccount',
      tags: [],
    };
    const { hero, rows, recipients, more } = page(
      [
        account,
        amount('0.01'),
        amount('0.02'),
        to('ltc1qfirst'),
        to('ltc1qsecond'),
      ],
      local,
    );
    expect({ hero, rows, recipients, more }).toEqual({
      hero: ['−0.03 LTC'],
      rows: ['network', 'fee', 'from'],
      recipients: ['ltc1qf… 0.01 LTC', 'ltc1qs… 0.02 LTC'],
      more: [],
    });
    // One address, or amounts that don't each have one, stay a plain send.
    expect(
      page([account, amount('0.01'), to('ltc1qfirst')], local).hero,
    ).toEqual(['−0.01 LTC']);
    expect(
      page([account, amount('0.01'), amount('0.02'), to('ltc1qfirst')], local)
        .hero,
    ).toEqual(['−0.01 LTC', '−0.02 LTC']);
  });

  it('keeps a Lightning payment to its one payee: the account row the app adds is not a second one', () => {
    const invoice = `lnbc10n1${'q'.repeat(270)}`;
    const components = (accountRole?: EParseTxComponentRole) =>
      [
        {
          type: EParseTxComponentType.Address,
          role: accountRole,
          label: 'Account address',
          // A Lightning account is kept under a Bitcoin address, and its transaction names no signer to match it by.
          address: 'bc1qlightningaccount',
          tags: [],
          showAccountName: true,
        },
        {
          type: EParseTxComponentType.InternalAssets,
          label: 'Asset',
          name: 'SATS',
          icon: '',
          symbol: 'sats',
          amount: '',
          amountParsed: '1',
          isNFT: false,
          transferDirection: ETransferDirection.Out,
        },
        {
          type: EParseTxComponentType.Address,
          label: 'To',
          address: invoice,
          tags: [],
          highlight: true,
        },
      ] as IDisplayComponent[];
    const lightning: Partial<ISignatureConfirmPageInput> = {
      isLocalParsed: true,
      parseType: 'send',
      networkId: 'lightning--0',
      accountAddress: '',
      origin: undefined,
      toAddress: undefined,
      hasTxData: false,
    };
    const { hero, rows } = page(
      components(EParseTxComponentRole.Account),
      lightning,
    );
    expect(hero).toEqual(['−1 sats']);
    expect(rows).toEqual(['network', 'fee', 'from', 'recipient lnbc10…']);
    // The row unnamed, as it was: its Bitcoin address read as who is paid.
    expect(
      page(components(), lightning).rows.filter((row) =>
        row.startsWith('recipient '),
      ),
    ).toHaveLength(2);
  });

  it('counts only who is paid in a send to several the app read itself, whatever address its account row has', () => {
    const amount = (amountParsed: string): IDisplayComponent => ({
      type: EParseTxComponentType.InternalAssets,
      label: 'Asset',
      name: 'Litecoin',
      icon: '',
      symbol: 'LTC',
      amount: '',
      amountParsed,
      networkId: 'ltc--0',
      isNFT: false,
      transferDirection: ETransferDirection.Out,
    });
    const to = (address: string): IDisplayComponent => ({
      type: EParseTxComponentType.Address,
      label: 'To',
      address,
      tags: [],
      highlight: true,
    });
    const components: IDisplayComponent[] = [
      {
        type: EParseTxComponentType.Address,
        role: EParseTxComponentRole.Account,
        label: 'Account address',
        address: 'MAddressTheSignerIsNot',
        tags: [],
      },
      amount('0.01'),
      amount('0.02'),
      to('ltc1qfirst'),
      to('ltc1qsecond'),
    ];
    const local: Partial<ISignatureConfirmPageInput> = {
      isLocalParsed: true,
      parseType: 'send',
      networkId: 'ltc--0',
      accountAddress: 'MOwnAccount',
      origin: undefined,
      toAddress: undefined,
      hasTxData: false,
    };
    const { hero, recipients } = page(components, local);
    expect(hero).toEqual(['−0.03 LTC']);
    expect(recipients).toEqual(['ltc1qf… 0.01 LTC', 'ltc1qs… 0.02 LTC']);
    // A server row kept beside the app's own reading for the address it flags can carry the account's name too. It is
    // no payee and takes no amount: counted as one, it left the amounts apart from their addresses.
    const withServerRow = page(
      [
        ...components,
        {
          type: EParseTxComponentType.Address,
          role: EParseTxComponentRole.Account,
          label: 'Address',
          address: 'ltc1qflaggedbytheserver',
          tags: [],
        },
      ],
      local,
    );
    expect(withServerRow.hero).toEqual(['−0.03 LTC']);
    expect(withServerRow.recipients).toEqual([
      'ltc1qf… 0.01 LTC',
      'ltc1qs… 0.02 LTC',
    ]);
  });

  describe('the coin a Jetton send attaches (OK-70349)', () => {
    const OWN_ACCOUNT = 'UQOwnAccount';
    const PAYEE = 'UQPayee';
    const OWN_JETTON_WALLET = 'EQOwnJettonWallet';
    const account = addressComponent(OWN_ACCOUNT, {
      role: EParseTxComponentRole.Account,
      label: 'Account address',
    });
    const usdt = (amountParsed: string): IDisplayComponent => ({
      type: EParseTxComponentType.InternalAssets,
      label: 'Asset',
      name: 'Tether USD',
      icon: '',
      symbol: 'USD₮',
      amount: '',
      amountParsed,
      isNFT: false,
      transferDirection: ETransferDirection.Out,
      tokenIdOnNetwork: 'EQJettonMaster',
      isNative: false,
    });
    const attached: IDisplayComponent = {
      type: EParseTxComponentType.InternalAssets,
      label: 'Asset',
      name: 'GRAM',
      icon: '',
      symbol: 'GRAM',
      amount: '',
      amountParsed: '0.05',
      isNFT: false,
      transferDirection: ETransferDirection.Out,
      tokenIdOnNetwork: '',
      isNative: true,
      isRefundableFee: true,
    };
    const to = (address: string) =>
      addressComponent(address, { label: 'To', highlight: true });
    const toOwnJettonWallet = (
      extra: Parameters<typeof addressComponent>[1] = {},
    ) =>
      addressComponent(OWN_JETTON_WALLET, {
        role: EParseTxComponentRole.RefundableFee,
        label: 'To',
        highlight: true,
        ...extra,
      });
    // As the app reads the wallet's own send of 0.009 USD₮: the token to who is paid, and 0.05 of the coin to the
    // sender's own Jetton wallet.
    const send = [
      account,
      usdt('0.009'),
      attached,
      to(PAYEE),
      toOwnJettonWallet(),
    ];
    const walletSend: Partial<ISignatureConfirmPageInput> = {
      isLocalParsed: true,
      parseType: 'send',
      networkId: 'ton--mainnet',
      accountAddress: OWN_ACCOUNT,
      origin: undefined,
      toAddress: undefined,
      hasTxData: false,
    };

    it('says the token once, to who is paid, with the coin as a refundable fee under the network fee', () => {
      const { hero, rows, recipients, more } = page(send, walletSend);
      expect({ hero, rows, recipients, more }).toEqual({
        hero: ['−0.009 USD₮'],
        rows: [
          'network',
          'fee',
          'refundableFee 0.05 GRAM',
          'from',
          'recipient UQPaye…',
        ],
        recipients: undefined,
        more: [],
      });
    });

    it('adds up what several Jetton sends in one transaction attach, each still by the address it goes to', () => {
      const { hero, rows, recipients } = page(
        [
          account,
          usdt('1'),
          attached,
          to('UQFirst'),
          toOwnJettonWallet(),
          usdt('2'),
          attached,
          to('UQSecond'),
          toOwnJettonWallet(),
        ],
        walletSend,
      );
      expect({ hero, rows, recipients }).toEqual({
        hero: ['−3 USD₮'],
        rows: ['network', 'fee', 'refundableFee 0.1 GRAM', 'from'],
        recipients: ['UQFirs… 1 USD₮', 'UQSeco… 2 USD₮'],
      });
    });

    it('keeps a site’s request as it is read: the site picks what is attached', () => {
      const { hero, rows, recipients } = page(send, {
        ...walletSend,
        origin: 'https://app.example.org',
      });
      expect({ hero, rows, recipients }).toEqual({
        hero: ['−0.009 USD₮', '−0.05 GRAM'],
        rows: ['network', 'fee', 'from'],
        recipients: ['UQPaye… 0.009 USD₮', 'EQOwnJ… 0.05 GRAM'],
      });
    });

    it('keeps the Jetton wallet on the page when the server flags it', () => {
      const { hero, rows } = page(
        [
          account,
          usdt('0.009'),
          attached,
          to(PAYEE),
          toOwnJettonWallet({
            tags: [{ value: 'Malicious', displayType: 'critical' }],
          }),
        ],
        walletSend,
      );
      expect(hero).toEqual(['−0.009 USD₮']);
      expect(rows).toEqual([
        'network',
        'fee',
        'refundableFee 0.05 GRAM',
        'from',
        'recipient UQPaye…',
        'recipient EQOwnJ… [Malicious!]',
      ]);
    });

    it('leaves the coin as the amount sent when nothing else leaves with it', () => {
      const { hero, rows } = page(
        [account, attached, toOwnJettonWallet()],
        walletSend,
      );
      expect(hero).toEqual(['−0.05 GRAM']);
      expect(rows).toEqual(['network', 'fee', 'from', 'recipient EQOwnJ…']);
    });
  });

  it('takes one row of a server reply as the account, by the name the server gives it: who is paid still shows', () => {
    const sent: IDisplayComponent = {
      type: EParseTxComponentType.InternalAssets,
      label: 'Asset',
      name: 'Ether',
      icon: '',
      symbol: 'ETH',
      amount: '',
      amountParsed: '1',
      networkId: 'evm--1',
      isNFT: false,
      transferDirection: ETransferDirection.Out,
    };
    const named = (address: string) =>
      addressComponent(address, {
        role: EParseTxComponentRole.Account,
        label: 'Account',
      });
    const to = (address: string) => addressComponent(address, { label: 'To' });
    const server: Partial<ISignatureConfirmPageInput> = {
      isLocalParsed: false,
      parseType: 'send',
      toAddress: OTHER,
      hasTxData: false,
    };
    // The reply's own account row is left out, as the page's From row stands for it.
    expect(page([named(OWN), sent, to(OTHER)], server).rows).toEqual([
      'network',
      'fee',
      'from',
      'recipient 0x7099…',
    ]);
    // Named the account at an address the signer is not, that row alone is left out. An address after it is shown
    // even where it is the signer's own, so a mistaken name can hide no more than the row that carries it.
    expect(
      page([named(CONTRACT), sent, to(OWN), to(OTHER)], server).rows,
    ).toEqual([
      'network',
      'fee',
      'from',
      'recipient 0xf39F…',
      'recipient 0x7099…',
    ]);
  });

  it('keeps a Bitcoin signature that commits each input to its own payout out of the bulk layout', () => {
    const asset = (
      amountParsed: string,
      transferDirection: ETransferDirection,
    ): IDisplayComponent => ({
      type: EParseTxComponentType.InternalAssets,
      label: 'Asset',
      name: 'Bitcoin',
      icon: '',
      symbol: 'BTC',
      amount: '',
      amountParsed,
      networkId: 'btc--0',
      isNFT: false,
      transferDirection,
    });
    const receiveAddress = (address: string): IDisplayComponent => ({
      type: EParseTxComponentType.Address,
      label: 'Receive address',
      address,
      tags: [],
      highlight: true,
    });
    // SIGHASH_SINGLE: two inputs given up, each committed to a payout of its own, neither to this account.
    const { hero, rows, recipients } = page(
      [
        asset('0.01', ETransferDirection.Out),
        asset('0.02', ETransferDirection.Out),
        asset('0.011', ETransferDirection.In),
        asset('0.021', ETransferDirection.In),
        receiveAddress('bc1qpayoutone'),
        receiveAddress('bc1qpayouttwo'),
      ],
      {
        isLocalParsed: true,
        parseType: 'send',
        networkId: 'btc--0',
        accountAddress: 'bc1qownaccount',
        origin: 'https://market.example.org',
        toAddress: undefined,
        hasTxData: false,
      },
    );
    expect(hero).toEqual([
      '−0.01 BTC',
      '−0.02 BTC',
      '+0.011 BTC',
      '+0.021 BTC',
    ]);
    expect(recipients).toBeUndefined();
    expect(rows.filter((row) => row.startsWith('recipient '))).toHaveLength(2);
  });

  it('keeps a row to the whole message when the page shows its text in part', () => {
    const message: Partial<ISignatureConfirmPageInput> = {
      kind: 'message',
      parseType: undefined,
      networkId: 'aptos--1',
      accountAddress: '0x1',
      origin: 'https://app.example.org',
      messageFormat: 'text',
    };
    expect(page([], message).rows).not.toContain('message');
    // Aptos signs a full message around the site's words: the rest is a row away.
    expect(page([], { ...message, isMessageInPart: true }).rows).toContain(
      'message',
    );
  });

  it('keeps the title of a display the app built itself', () => {
    expect(page([], { isLocalParsed: true }).title).toBe(
      'server: Server title',
    );
    expect(page([]).title).toBe('contractInteraction');
  });

  it('names a message the server returns nothing for by what it is', () => {
    const message = (
      messageFormat: ISignatureConfirmPageInput['messageFormat'],
    ) =>
      summarize(
        buildSignatureConfirmPageModel({
          kind: 'message',
          display: undefined,
          networkId: 'evm--1',
          accountAddress: OWN,
          messageFormat,
        }),
      ).title;
    expect(message('text')).toBe('signMessage');
    expect(message('typedData')).toBe('signMessage');
    expect(message('hex')).toBe('signatureRequest');
  });
});

describe('buildSignatureConfirmPageModel · what leaves beside a simulation', () => {
  const simulation =
    fixtures
      .find((item) => item.name === 'swap_self')
      ?.reply.data?.display?.components.filter(
        (component) => component.type === EParseTxComponentType.Simulation,
      ) ?? [];
  const sent = (
    address: string,
    symbol: string,
    amountParsed: string,
  ): IDisplayComponentToken => ({
    type: EParseTxComponentType.Token,
    label: 'Send',
    token: {
      info: {
        address,
        decimals: 18,
        isNative: address === '',
        logoURI: '',
        name: symbol,
        symbol,
      },
      balance: '0',
      balanceParsed: '0',
      fiatValue: '0',
      price: 0,
    },
    amount: amountParsed,
    amountParsed,
    networkId: 'evm--42161',
    showNetwork: false,
    transferDirection: ETransferDirection.Out,
  });
  const heroOf = (components: IDisplayComponent[]) =>
    summarize(
      buildSignatureConfirmPageModel({
        kind: 'transaction',
        display: { title: 'Server title', components, alerts: [] },
        parseType: 'unknown',
        networkId: 'evm--42161',
        accountAddress: OWN,
        origin: 'https://app.example.org',
        toAddress: CONTRACT,
        hasTxData: true,
      }),
    ).hero;

  it('doesn’t repeat what the simulation already shows leaving', () => {
    expect(heroOf([...simulation, sent('', 'ETH', '0.0001')])).toEqual([
      '−0.0001 ETH',
      '+0.224065 USDC',
    ]);
  });

  it('keeps what the request sends away that the simulation doesn’t show', () => {
    expect(
      heroOf([
        ...simulation,
        sent('0xdac17f958d2ee523a2206206994597c13d831ec7', 'USDT', '5'),
      ]),
    ).toEqual(['−0.0001 ETH', '+0.224065 USDC', '−5 USDT']);
  });

  const decoded = (
    symbol: string,
    amountParsed: string,
    read: { tokenIdOnNetwork?: string; isNative?: boolean },
  ): IDisplayComponent => ({
    type: EParseTxComponentType.InternalAssets,
    label: 'Send',
    name: symbol,
    icon: '',
    symbol,
    amount: '',
    amountParsed,
    networkId: 'evm--42161',
    transferDirection: ETransferDirection.Out,
    ...read,
  });
  const simulating = (
    ...assets: IDisplayComponentSimulation['assets']
  ): IDisplayComponent => ({
    type: EParseTxComponentType.Simulation,
    label: 'Simulation',
    assets,
  });

  it('shows what is signed where the simulation shows less leaving, and what comes back under it', () => {
    expect(heroOf([...simulation, sent('', 'ETH', '0.0002')])).toEqual([
      '−0.0002 ETH (refund 0.0001)',
      '+0.224065 USDC',
    ]);
  });

  it('says nothing of a refund under a twentieth of what is signed', () => {
    expect(heroOf([...simulation, sent('', 'ETH', '0.000105')])).toEqual([
      '−0.000105 ETH',
      '+0.224065 USDC',
    ]);
  });

  it('shows what the simulation shows leaving where that is more than is signed', () => {
    expect(heroOf([...simulation, sent('', 'ETH', '0.00005')])).toEqual([
      '−0.0001 ETH',
      '+0.224065 USDC',
    ]);
  });

  it('adds up what the request signs away of one asset', () => {
    expect(
      heroOf([
        ...simulation,
        sent('', 'ETH', '0.0001'),
        sent('', 'ETH', '0.0001'),
      ]),
    ).toEqual(['−0.0002 ETH (refund 0.0001)', '+0.224065 USDC']);
  });

  it('keeps what is signed where the simulation’s amount is blank', () => {
    expect(
      heroOf([simulating(sent('', 'ETH', '')), sent('', 'ETH', '0.0002')]),
    ).toEqual(['−0.0002 ETH']);
  });

  it('matches a line the app read itself by the asset its decoder read', () => {
    expect(
      heroOf([
        ...simulation,
        decoded('ETH', '0.0002', { tokenIdOnNetwork: '', isNative: true }),
      ]),
    ).toEqual(['−0.0002 ETH (refund 0.0001)', '+0.224065 USDC']);
    // A scaled token's send, which the app reads itself beside the server's simulation, shows once.
    const token = '0xAbCdEf0000000000000000000000000000000001';
    expect(
      heroOf([
        simulating(sent(token.toLowerCase(), 'X', '5')),
        decoded('X', '5', { tokenIdOnNetwork: token, isNative: false }),
      ]),
    ).toEqual(['−5 X']);
  });

  it('adds up the simulation’s own lines of one asset leaving, with nothing signed beside them', () => {
    const usdt = '0xdac17f958d2ee523a2206206994597c13d831ec7';
    expect(
      heroOf([simulating(sent(usdt, 'USDT', '5'), sent(usdt, 'USDT', '3'))]),
    ).toEqual(['−8 USDT']);
    // One that can't be read keeps every line as it is.
    expect(
      heroOf([simulating(sent(usdt, 'USDT', '5'), sent(usdt, 'USDT', ''))]),
    ).toEqual(['−5 USDT', '− USDT']);
  });

  it('takes a simulated line of no address and no native mark for the coin', () => {
    const coin = sent('', 'TON', '0.95');
    expect(
      heroOf([
        simulating({
          ...coin,
          token: {
            ...coin.token,
            info: { ...coin.token.info, isNative: undefined },
          },
        }),
        decoded('TON', '1', { tokenIdOnNetwork: '', isNative: true }),
      ]),
    ).toEqual(['−1 TON (refund 0.05)']);
  });

  it('never takes a token named after the coin for the coin', () => {
    expect(
      heroOf([
        simulating(
          sent('0x00000000000000000000000000000000000000ff', 'ETH', '0.95'),
        ),
        decoded('ETH', '1', { tokenIdOnNetwork: '', isNative: true }),
      ]),
    ).toEqual(['−0.95 ETH', '−1 ETH']);
  });

  it('keeps a line the app read itself, which names no asset to match', () => {
    expect(
      heroOf([
        ...simulation,
        {
          type: EParseTxComponentType.InternalAssets,
          label: 'Send',
          name: 'Ether',
          icon: '',
          symbol: 'ETH',
          amount: '1',
          amountParsed: '1',
          networkId: 'evm--42161',
          transferDirection: ETransferDirection.Out,
        },
      ]),
    ).toEqual(['−0.0001 ETH', '+0.224065 USDC', '−1 ETH']);
  });
});

describe('buildTxValueLine', () => {
  const ether = {
    info: {
      address: '',
      decimals: 18,
      isNative: true,
      logoURI: '',
      name: 'Ether',
      symbol: 'ETH',
    },
    balance: '0',
    balanceParsed: '0',
    fiatValue: '0',
    price: 3000,
  };
  const withValue = (name: string, value?: string) => {
    const fixture = fixtures.find((item) => item.name === name);
    if (!fixture) throw new OneKeyLocalError(`missing fixture ${name}`);
    const input = toInput(fixture);
    return {
      ...input,
      txValue: buildTxValueLine({
        value: value ?? fixture.request.encodedTx?.value,
        nativeToken: ether,
        networkId: input.networkId,
      }),
    };
  };
  const heroOf = (input: ISignatureConfirmPageInput) =>
    summarize(buildSignatureConfirmPageModel(input)).hero;

  it('leads with the coin a call sends where the server reads no asset of it (T2.11)', () => {
    expect(heroOf(withValue('add_liquidity'))).toEqual(['−0.0001 ETH']);
  });

  it('draws the call’s own value in the simulation’s line of the coin', () => {
    // The swap's simulation shows the 0.0001 ETH the call sends leaving.
    expect(heroOf(withValue('swap_self'))).toEqual([
      '−0.0001 ETH',
      '+0.224065 USDC',
    ]);
    expect(heroOf(withValue('swap_self', '0xb5e620f48000'))).toEqual([
      '−0.0002 ETH (refund 0.0001)',
      '+0.224065 USDC',
    ]);
  });

  it('leaves the request’s own line of the coin where it names all the call sends', () => {
    expect(heroOf(withValue('send_native'))).toEqual(['−0.0001 ETH']);
  });

  it('never shows less of the coin than the call sends, where a Pay line is read short or blank', () => {
    const payOf = (amountParsed: string) => {
      const input = withValue('send_native');
      return {
        ...input,
        display: input.display && {
          ...input.display,
          components: input.display.components.map((component) =>
            component.type === EParseTxComponentType.Token
              ? { ...component, amountParsed }
              : component,
          ),
        },
      };
    };
    expect(heroOf(payOf('0.00005'))).toEqual(['−0.0001 ETH']);
    expect(heroOf(payOf(''))).toEqual(['−0.0001 ETH']);
    // Beside a simulation of less leaving, the coin's line shows the call's value and what comes back.
    const swap = withValue('swap_self', '0xb5e620f48000');
    expect(
      heroOf({
        ...swap,
        display: swap.display && {
          ...swap.display,
          components: [
            ...swap.display.components,
            ...(payOf('0.00005').display?.components.filter(
              (component) => component.type === EParseTxComponentType.Token,
            ) ?? []),
          ],
        },
      }),
    ).toEqual(['−0.0002 ETH (refund 0.0001)', '+0.224065 USDC']);
  });

  it('gives a bulk send without a simulation one total of the coin: what the call sends', () => {
    const bulkOf = (value?: string) => {
      const input = withValue('bulk_send', value);
      return {
        ...input,
        display: input.display && {
          ...input.display,
          components: input.display.components.filter(
            (component) => component.type !== EParseTxComponentType.Simulation,
          ),
        },
      };
    };
    expect(heroOf(bulkOf())).toEqual(['−0.00005 ETH']);
    expect(heroOf(bulkOf('0x5af3107a4000'))).toEqual(['−0.0001 ETH']);
    // Rows adding up to more than the call sends still leave only what it sends.
    expect(heroOf(bulkOf('0x9184e72a000'))).toEqual(['−0.00001 ETH']);
    // Rows naming the coin differently are still one total.
    const named = bulkOf();
    let isRenamed = false;
    expect(
      heroOf({
        ...named,
        display: named.display && {
          ...named.display,
          components: named.display.components.map((component) => {
            if (component.type !== EParseTxComponentType.Token || isRenamed) {
              return component;
            }
            isRenamed = true;
            return {
              ...component,
              token: {
                ...component.token,
                info: { ...component.token.info, symbol: 'Ether' },
              },
            };
          }),
        },
      }),
    ).toEqual(['−0.00005 ETH']);
    // A row that can't be read leaves the call's own value.
    const blank = bulkOf('0x5af3107a4000');
    let isBlanked = false;
    expect(
      heroOf({
        ...blank,
        display: blank.display && {
          ...blank.display,
          components: blank.display.components.map((component) => {
            if (component.type !== EParseTxComponentType.Token || isBlanked) {
              return component;
            }
            isBlanked = true;
            return { ...component, amountParsed: '' };
          }),
        },
      }),
    ).toEqual(['−0.0001 ETH']);
    expect(
      summarize(buildSignatureConfirmPageModel(bulkOf())).recipients,
    ).toEqual(EXPECTED.bulk_send.recipients);
  });

  it('adds nothing where the call sends no coin, or the coin is unknown', () => {
    expect(withValue('approve_1000').txValue).toBeUndefined();
    expect(
      buildTxValueLine({
        value: '0x5af3107a4000',
        nativeToken: undefined,
        networkId: 'evm--42161',
      }),
    ).toBeUndefined();
  });
});

describe('combineSignatureConfirmPageModels', () => {
  const modelOf = (name: string) => {
    const fixture = fixtures.find((item) => item.name === name);
    if (!fixture) throw new OneKeyLocalError(`missing fixture ${name}`);
    return buildSignatureConfirmPageModel(toInput(fixture));
  };

  it('leaves one transaction as it is', () => {
    const model = modelOf('swap_self');
    expect(combineSignatureConfirmPageModels([model])).toBe(model);
  });

  it('puts each of several under its own number with its own rows, and the network, the fee and the account once', () => {
    const approve = modelOf('approve_1000');
    const swap = modelOf('swap_self');
    const model = combineSignatureConfirmPageModels([approve, swap]);
    if (!model) throw new OneKeyLocalError('no model');
    // Titled by the last, what the approval before it is for.
    expect(summarize(model)).toMatchObject({
      title: 'contractInteraction',
      rows: ['network', 'fee', 'from'],
      // One Data ›: its page lists every transaction's data.
      more: ['data'],
    });
    expect(
      model.sections?.map((section) => ({
        hero: section.hero.map(heroText),
        rows: section.rows.map(rowText),
        more: section.more.map(rowText),
      })),
    ).toEqual([
      {
        // Kept as it was built, as today's page keeps it: the amount can't be edited into the swap signed with it.
        hero: ['approve 1000 USDC'],
        rows: ['spender 0x68b3… [Uniswap, Initial interact]'],
        more: [],
      },
      {
        hero: ['−0.0001 ETH', '+0.224065 USDC'],
        rows: ['contract 0x68b3… [Uniswap, Initial interact]'],
        more: ['operation exactInputSingle'],
      },
    ]);
    expect(model.sections?.map((section) => section.title)).toEqual([
      approve.title,
      swap.title,
    ]);
    // The approval alone is still edited as before.
    expect(approve.hero.map(heroText)).toEqual([
      'approve 1000 USDC (editable)',
    ]);
  });

  it('adds up the rent of every account the transactions open', () => {
    const opensAccount = (amount: string): ISignatureConfirmPageModel => ({
      title: { source: 'client', key: 'send' },
      hero: [],
      rows: [
        { kind: 'network', networkId: 'sol--101' },
        { kind: 'fee' },
        { kind: 'rent', amount, symbol: 'SOL' },
        { kind: 'from' },
      ],
      recipients: [],
      more: [],
    });
    expect(
      combineSignatureConfirmPageModels([
        opensAccount('0.00148844'),
        opensAccount('0.00148844'),
      ])?.rows,
    ).toEqual([
      { kind: 'network', networkId: 'sol--101' },
      { kind: 'fee' },
      { kind: 'rent', amount: '0.00297688', symbol: 'SOL' },
      { kind: 'from' },
    ]);
  });
});

describe('getLeadLines', () => {
  const UNLIMITED = '1461501637330902918203684832716283019655932.542975';
  const approval = (
    symbol: string,
    {
      amount,
      balance,
      price,
      isEditable = false,
      approveType,
    }: {
      amount?: string;
      balance?: string;
      price?: number;
      isEditable?: boolean;
      approveType?: EApproveType;
    } = {},
  ): ISignatureConfirmPageHero => ({
    kind: 'approval',
    approval: {
      type: EParseTxComponentType.Approve,
      label: 'Asset',
      token: {
        info: {
          symbol,
          name: symbol,
          address: `0x${symbol}`,
          decimals: 18,
          isNative: false,
        },
        balance: '',
        balanceParsed: '',
        fiatValue: '',
        price: price ?? Number.NaN,
      },
      amountParsed: amount ?? UNLIMITED,
      balanceParsed: balance,
      isEditable,
      isInfiniteAmount: amount === undefined,
      networkId: 'evm--42161',
      showNetwork: false,
      approveType,
    } satisfies IDisplayComponentApprove,
  });
  const read = (lines: ISignatureConfirmPageLeadLine[]) =>
    lines.map((line) => {
      if (line.kind === 'approvalGroup') {
        return `unlimited: ${line.approvals
          .map((item) => item.token.info.symbol)
          .join(', ')}`;
      }
      return line.kind === 'approval'
        ? `${line.approval.token.info.symbol} ${line.approval.amountParsed === UNLIMITED ? 'unlimited' : line.approval.amountParsed}`
        : line.kind;
    });
  const batch = (capped?: string) => [
    approval('USDC', { balance: '1240', price: 1 }),
    approval('USDT', { balance: '300', price: 1 }),
    approval('DAI', { balance: '0', price: 1 }),
    approval('WETH', { amount: capped, balance: '0.8', price: 3400 }),
    approval('WBTC', { balance: '0.05', price: 96_000 }),
  ];

  it('says Unlimited once over three or more, the most of the wallet’s value first', () => {
    expect(read(getLeadLines(batch()))).toEqual([
      'unlimited: WBTC, WETH, USDC, USDT, DAI',
    ]);
  });

  it('keeps a line each when an amount is capped, each worth what it allows', () => {
    // WETH allows 0.5 of the 0.8 held: 1,700 at stake, under WBTC and over USDC.
    expect(read(getLeadLines(batch('0.5')))).toEqual([
      'WBTC unlimited',
      'WETH 0.5',
      'USDC unlimited',
      'USDT unlimited',
      'DAI unlimited',
    ]);
  });

  it('puts approvals without a balance or a price last, in the order asked', () => {
    expect(
      read(
        getLeadLines([
          approval('NOPRICE', { balance: '5' }),
          approval('USDC', { balance: '2', price: 1 }),
          approval('NOBALANCE', { price: 3 }),
        ]),
      ),
    ).toEqual(['unlimited: USDC, NOPRICE, NOBALANCE']);
  });

  it('keeps two approvals as lines, in value order', () => {
    expect(
      read(
        getLeadLines([
          approval('USDT', { balance: '1', price: 1 }),
          approval('USDC', { balance: '2', price: 1 }),
        ]),
      ),
    ).toEqual(['USDC unlimited', 'USDT unlimited']);
  });

  it('leaves approvals that can be edited as asked', () => {
    const editable = batch().map((line) =>
      line.kind === 'approval'
        ? { ...line, approval: { ...line.approval, isEditable: true } }
        : line,
    );
    expect(getLeadLines(editable)).toBe(editable);
  });

  it('keeps an allowance raised by an unlimited amount on its own line', () => {
    expect(
      read(
        getLeadLines([
          approval('USDC', { balance: '3', price: 1 }),
          approval('USDT', {
            balance: '2',
            price: 1,
            approveType: EApproveType.IncreaseAllowance,
          }),
          approval('DAI', { balance: '1', price: 1 }),
        ]),
      ),
    ).toEqual(['USDC unlimited', 'USDT unlimited', 'DAI unlimited']);
  });
});

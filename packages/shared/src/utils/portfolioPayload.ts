import BigNumber from 'bignumber.js';

import appCrypto from '../appCrypto';
import { OneKeyLocalError } from '../errors';

import bufferUtils from './bufferUtils';
import {
  type IPortfolioTokenIconName,
  getPortfolioTokenCanonicalName,
  normalizePortfolioTokenContractAddress,
  resolvePortfolioTokenIconName,
} from './portfolioTokenIcon';
import {
  formatPro2PortfolioBalance,
  formatPro2PortfolioFiat,
  formatPro2PortfolioTotalFiat,
} from './pro2PortfolioAmountUtils';
import { isPrintableASCIIString, stableStringify } from './stringUtils';

import type { ICurrencyItem } from '../../types/currency';
import type { IAccountToken, ITokenFiat } from '../../types/token';

export type IPortfolioDisplayCurrency = {
  id: string;
  symbol: string;
};

export type IPortfolioPayloadToken = {
  symbol: string;
  name: string;
  contractAddress: string;
  iconName: IPortfolioTokenIconName | null;
  isAllNetworks: boolean;
  isNative: boolean;
  balance: string;
  fiatValue: string;
  portfolioPercentage: number;
  networkId: string;
};

export type IPortfolioPayload = {
  ts: number;
  account: {
    label: string;
    addressMasked: string;
  };
  totalFiat: string;
  tokenCount: number;
  tokens: IPortfolioPayloadToken[];
  otherTokens: {
    count: number;
    fiat: string;
    portfolioPercentage: number;
  };
} & (
  | { v: 1 }
  | {
      v: 2;
      tokensFiat: string;
      defiFiat: string;
      perpsFiat: string;
    }
);

export type IPortfolioCategoryFiat = {
  defiFiat?: string;
  perpsFiat?: string;
};

export type IBuildPortfolioPayloadParams = {
  account: IPortfolioPayload['account'];
  aggregateTokenMap?: Record<string, ITokenFiat>;
  currencyMap: Record<string, ICurrencyItem>;
  displayCurrency: IPortfolioDisplayCurrency;
  // Category net worth uses USD for the same account/network scope.
  categoryFiat?: IPortfolioCategoryFiat;
  // Home's rendered total can differ from the token subtotal while a category
  // is loading or the balance header is holding its last confirmed value.
  homeTotalFiatUsd?: string;
  schemaVersion?: 1 | 2;
  totalFiat: string;
  totalFiatCurrency: string;
  totalTokenCount: number;
  timestamp: number;
  tokenMap: Record<string, ITokenFiat>;
  tokens: IAccountToken[];
};

export type ISelectPortfolioPayloadTokensParams = Pick<
  IBuildPortfolioPayloadParams,
  | 'aggregateTokenMap'
  | 'currencyMap'
  | 'displayCurrency'
  | 'tokenMap'
  | 'tokens'
>;

type IConvertFiatStrictResult = {
  value: string | null;
  reason?: 'invalid-value' | 'missing-rate';
};

const PORTFOLIO_NATIVE_TOKEN_CONTRACT_NETWORK_IMPLS = new Set(['aptos', 'sui']);
const PORTFOLIO_TOKEN_LIMIT = 5;
// Firmware uses char symbol[16], reserving one byte for the trailing null.
const PORTFOLIO_TOKEN_SYMBOL_MAX_BYTES = 15;
// Firmware uses char name[48], reserving one byte for the trailing null.
const PORTFOLIO_TOKEN_NAME_MAX_BYTES = 47;
// Token names use printable ASCII (wallet-label rule) and token symbols use
// the verified Pro 2 Portfolio font glyph set. Any unsupported value is sent as
// this placeholder instead of a corrupted string.
const PORTFOLIO_TOKEN_TEXT_FALLBACK = 'unknown';
// Firmware uses char account_label[48], reserving one byte for the trailing null.
const PORTFOLIO_ACCOUNT_LABEL_MAX_BYTES = 47;
// Token symbols must not carry contact details, URLs, or advertising copy.
const PORTFOLIO_ADVERTISING_SYMBOL_PATTERN = /[\s@]|:\/\/|www\./iu;
const PORTFOLIO_PERCENTAGE_DECIMAL_PLACES = 2;
const PORTFOLIO_DISPLAY_AMOUNT_MAX_BYTES = 47;
const PORTFOLIO_DISPLAY_AMOUNT_MAX_SIGNIFICANT_DIGITS = 7;
// Exact glyph code points verified in Pro 2 Portfolio compiled Roobert .bin
// fonts (excluding U+00AD soft hyphen and all invisible/unassigned code points
// outside the compiled glyph map). Kept as explicit ranges for Hermes compatibility.
const PORTFOLIO_FIRMWARE_FONT_RANGES = [
  [0x00_20, 0x00_7e],
  [0x00_a0, 0x00_ac],
  [0x00_ae, 0x01_7f],
  [0x01_8f, 0x01_8f],
  [0x01_92, 0x01_92],
  [0x01_9d, 0x01_9d],
  [0x01_a0, 0x01_a1],
  [0x01_af, 0x01_b0],
  [0x01_e6, 0x01_e7],
  [0x01_ea, 0x01_eb],
  [0x01_fa, 0x01_ff],
  [0x02_18, 0x02_1b],
  [0x02_32, 0x02_33],
  [0x02_37, 0x02_37],
  [0x1e_20, 0x1e_21],
  [0x1e_80, 0x1e_85],
  [0x1e_9e, 0x1e_9e],
  [0x1e_a0, 0x1e_f9],
  [0x20_13, 0x20_14],
  [0x20_18, 0x20_1a],
  [0x20_1c, 0x20_1e],
  [0x20_20, 0x20_22],
  [0x20_26, 0x20_26],
  [0x20_2f, 0x20_30],
  [0x20_32, 0x20_33],
  [0x20_39, 0x20_3a],
  [0x20_44, 0x20_44],
  [0x20_80, 0x20_89],
] as const;
const PORTFOLIO_FIRMWARE_EXTRA_GLYPHS = new Set(
  Array.from('€₩₹₽₺₫฿₱₦₴₪₿₸₡₲₵₭₮₼₾₨৳៛؋'),
);

function isCodePointInRanges(
  codePoint: number,
  ranges: ReadonlyArray<readonly [number, number]>,
): boolean {
  return ranges.some(([start, end]) => codePoint >= start && codePoint <= end);
}

function toPortfolioAllocationValue(value: BigNumber.Value): BigNumber {
  const valueBn = new BigNumber(value);
  if (!valueBn.isFinite() || valueBn.isNegative()) {
    return new BigNumber(0);
  }
  return valueBn;
}

function isPortfolioFirmwareFontSupported(value: string): boolean {
  return Array.from(value).every((character) => {
    const codePoint = character.codePointAt(0);
    if (codePoint === undefined) {
      return false;
    }
    return (
      PORTFOLIO_FIRMWARE_EXTRA_GLYPHS.has(character) ||
      isCodePointInRanges(codePoint, PORTFOLIO_FIRMWARE_FONT_RANGES)
    );
  });
}

function truncatePortfolioTokenText(
  value: string,
  maxBytes: number,
  suffix = '',
): string {
  if (Buffer.byteLength(value, 'utf8') <= maxBytes) {
    return value;
  }

  const contentMaxBytes = maxBytes - Buffer.byteLength(suffix, 'utf8');
  let bytesLength = 0;
  let result = '';

  for (const character of value) {
    const characterBytesLength = Buffer.byteLength(character, 'utf8');
    if (bytesLength + characterBytesLength > contentMaxBytes) {
      break;
    }
    result += character;
    bytesLength += characterBytesLength;
  }

  return `${result}${suffix}`;
}

function normalizePortfolioTokenText(
  value: string | null | undefined,
  maxBytes: number,
  isSupported: (text: string) => boolean,
  suffix = '',
): string {
  if (typeof value !== 'string') {
    return PORTFOLIO_TOKEN_TEXT_FALLBACK;
  }
  const trimmed = value.trim();
  if (!trimmed || !isSupported(trimmed)) {
    return PORTFOLIO_TOKEN_TEXT_FALLBACK;
  }
  return truncatePortfolioTokenText(trimmed, maxBytes, suffix);
}

/**
 * The firmware can only render printable ASCII in a token name, the same
 * character set it accepts for a wallet label. Names outside it (CJK, emoji,
 * typographic punctuation) are sent as `unknown` so the device never renders
 * replacement glyphs; the length limit still applies to the accepted names.
 */
function normalizePortfolioTokenName(value: string | null | undefined): string {
  return normalizePortfolioTokenText(
    value,
    PORTFOLIO_TOKEN_NAME_MAX_BYTES,
    isPrintableASCIIString,
    '...',
  );
}

/**
 * Portfolio detail titles render token symbols with Roobert SemiBold using the
 * verified firmware Portfolio glyph set (including currency symbols like `₮` in
 * `USD₮0` and accented Latin letters like `é`). Symbols containing characters
 * outside that set (CJK, emoji, full-width, control characters) are sent as
 * `unknown`; accepted symbols are bounded to the firmware 15-byte UTF-8 limit.
 */
function normalizePortfolioTokenSymbol(
  value: string | null | undefined,
): string {
  return normalizePortfolioTokenText(
    value,
    PORTFOLIO_TOKEN_SYMBOL_MAX_BYTES,
    isPortfolioFirmwareFontSupported,
  );
}

function isPortfolioTokenSymbolEligible(value: string): boolean {
  return value.length > 0 && !PORTFOLIO_ADVERTISING_SYMBOL_PATTERN.test(value);
}

function shouldExcludePortfolioTokenByValue(
  fiat: ITokenFiat | undefined,
): boolean {
  const price = new BigNumber(fiat?.price ?? NaN);
  const fiatValue = new BigNumber(fiat?.fiatValue ?? NaN);
  return (
    (price.isFinite() && !price.isGreaterThan(0)) ||
    (fiatValue.isFinite() && !fiatValue.isGreaterThan(0))
  );
}

function buildPortfolioTokenCandidates({
  aggregateTokenMap,
  currencyMap,
  displayCurrency,
  tokenMap,
  tokens,
}: ISelectPortfolioPayloadTokensParams) {
  return tokens
    .flatMap((token) => {
      const sourceSymbol = token.commonSymbol || token.symbol;
      if (!isPortfolioTokenSymbolEligible(sourceSymbol)) {
        return [];
      }

      const fiat = getTokenFiat({ aggregateTokenMap, token, tokenMap });
      if (shouldExcludePortfolioTokenByValue(fiat)) {
        return [];
      }
      const convertedFiat = convertFiatStrictToDisplayCurrency({
        currencyMap,
        sourceCurrency: fiat?.currency,
        targetCurrency: displayCurrency.id,
        value: fiat?.fiatValue,
      });
      const allocationValue = toPortfolioAllocationValue(
        convertedFiat.value ?? 0,
      );
      if (!allocationValue.isGreaterThan(0)) {
        return [];
      }

      return [{ allocationValue, fiat, sourceSymbol, token }];
    })
    .slice(0, PORTFOLIO_TOKEN_LIMIT);
}

export function selectPortfolioPayloadTokens(
  params: ISelectPortfolioPayloadTokensParams,
): IAccountToken[] {
  return buildPortfolioTokenCandidates(params).map(({ token }) => token);
}

function getPortfolioCurrencyPrefix({
  id,
  symbol,
}: IPortfolioDisplayCurrency): string {
  const normalizedSymbol = symbol.trim();
  if (normalizedSymbol && isPortfolioFirmwareFontSupported(normalizedSymbol)) {
    return /^[a-z]{1,6}$/iu.test(normalizedSymbol)
      ? `${normalizedSymbol.toUpperCase()} `
      : normalizedSymbol;
  }

  const currencyCode = id.trim().toUpperCase();
  if (!currencyCode || !isPortfolioFirmwareFontSupported(currencyCode)) {
    throw new OneKeyLocalError(`Unsupported Portfolio display currency: ${id}`);
  }
  return `${currencyCode} `;
}

function validatePortfolioDisplayBytes(value: string, field: string): string {
  const bytesLength = Buffer.byteLength(value, 'utf8');
  if (!value || bytesLength > PORTFOLIO_DISPLAY_AMOUNT_MAX_BYTES) {
    throw new OneKeyLocalError(
      `Portfolio ${field} must be 1-${PORTFOLIO_DISPLAY_AMOUNT_MAX_BYTES} UTF-8 bytes, received ${bytesLength}`,
    );
  }
  return value;
}

function validatePortfolioDisplayAmount(value: string, field: string): string {
  validatePortfolioDisplayBytes(value, field);
  const significantDigits = value
    .replace(/[^0-9]/gu, '')
    .replace(/^0+/u, '').length;
  if (significantDigits > PORTFOLIO_DISPLAY_AMOUNT_MAX_SIGNIFICANT_DIGITS) {
    throw new OneKeyLocalError(
      `Portfolio ${field} must contain at most ${PORTFOLIO_DISPLAY_AMOUNT_MAX_SIGNIFICANT_DIGITS} significant digits, received ${significantDigits}`,
    );
  }
  return value;
}

function formatPortfolioFiat(
  value: BigNumber.Value,
  currencyPrefix: string,
  field: string,
): string {
  return validatePortfolioDisplayAmount(
    formatPro2PortfolioFiat(value, currencyPrefix),
    field,
  );
}

function formatPortfolioBalance(value: BigNumber.Value, field: string): string {
  return validatePortfolioDisplayAmount(
    formatPro2PortfolioBalance(value),
    field,
  );
}

function formatPortfolioTotalFiat(
  value: BigNumber.Value,
  currencyPrefix: string,
): string {
  return validatePortfolioDisplayBytes(
    formatPro2PortfolioTotalFiat(value, currencyPrefix),
    'totalFiat',
  );
}

function formatPortfolioNetWorth(
  value: BigNumber,
  currencyPrefix: string,
  format: (amount: BigNumber, prefix: string) => string,
): string {
  const formatted = format(value.abs(), currencyPrefix);
  if (!value.isNegative()) {
    return formatted;
  }
  if (formatted.startsWith('< ')) {
    return `> -${formatted.slice(2)}`;
  }
  if (formatted.startsWith('> ')) {
    return `< -${formatted.slice(2)}`;
  }
  return `-${formatted}`;
}

function calculatePortfolioPercentages(values: BigNumber[]): number[] {
  const total = BigNumber.sum(...values);
  if (!total.isFinite() || total.lte(0)) {
    return values.map(() => 0);
  }

  let absorberIndex = 0;
  for (let index = 1; index < values.length; index += 1) {
    if (values[index].gt(values[absorberIndex])) {
      absorberIndex = index;
    }
  }

  const percentages = values.map((value, index) =>
    index === absorberIndex || value.lte(0)
      ? new BigNumber(0)
      : value
          .times(100)
          .div(total)
          .decimalPlaces(
            PORTFOLIO_PERCENTAGE_DECIMAL_PLACES,
            BigNumber.ROUND_HALF_UP,
          ),
  );
  const assigned = BigNumber.sum(...percentages);
  percentages[absorberIndex] = BigNumber.maximum(
    new BigNumber(100).minus(assigned),
    0,
  ).decimalPlaces(PORTFOLIO_PERCENTAGE_DECIMAL_PLACES);
  return percentages.map((value) => value.toNumber());
}

function isUsableRate(rate: BigNumber): boolean {
  return rate.isFinite() && !rate.isZero();
}

export function convertFiatStrictToDisplayCurrency({
  currencyMap,
  sourceCurrency,
  targetCurrency,
  value,
}: {
  currencyMap: Record<string, ICurrencyItem>;
  sourceCurrency?: string;
  targetCurrency: string;
  value: BigNumber.Value | null | undefined;
}): IConvertFiatStrictResult {
  if (value === null || value === undefined || value === '') {
    return { value: null, reason: 'invalid-value' };
  }

  const valueBn = new BigNumber(value);
  if (!valueBn.isFinite()) {
    return { value: null, reason: 'invalid-value' };
  }

  if (!sourceCurrency || sourceCurrency === targetCurrency) {
    return { value: valueBn.toFixed() };
  }

  const sourceRate = new BigNumber(currencyMap[sourceCurrency]?.value ?? NaN);
  const targetRate = new BigNumber(currencyMap[targetCurrency]?.value ?? NaN);
  if (!isUsableRate(sourceRate) || !isUsableRate(targetRate)) {
    return { value: null, reason: 'missing-rate' };
  }

  return { value: valueBn.div(sourceRate).times(targetRate).toFixed() };
}

function getTokenFiat({
  aggregateTokenMap,
  token,
  tokenMap,
}: {
  aggregateTokenMap?: Record<string, ITokenFiat>;
  token: IAccountToken;
  tokenMap: Record<string, ITokenFiat>;
}): ITokenFiat | undefined {
  if (token.isAggregateToken) {
    return aggregateTokenMap?.[token.$key] ?? tokenMap[token.$key];
  }
  return tokenMap[token.$key];
}

function getNetworkImpl(networkId: string): string {
  return networkId.split('--')[0] ?? '';
}

function shouldKeepNativeTokenContractAddress({
  contractAddress,
  networkId,
}: {
  contractAddress: string;
  networkId: string;
}): boolean {
  return (
    Boolean(contractAddress) &&
    PORTFOLIO_NATIVE_TOKEN_CONTRACT_NETWORK_IMPLS.has(getNetworkImpl(networkId))
  );
}

function getPortfolioTokenContractAddress({
  isAllNetworks,
  isNative,
  networkId,
  tokenAddress,
}: {
  isAllNetworks: boolean;
  isNative: boolean;
  networkId: string;
  tokenAddress?: string;
}): string {
  if (isAllNetworks) {
    return '';
  }

  const normalizedContractAddress = normalizePortfolioTokenContractAddress({
    contractAddress: tokenAddress ?? '',
    networkId,
  });

  if (
    isNative &&
    !shouldKeepNativeTokenContractAddress({
      contractAddress: normalizedContractAddress,
      networkId,
    })
  ) {
    return '';
  }

  return normalizedContractAddress;
}

export function buildPortfolioPayload({
  account,
  aggregateTokenMap,
  categoryFiat,
  currencyMap,
  displayCurrency,
  homeTotalFiatUsd,
  schemaVersion = 1,
  totalFiat: rawTotalFiat,
  totalFiatCurrency,
  totalTokenCount,
  timestamp,
  tokenMap,
  tokens,
}: IBuildPortfolioPayloadParams): IPortfolioPayload {
  const currencyPrefix = getPortfolioCurrencyPrefix(displayCurrency);

  const excludedTokenCount = tokens.reduce((count, token) => {
    const fiat = getTokenFiat({ aggregateTokenMap, token, tokenMap });
    return count + (shouldExcludePortfolioTokenByValue(fiat) ? 1 : 0);
  }, 0);
  const transferableTokenCount = Math.max(
    Math.trunc(totalTokenCount) - excludedTokenCount,
    0,
  );

  const topTokenCandidates = buildPortfolioTokenCandidates({
    aggregateTokenMap,
    currencyMap,
    displayCurrency,
    tokenMap,
    tokens,
  });

  const tokenBuildResults = topTokenCandidates.map((candidate, index) => {
    const { allocationValue, fiat, sourceSymbol, token } = candidate;
    const isAllNetworks = Boolean(token.isAggregateToken);
    const isNative = isAllNetworks ? false : Boolean(token.isNative);
    const networkId = isAllNetworks ? '' : (token.networkId ?? '');
    const symbol = normalizePortfolioTokenSymbol(sourceSymbol);
    const contractAddress = getPortfolioTokenContractAddress({
      isAllNetworks,
      isNative,
      networkId,
      tokenAddress: token.address,
    });
    const iconName = resolvePortfolioTokenIconName({
      contractAddress,
      isAllNetworks,
      isNative,
      networkId,
      symbol: sourceSymbol,
    });

    return {
      allocationValue,
      payload: {
        balance: formatPortfolioBalance(
          fiat?.balanceParsed ?? '0',
          `tokens[${index}].balance`,
        ),
        contractAddress,
        fiatValue: formatPortfolioFiat(
          allocationValue,
          currencyPrefix,
          `tokens[${index}].fiatValue`,
        ),
        iconName,
        isAllNetworks,
        isNative,
        name: normalizePortfolioTokenName(
          iconName ? getPortfolioTokenCanonicalName(iconName) : token.name,
        ),
        networkId,
        portfolioPercentage: 0,
        symbol,
      },
    };
  });

  if (!totalFiatCurrency) {
    throw new OneKeyLocalError('Portfolio total source currency is required');
  }
  const convertedTotalFiat = convertFiatStrictToDisplayCurrency({
    currencyMap,
    sourceCurrency: totalFiatCurrency,
    targetCurrency: displayCurrency.id,
    value: rawTotalFiat,
  });
  if (convertedTotalFiat.value === null) {
    throw new OneKeyLocalError(
      `Unable to convert Portfolio total from ${totalFiatCurrency} to ${displayCurrency.id}: ${
        convertedTotalFiat.reason ?? 'unknown'
      }`,
    );
  }
  const totalFiatValue = toPortfolioAllocationValue(convertedTotalFiat.value);
  const totalFiat = formatPortfolioTotalFiat(totalFiatValue, currencyPrefix);
  const topTokensFiatValue = tokenBuildResults.reduce(
    (total, result) => total.plus(result.allocationValue),
    new BigNumber(0),
  );
  const otherTokensFiatValue = BigNumber.maximum(
    totalFiatValue.minus(topTokensFiatValue),
    0,
  );
  const percentages = calculatePortfolioPercentages([
    ...tokenBuildResults.map((result) => result.allocationValue),
    otherTokensFiatValue,
  ]);
  const payloadTokens = tokenBuildResults.map((result, index) => ({
    ...result.payload,
    portfolioPercentage: percentages[index],
  }));

  const payload = {
    account: {
      ...account,
      label: truncatePortfolioTokenText(
        account.label,
        PORTFOLIO_ACCOUNT_LABEL_MAX_BYTES,
        '...',
      ),
    },
    tokenCount: payloadTokens.length,
    tokens: payloadTokens,
    otherTokens: {
      count: Math.max(transferableTokenCount - payloadTokens.length, 0),
      fiat: formatPortfolioFiat(
        otherTokensFiatValue,
        currencyPrefix,
        'otherTokens.fiat',
      ),
      portfolioPercentage: percentages[payloadTokens.length] ?? 0,
    },
    totalFiat,
    ts: timestamp,
  };
  if (schemaVersion === 1) {
    return { ...payload, v: 1 };
  }

  const defi = convertFiatStrictToDisplayCurrency({
    currencyMap,
    sourceCurrency: 'usd',
    targetCurrency: displayCurrency.id,
    value: categoryFiat?.defiFiat,
  }).value;
  const perps = convertFiatStrictToDisplayCurrency({
    currencyMap,
    sourceCurrency: 'usd',
    targetCurrency: displayCurrency.id,
    value: categoryFiat?.perpsFiat,
  }).value;
  const homeTotal =
    homeTotalFiatUsd === undefined
      ? undefined
      : convertFiatStrictToDisplayCurrency({
          currencyMap,
          sourceCurrency: 'usd',
          targetCurrency: displayCurrency.id,
          value: homeTotalFiatUsd,
        }).value;
  if (homeTotal === null) {
    throw new OneKeyLocalError('Unable to convert Home Portfolio total');
  }
  const formatCategory = (value: string | null, field: string) =>
    value === null
      ? '—'
      : validatePortfolioDisplayAmount(
          formatPortfolioNetWorth(
            new BigNumber(value),
            currencyPrefix,
            field === 'defiFiat'
              ? (amount, prefix) =>
                  formatPro2PortfolioFiat(
                    amount.decimalPlaces(2, BigNumber.ROUND_HALF_UP),
                    prefix,
                  )
              : formatPro2PortfolioFiat,
          ),
          field,
        );

  let v2TotalFiat = totalFiat;
  if (homeTotal !== undefined) {
    v2TotalFiat = validatePortfolioDisplayBytes(
      formatPortfolioNetWorth(
        new BigNumber(homeTotal),
        currencyPrefix,
        formatPro2PortfolioTotalFiat,
      ),
      'totalFiat',
    );
  } else if (categoryFiat !== undefined) {
    v2TotalFiat =
      defi === null || perps === null
        ? '—'
        : validatePortfolioDisplayBytes(
            formatPortfolioNetWorth(
              totalFiatValue.plus(defi).plus(perps),
              currencyPrefix,
              formatPro2PortfolioTotalFiat,
            ),
            'totalFiat',
          );
  }

  return {
    ...payload,
    v: 2,
    tokensFiat: formatPortfolioFiat(
      totalFiatValue,
      currencyPrefix,
      'tokensFiat',
    ),
    defiFiat: formatCategory(defi, 'defiFiat'),
    perpsFiat: formatCategory(perps, 'perpsFiat'),
    totalFiat: v2TotalFiat,
  };
}

export function buildPortfolioPayloadHash(payload: IPortfolioPayload): string {
  const { ts: _ts, ...content } = payload;
  return bufferUtils.bytesToHex(
    appCrypto.hash.sha256Sync(Buffer.from(stableStringify(content), 'utf8')),
  );
}

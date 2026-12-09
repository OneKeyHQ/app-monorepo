// DEMO ONLY (OK-68864): an in-memory stand-in for the planned rebate
// endpoints `code/resolve`, `prize/claim/submit` and `prize/claims`. Replace
// with ServiceReferralCode calls once the server ships them.
// cspell:ignore MERCH OKGWK DEGZDPC OKGM OKGBDF OKGR OKGEND
import { EPrizeClaimStatus } from '@onekeyhq/shared/src/referralCode/prizeClaim';
import type {
  IPrizeAddressValue,
  IPrizeAnswers,
  IPrizeClaimConfig,
  IPrizeClaimField,
  IPrizeClaimRecord,
  IPrizeCountry,
  IPrizeItem,
  IPrizeMaskedAnswer,
  IPrizePhoneValue,
  IPrizeResolveResult,
  IPrizeSubmitResult,
} from '@onekeyhq/shared/src/referralCode/prizeClaim';

type ILang = 'zh' | 'en';
type ITextPair = [zh: string, en: string];

const pick = (lang: ILang, [zh, en]: ITextPair) => (lang === 'zh' ? zh : en);

function langOf(locale: string): ILang {
  return locale.toLowerCase().startsWith('zh') ? 'zh' : 'en';
}

const delay = (ms = 500) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });

export function normalizePrizeCode(code: string): string {
  return code.replace(/[\s-]/g, '').toUpperCase();
}

/** New prize codes carry the `OKG` prefix (OK + type letter G). */
export function isPrizeCode(code: string): boolean {
  return /^OKG[0-9A-Z]{10}$/.test(normalizePrizeCode(code));
}

export function formatPrizeCode(code: string): string {
  const c = normalizePrizeCode(code);
  return `${c.slice(0, 3)}-${c.slice(3, 8)}-${c.slice(8)}`;
}

const COUNTRIES: Array<[code: string, zh: string, en: string, dial: string]> = [
  ['CN', '中国大陆', 'Mainland China', '+86'],
  ['HK', '中国香港', 'Hong Kong, China', '+852'],
  ['TW', '中国台湾', 'Taiwan, China', '+886'],
  ['SG', '新加坡', 'Singapore', '+65'],
  ['JP', '日本', 'Japan', '+81'],
  ['KR', '韩国', 'South Korea', '+82'],
  ['US', '美国', 'United States', '+1'],
  ['CA', '加拿大', 'Canada', '+1'],
  ['GB', '英国', 'United Kingdom', '+44'],
  ['DE', '德国', 'Germany', '+49'],
  ['FR', '法国', 'France', '+33'],
  ['AU', '澳大利亚', 'Australia', '+61'],
  ['AE', '阿联酋', 'United Arab Emirates', '+971'],
];

function countries(lang: ILang): IPrizeCountry[] {
  return COUNTRIES.map(([code, zh, en, dialCode]) => ({
    code,
    name: pick(lang, [zh, en]),
    dialCode,
  }));
}

function shippingFields(lang: ILang): IPrizeClaimField[] {
  return [
    {
      key: 'recipientName',
      type: 'text',
      label: pick(lang, ['收件人', 'Recipient name']),
      required: true,
      maxLength: 50,
    },
    {
      key: 'phone',
      type: 'phone',
      label: pick(lang, ['手机号', 'Phone number']),
      required: true,
      minLength: 6,
      maxLength: 15,
    },
    {
      key: 'email',
      type: 'email',
      label: pick(lang, ['邮箱', 'Email']),
      required: false,
    },
    {
      key: 'address',
      type: 'address',
      label: pick(lang, ['收货地址', 'Shipping address']),
      required: true,
    },
  ];
}

function agreeField(lang: ILang): IPrizeClaimField {
  return {
    key: 'agreeShipping',
    type: 'checkbox',
    label: pick(lang, [
      '我确认信息无误，并同意 OneKey 仅为寄送本奖品使用这些信息。',
      'I confirm these details are correct and agree that OneKey uses them only to ship this prize.',
    ]),
    required: true,
  };
}

function sizeField(lang: ILang): IPrizeClaimField {
  return {
    key: 'tshirtSize',
    type: 'select',
    label: pick(lang, ['T 恤尺码', 'T-shirt size']),
    required: true,
    options: ['S', 'M', 'L', 'XL', 'XXL'].map((value) => ({ value })),
  };
}

function infoFields(lang: ILang): IPrizeClaimField[] {
  return [
    {
      key: 'fullName',
      type: 'text',
      label: pick(lang, ['姓名', 'Name']),
      required: true,
      maxLength: 50,
    },
    {
      key: 'email',
      type: 'email',
      label: pick(lang, ['邮箱', 'Email']),
      required: true,
    },
    {
      key: 'telegram',
      type: 'text',
      label: 'Telegram',
      required: false,
      maxLength: 64,
    },
    {
      key: 'company',
      type: 'text',
      label: pick(lang, ['公司', 'Company']),
      required: false,
      maxLength: 100,
    },
    {
      key: 'note',
      type: 'textarea',
      label: pick(lang, ['补充说明', 'Anything else']),
      required: false,
      maxLength: 500,
    },
  ];
}

const HARDWARE: (lang: ILang) => IPrizeItem = (lang) => ({
  prizeId: 'hw_classic1s',
  kind: 'physical',
  imageUrl: 'https://shop.onekey.so/cdn/shop/files/SY_1S_01.png',
  name: pick(lang, ['OneKey Classic 1S 硬件钱包', 'OneKey Classic 1S']),
  description: pick(lang, [
    'Lore Drop 种子用户送出的硬件钱包一台。',
    'One hardware wallet, gifted by a Lore Drop seed user.',
  ]),
});

const MERCH: (lang: ILang) => IPrizeItem = (lang) => ({
  prizeId: 'merch_pack',
  kind: 'physical',
  imageUrl:
    'https://asset-strapi.onekey.so/portal/strapi/PRO_White_Front_c8a75bc793.jpg',
  name: pick(lang, ['OneKey 周边礼包', 'OneKey merch pack']),
  description: pick(lang, [
    'T 恤、贴纸和帆布袋。',
    'A T-shirt, stickers and a tote bag.',
  ]),
});

function loreDrop(lang: ILang, prize: IPrizeItem): IPrizeClaimConfig {
  const fields = shippingFields(lang);
  if (prize.prizeId === 'merch_pack') fields.push(sizeField(lang));
  fields.push(agreeField(lang));
  return {
    campaignId: 'pc_lore_drop_2026',
    configVersion: 3,
    title: pick(lang, ['Lore Drop 圣诞礼物', 'Lore Drop Christmas gift']),
    description: pick(lang, [
      '填写收货信息，1 月起分批发货。',
      'Fill in your shipping details. We ship in batches from January.',
    ]),
    prize,
    fields,
    privacyNotice: pick(lang, [
      '信息加密保存，仅用于寄送，活动结束 90 天后删除。',
      'Your details are encrypted, used only for shipping and deleted 90 days after the campaign.',
    ]),
    successTitle: pick(lang, ['已提交', 'Submitted']),
    successDescription: pick(lang, [
      '1 月起分批发货，可在兑换记录查看进度。',
      'We ship in batches from January. Check the status in Redemption history.',
    ]),
    endAt: '2027-01-19T15:59:59Z',
    countries: countries(lang),
  };
}

function bdInfo(lang: ILang): IPrizeClaimConfig {
  return {
    campaignId: 'pc_bd_meetup',
    configVersion: 1,
    title: pick(lang, ['和 OneKey 保持联系', 'Stay in touch with OneKey']),
    description: pick(lang, [
      '留下联系方式，活动后我们会和你联系。',
      'Leave your contact details and we will reach out after the event.',
    ]),
    prize: { prizeId: 'contact', kind: 'infoOnly' },
    fields: infoFields(lang),
    privacyNotice: pick(lang, [
      '信息加密保存，仅用于和你联系，活动结束 90 天后删除。',
      'Your details are encrypted, used only to contact you and deleted 90 days after the campaign.',
    ]),
    successTitle: pick(lang, ['已提交', 'Submitted']),
    successDescription: pick(lang, [
      '我们会尽快和你联系。',
      'We will be in touch soon.',
    ]),
    endAt: '2027-03-31T15:59:59Z',
  };
}

const CODE_CONFIGS: Record<string, (lang: ILang) => IPrizeClaimConfig> = {
  OKGWK3DEGZDPC: (lang) => loreDrop(lang, HARDWARE(lang)),
  OKGM3RCH7QX2A: (lang) => loreDrop(lang, MERCH(lang)),
  OKGBDF3ST8K9P: bdInfo,
};

const CODE_ERRORS: Record<string, ITextPair> = {
  OKGR7TAKEN4X1: ['这个兑换码已被使用', 'This code has already been used'],
  OKGEND3D7K2WQ: ['活动已结束', 'This campaign has ended'],
};

/** Claims made on "this device". Seeded with two older ones. */
let records: IPrizeClaimRecord[] | undefined;

const daysAgo = (days: number) =>
  new Date(Date.now() - days * 24 * 3600 * 1000).toISOString();

function seedRecords(lang: ILang): IPrizeClaimRecord[] {
  const title = pick(lang, ['Lore Drop 圣诞礼物', 'Lore Drop Christmas gift']);
  const masked = (address: string): IPrizeMaskedAnswer[] => [
    {
      key: 'recipientName',
      label: pick(lang, ['收件人', 'Recipient name']),
      value: '张*',
    },
    {
      key: 'phone',
      label: pick(lang, ['手机号', 'Phone number']),
      value: '+86 ****1111',
    },
    {
      key: 'address',
      label: pick(lang, ['收货地址', 'Shipping address']),
      value: address,
    },
  ];
  return [
    {
      claimId: 'claim_seed_1',
      code: 'OKGH7S2PQ9W4D',
      campaignTitle: title,
      prize: HARDWARE(lang),
      status: EPrizeClaimStatus.Shipped,
      submittedAt: daysAgo(6),
      shipping: {
        carrier: 'SF Express',
        trackingNo: 'SF1417960357390',
        shippedAt: daysAgo(1),
      },
      maskedAnswers: masked(
        pick(lang, ['中国大陆 杭州市 ***', 'CN Hangzhou ***']),
      ),
    },
    {
      claimId: 'claim_seed_2',
      code: 'OKGX4C8RM2T6B',
      campaignTitle: title,
      prize: MERCH(lang),
      status: EPrizeClaimStatus.Rejected,
      submittedAt: daysAgo(4),
      rejectReason: pick(lang, [
        '地址不完整，请联系客服处理。',
        'The address is incomplete. Please contact support.',
      ]),
      maskedAnswers: masked(pick(lang, ['新加坡 ***', 'SG ***'])),
    },
  ];
}

function store(lang: ILang): IPrizeClaimRecord[] {
  records ??= seedRecords(lang);
  return records;
}

export async function mockResolvePrizeCode(
  code: string,
  locale: string,
): Promise<IPrizeResolveResult> {
  await delay();
  const lang = langOf(locale);
  const normalized = normalizePrizeCode(code);
  const error = CODE_ERRORS[normalized];
  if (error) return { ok: false, message: pick(lang, error) };
  const build = CODE_CONFIGS[normalized];
  if (!build) {
    return {
      ok: false,
      message: pick(lang, ['兑换码无效', 'Invalid redemption code']),
    };
  }
  const myClaim = store(lang).find((r) => r.code === normalized);
  return { ok: true, config: build(lang), myClaim };
}

function maskText(value: string): string {
  if (value.length <= 1) return '*';
  return `${value[0]}${'*'.repeat(Math.min(value.length - 1, 6))}`;
}

function maskEmail(value: string): string {
  const [name, domain] = value.split('@');
  return domain ? `${maskText(name)}@${domain}` : maskText(value);
}

function maskAnswer(
  field: IPrizeClaimField,
  value: IPrizeAnswers[string],
  countryList: IPrizeCountry[],
): string | undefined {
  if (value === undefined || value === '' || field.type === 'checkbox') {
    return undefined;
  }
  if (field.type === 'phone') {
    const phone = value as IPrizePhoneValue;
    return `${phone.dialCode} ****${phone.number.slice(-4)}`;
  }
  if (field.type === 'address') {
    const address = value as IPrizeAddressValue;
    const country =
      countryList.find((c) => c.code === address.country)?.name ??
      address.country;
    return `${country} ${address.city} ***`;
  }
  if (field.type === 'email') return maskEmail(String(value));
  if (field.type === 'select') return String(value);
  return maskText(String(value));
}

export async function mockSubmitPrizeClaim({
  code,
  config,
  answers,
}: {
  code: string;
  config: IPrizeClaimConfig;
  answers: IPrizeAnswers;
}): Promise<IPrizeSubmitResult> {
  await delay(700);
  const normalized = normalizePrizeCode(code);
  const list = records ?? [];
  const maskedAnswers = config.fields
    .map((field) => ({
      key: field.key,
      label: field.label,
      value: maskAnswer(field, answers[field.key], config.countries ?? []),
    }))
    .filter((a): a is IPrizeMaskedAnswer => Boolean(a.value));
  const record: IPrizeClaimRecord = {
    claimId: `claim_${Date.now()}`,
    code: normalized,
    campaignTitle: config.title,
    prize: config.prize,
    status: EPrizeClaimStatus.Submitted,
    submittedAt: new Date().toISOString(),
    maskedAnswers,
  };
  records = [record, ...list];
  return { ok: true, record };
}

export async function mockListPrizeClaims(
  locale: string,
): Promise<IPrizeClaimRecord[]> {
  await delay(300);
  return store(langOf(locale));
}

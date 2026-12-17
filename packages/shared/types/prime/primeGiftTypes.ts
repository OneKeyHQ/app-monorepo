import type { SearchDevice } from '@onekeyfe/hd-core';

export type IPrimeGiftDevice = Omit<SearchDevice, 'commType'>;

export type IPrimeGiftEligibility = {
  sno: string;
  eligible: boolean;
  hasUnclaimedGift: boolean;
  giftDays: number;
  giftMonths?: number | null | '';
};

export type IPrimeGiftClaimParams = {
  device: IPrimeGiftDevice;
  serialNo: string;
  expectedOneKeyUserId: string;
};

export type IPrimeGiftPreparedRedemption = {
  serialNo: string;
  onekeyUserId: string;
  code?: string;
  verification: IPrimeGiftDeviceVerification;
};

// Normalized result. The code stays in claim-page memory and is never persisted.
export type IPrimeGiftVerifyV2Result = {
  code?: string;
  status?: string;
};

export type IPrimeGiftDeviceVerification = {
  hasCode: boolean;
  status?: string;
};

// Stable analytics values for the claim-source question. Labels are localized
// separately; these ids never change once shipped.
export type IPrimeGiftDiscoveryChannel =
  | 'friend'
  | 'x'
  | 'youtube'
  | 'search'
  | 'ai'
  | 'article'
  | 'offline'
  | 'telegram'
  | 'instagram'
  | 'tiktok'
  | 'whatsapp'
  | 'facebook'
  | 'line'
  | 'facebook_instagram'
  | 'online_shop'
  | 'wechat'
  | 'xiaohongshu'
  | 'reddit'
  | 'lihkg'
  | 'ptt_dcard'
  | 'note_blog'
  | 'kakao'
  | 'naver'
  | 'forum'
  | 'podcast'
  | 'discord'
  | 'vk'
  | 'zalo'
  | 'other';

// App locales that have their own option set. Others fall back to `en`.
export type IPrimeGiftDiscoveryOptionSet =
  | 'zh-CN'
  | 'en'
  | 'zh-HK'
  | 'zh-TW'
  | 'ja'
  | 'ko'
  | 'bn'
  | 'hi'
  | 'de'
  | 'es'
  | 'fr'
  | 'id'
  | 'it'
  | 'pt'
  | 'pt-BR'
  | 'ru'
  | 'th'
  | 'uk'
  | 'vi';

export type IPrimeGiftClaimResult = {
  serialNo: string;
  giftMonths?: IPrimeGiftEligibility['giftMonths'];
  addedDays: number;
  finalExpiresAt: number;
  onekeyUserId: string;
  email?: string;
};

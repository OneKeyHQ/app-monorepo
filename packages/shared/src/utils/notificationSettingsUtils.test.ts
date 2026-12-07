import { ENotificationSwitchId } from '../../types/notification';

import {
  applyLegacyNotificationSettingsWrite,
  applyNotificationSettingsV2Patch,
  buildNextNotificationSettings,
  hasNotificationToggleSettings,
  isNotificationSwitchOn,
  mergeNotificationSettingsV2Patch,
  toLegacyNotificationSettings,
} from './notificationSettingsUtils';

import type { INotificationSettingsV2 } from '../../types/notification';

const allOn: INotificationSettingsV2 = {
  schemaVersion: 2,
  pushEnabled: true,
  maxAccount: 20,
  switches: Object.fromEntries(
    Object.values(ENotificationSwitchId).map((id) => [id, true]),
  ),
};

describe('notificationSettingsUtils', () => {
  describe('v1', () => {
    it('treats a config with only account quota as empty', () => {
      expect(hasNotificationToggleSettings({ maxAccount: 20 })).toBe(false);
      expect(hasNotificationToggleSettings({ pushEnabled: false })).toBe(true);
    });

    it('fills category defaults when the first write lands on an empty config', () => {
      expect(
        buildNextNotificationSettings(
          { maxAccount: 20 },
          { pushEnabled: true },
        ),
      ).toEqual({
        maxAccount: 20,
        pushEnabled: true,
        accountActivityPushEnabled: true,
        priceAlertsEnabled: true,
        perpsEnabled: true,
        announcementEnabled: true,
        dailyUpdateEnabled: true,
      });
    });
  });

  describe('v2', () => {
    it('treats a switch the server has not returned as on', () => {
      expect(isNotificationSwitchOn({}, ENotificationSwitchId.referral)).toBe(
        true,
      );
      expect(
        isNotificationSwitchOn(
          { referral: false },
          ENotificationSwitchId.referral,
        ),
      ).toBe(false);
    });

    it('applies and merges patches without touching other switches', () => {
      const patch = mergeNotificationSettingsV2Patch(
        { switches: { perps: false } },
        { switches: { campaigns: false }, pushEnabled: false },
      );
      expect(patch).toEqual({
        pushEnabled: false,
        switches: { perps: false, campaigns: false },
      });
      const next = applyNotificationSettingsV2Patch(allOn, patch);
      expect(next.pushEnabled).toBe(false);
      expect(next.switches).toMatchObject({
        perps: false,
        campaigns: false,
        walletActivity: true,
      });
    });
  });

  describe('v1 compatibility layer', () => {
    it('shows older clients one marketing switch that is on while any is on', () => {
      expect(
        toLegacyNotificationSettings({
          ...allOn,
          switches: { ...allOn.switches, marketUpdates: false },
        }).dailyUpdateEnabled,
      ).toBe(true);
    });

    it('lets an older client turn off everything its account activity switch covered', () => {
      const legacy = toLegacyNotificationSettings(allOn);
      const next = applyLegacyNotificationSettingsWrite(allOn, {
        ...legacy,
        accountActivityPushEnabled: false,
      });
      expect(next.switches).toMatchObject({
        walletActivity: false,
        referral: false,
        service: false,
        perps: true,
      });
    });

    it('ignores fields an older client echoes back unchanged', () => {
      const settings = {
        ...allOn,
        switches: { ...allOn.switches, campaigns: false },
      };
      const legacy = toLegacyNotificationSettings(settings);
      const next = applyLegacyNotificationSettingsWrite(settings, {
        ...legacy,
        perpsEnabled: false,
      });
      expect(next.switches).toMatchObject({
        perps: false,
        campaigns: false,
        marketUpdates: true,
      });
    });

    it('maps the legacy marketing switch to both marketing switches', () => {
      const legacy = toLegacyNotificationSettings(allOn);
      const next = applyLegacyNotificationSettingsWrite(allOn, {
        ...legacy,
        dailyUpdateEnabled: false,
      });
      expect(next.switches).toMatchObject({
        marketUpdates: false,
        campaigns: false,
      });
    });
  });
});

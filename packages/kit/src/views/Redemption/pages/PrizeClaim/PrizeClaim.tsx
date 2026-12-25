import { useCallback, useMemo, useRef, useState } from 'react';

import { useRoute } from '@react-navigation/core';
import { useIntl } from 'react-intl';

import {
  Dialog,
  Form,
  Icon,
  Page,
  SizableText,
  Toast,
  XStack,
  YStack,
} from '@onekeyhq/components';
import { useForm } from '@onekeyhq/components/src/hooks/useForm';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useIsMounted } from '@onekeyhq/kit/src/hooks/useIsMounted';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import systemLocaleUtils from '@onekeyhq/shared/src/locale/systemLocale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EPrizeRedemptionErrorCode } from '@onekeyhq/shared/src/referralCode/prizeClaim';
import type {
  IPrizeAddressValue,
  IPrizeAnswers,
  IPrizeClaimConfig,
  IPrizeClaimField,
  IPrizeCountry,
  IPrizePhoneValue,
} from '@onekeyhq/shared/src/referralCode/prizeClaim';
import { EBtcRewardErrorCode } from '@onekeyhq/shared/src/referralCode/type';
import { EModalReferFriendsRoutes } from '@onekeyhq/shared/src/routes';
import type { IModalReferFriendsParamList } from '@onekeyhq/shared/src/routes';
import { generateUUID } from '@onekeyhq/shared/src/utils/miscUtils';
import stringUtils from '@onekeyhq/shared/src/utils/stringUtils';

import { PrizeSummary } from '../../prize/components/PrizeCard';
import {
  PrizeFormField,
  emptyPrizeAnswer,
} from '../../prize/components/PrizeFieldControl';
import { parsePrizePhone } from '../../prize/phone';
import { toSubmitAnswers } from '../../prize/submit';
import {
  carryOverAnswer,
  isLargeToSmallAddress,
  pickDefaultCountry,
} from '../../prize/utils';

import type { RouteProp } from '@react-navigation/core';
import type { IntlShape } from 'react-intl';

// Taps on a Select or Checkbox go through while the keyboard is up.
const SCROLL_PROPS = {
  showsVerticalScrollIndicator: false,
  keyboardShouldPersistTaps: 'handled' as const,
};

type IRouteParams = RouteProp<
  IModalReferFriendsParamList,
  EModalReferFriendsRoutes.PrizeClaim
>;

function useDefaultCountry(countries: IPrizeCountry[]) {
  const { locale } = useIntl();
  return useMemo(
    () =>
      pickDefaultCountry(
        countries,
        locale,
        systemLocaleUtils.getSystemLocale(),
      ),
    [countries, locale],
  );
}

function formatAddress(a: IPrizeAddressValue, countries: IPrizeCountry[]) {
  const country = countries.find((c) => c.code === a.country)?.name;
  const join = (parts: (string | undefined)[], sep: string) =>
    parts
      .map((part) => part?.trim())
      .filter(Boolean)
      .join(sep);
  // One part per line, the way it is written on a parcel.
  if (isLargeToSmallAddress(a.country)) {
    return join(
      [
        join([country ?? a.country, a.region, a.city], ' '),
        join([a.line1, a.line2], ' '),
        a.postalCode,
      ],
      '\n',
    );
  }
  return join(
    [
      a.line1,
      a.line2,
      join([a.city, join([a.region, a.postalCode], ' ')], ', '),
      country ?? a.country,
    ],
    '\n',
  );
}

function formatAnswer(
  field: IPrizeClaimField,
  value: IPrizeAnswers[string],
  countries: IPrizeCountry[],
): string | undefined {
  if (value === undefined || typeof value === 'boolean') return undefined;
  if (field.type === 'phone') {
    const phone = value as IPrizePhoneValue;
    // The number as it will be sent, in international form.
    return parsePrizePhone(phone)?.formatInternational();
  }
  if (field.type === 'address') {
    const a = value as IPrizeAddressValue;
    return a.city.trim() || a.line1.trim()
      ? formatAddress(a, countries)
      : undefined;
  }
  if (field.type === 'select') {
    const option = field.options?.find((o) => o.value === value);
    return option?.label ?? String(value);
  }
  return String(value).trim() || undefined;
}

interface IConfirmRow {
  key: string;
  field: IPrizeClaimField;
  text: string;
}

function getConfirmRows(
  config: IPrizeClaimConfig,
  answers: IPrizeAnswers,
): IConfirmRow[] {
  return config.fields
    .map((field) => ({
      key: field.key,
      field,
      text: formatAnswer(field, answers[field.key], config.countries ?? []),
    }))
    .filter((row): row is IConfirmRow => Boolean(row.text));
}

/** The title asks about what the dialog shows: address, details or prize. */
function getConfirmTitleId(config: IPrizeClaimConfig, rows: IConfirmRow[]) {
  if (!rows.length) return ETranslations.redemption_btc_confirm_title;
  const hasShippingAddress =
    config.prize.kind === 'physical' &&
    rows.some(({ field }) => field.type === 'address');
  return hasShippingAddress
    ? ETranslations.redemption_prize_confirm_ship__title
    : ETranslations.redemption_prize_confirm_submit__title;
}

/** What the user is about to send, shown once more before submitting. */
function ConfirmSummary({ rows }: { rows: IConfirmRow[] }) {
  // Label column on the left, values aligned on one edge, so each line can
  // be checked against what was typed.
  return (
    <Dialog.ScrollView maxHeight={320}>
      <YStack bg="$bgSubdued" borderRadius="$3" p="$4" gap="$3">
        {rows.map(({ key, field, text }) => (
          <XStack key={key} gap="$3">
            <SizableText
              size="$bodyMd"
              color="$textSubdued"
              width="28%"
              flexShrink={0}
            >
              {field.label}
            </SizableText>
            {/* minWidth lets a long unbroken value (an email) wrap on web. */}
            <SizableText size="$bodyMdMedium" flex={1} minWidth={0}>
              {text}
            </SizableText>
          </XStack>
        ))}
      </YStack>
    </Dialog.ScrollView>
  );
}

function showConfirmDialog({
  config,
  answers,
  intl,
  onConfirm,
  onClose,
}: {
  config: IPrizeClaimConfig;
  answers: IPrizeAnswers;
  intl: IntlShape;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const rows = getConfirmRows(config, answers);
  Dialog.show({
    onClose,
    title: intl.formatMessage({ id: getConfirmTitleId(config, rows) }),
    description: intl.formatMessage({
      id: ETranslations.redemption_prize_confirm_submit__desc,
    }),
    renderContent: rows.length ? (
      <ConfirmSummary rows={rows} />
    ) : (
      // A prize may come without a name; the campaign title always exists.
      <PrizeSummary
        prize={{ ...config.prize, name: config.prize.name || config.title }}
      />
    ),
    onConfirmText: intl.formatMessage({
      id: ETranslations.redemption_prize_submit__action,
    }),
    onConfirm,
  });
}

function PrizeClaimPage() {
  const route = useRoute<IRouteParams>();
  const { code } = route.params;
  // Replaced when the server says the form changed since it was resolved.
  const [config, setConfig] = useState(route.params.config);
  const navigation = useAppNavigation();
  const intl = useIntl();
  const countries = useMemo(() => config.countries ?? [], [config.countries]);
  const defaultCountry = useDefaultCountry(countries);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const isMounted = useIsMounted();
  // A retry of the same payload reuses its key, so the server stores it once.
  const idempotencyRef = useRef<{ payload: string; key: string } | null>(null);
  const failureToastRef = useRef<ReturnType<typeof Toast.error>>(undefined);

  const form = useForm<IPrizeAnswers>({
    defaultValues: Object.fromEntries(
      config.fields.map((f) => [f.key, emptyPrizeAnswer(f, defaultCountry)]),
    ),
    mode: 'onSubmit',
    reValidateMode: 'onChange',
  });

  const idempotencyKeyFor = useCallback((payload: string) => {
    if (idempotencyRef.current?.payload !== payload) {
      idempotencyRef.current = { payload, key: generateUUID() };
    }
    return idempotencyRef.current.key;
  }, []);

  // The code's current state, or null when it could not be loaded. The call can
  // also reject (e.g. a background call timeout); the server message of the
  // failed submit must still be shown then.
  const loadCampaign = useCallback(async () => {
    try {
      const result =
        await backgroundApiProxy.serviceReferralCode.resolveRedemptionCode({
          code,
        });
      return result.success ? result.data.prizeCampaign : null;
    } catch {
      return null;
    }
  }, [code]);

  // Load the new form. Answers carry over only where the field did not
  // change (see carryOverAnswer). A claim already on this device opens its
  // detail instead; only then the result is true.
  const reloadConfig = useCallback(async (): Promise<boolean> => {
    const next = await loadCampaign();
    if (!next || !isMounted.current) return false;
    const { myClaim, ...nextConfig } = next;
    if (myClaim) {
      navigation.replace(EModalReferFriendsRoutes.PrizeClaimDetail, {
        record: myClaim,
      });
      return true;
    }
    const current = form.getValues();
    const previous = new Map(config.fields.map((f) => [f.key, f]));
    const nextCountry = pickDefaultCountry(
      nextConfig.countries ?? [],
      intl.locale,
      systemLocaleUtils.getSystemLocale(),
    );
    form.reset(
      Object.fromEntries(
        nextConfig.fields.map((f) => [
          f.key,
          carryOverAnswer(
            previous.get(f.key),
            f,
            current[f.key],
            config,
            nextConfig,
          ) ?? emptyPrizeAnswer(f, nextCountry),
        ]),
      ),
    );
    setConfig(nextConfig);
    return false;
  }, [config, form, intl.locale, isMounted, loadCampaign, navigation]);

  // A code this device already claimed opens its detail instead of an error.
  const openExistingClaim = useCallback(async () => {
    const myClaim = (await loadCampaign())?.myClaim;
    if (!myClaim || !isMounted.current) return false;
    navigation.replace(EModalReferFriendsRoutes.PrizeClaimDetail, {
      record: myClaim,
    });
    return true;
  }, [isMounted, loadCampaign, navigation]);

  const showFailure = useCallback((title: string) => {
    failureToastRef.current = Toast.error({
      title,
      // Plain toasts with the same title share one card. With an onClose this
      // one keeps its own, so closing it never takes another caller's away.
      onClose: () => undefined,
    });
  }, []);

  const submit = useCallback(
    // Runs after the confirm dialog has closed: the page owns the request,
    // and the form stays locked until it settles, so what was confirmed is
    // what is sent.
    async (answers: IPrizeAnswers) => {
      if (submittingRef.current) return;
      submittingRef.current = true;
      setIsSubmitting(true);
      // The last attempt's failure no longer holds; left alone, it would still
      // be on screen over the success page.
      failureToastRef.current?.close();
      let done = false;
      try {
        const payload = {
          code,
          configVersion: config.configVersion,
          answers: toSubmitAnswers(config.fields, answers),
        };
        const result =
          await backgroundApiProxy.serviceReferralCode.submitPrizeClaim({
            ...payload,
            idempotencyKey: idempotencyKeyFor(
              stringUtils.stableStringify(payload),
            ),
          });
        // Left the page meanwhile: the claim is stored or not, nothing to show.
        if (!isMounted.current) return;
        if (!result.success) {
          // The shared result types codes as BTC errors; prize codes are wider.
          const errorCode: number = result.error.code;
          // Sent before but the answer never arrived: show what was stored.
          if (
            errorCode === EPrizeRedemptionErrorCode.CodeUsed &&
            (await openExistingClaim())
          ) {
            done = true;
            return;
          }
          if (!isMounted.current) return;
          // Whether or not the new form loaded, the error below says that it
          // changed; submitting the old one again retries the load.
          if (
            errorCode === EPrizeRedemptionErrorCode.ConfigChanged &&
            (await reloadConfig())
          ) {
            done = true;
            return;
          }
          if (!isMounted.current) return;
          showFailure(
            result.error.code === EBtcRewardErrorCode.Unknown ||
              !result.error.message
              ? intl.formatMessage({
                  id: ETranslations.redemption_prize_submit_failed__msg,
                })
              : result.error.message,
          );
          return;
        }
        done = true;
        navigation.replace(EModalReferFriendsRoutes.PrizeClaimSuccess, {
          prize: config.prize,
          title: config.successTitle,
          description: config.successDescription,
        });
      } catch {
        if (!isMounted.current) return;
        showFailure(
          intl.formatMessage({
            id: ETranslations.redemption_prize_submit_failed__msg,
          }),
        );
      } finally {
        // A finished claim stays locked so a late tap cannot send it again.
        submittingRef.current = done;
        setIsSubmitting(false);
      }
    },
    [
      code,
      config,
      idempotencyKeyFor,
      intl,
      isMounted,
      navigation,
      openExistingClaim,
      reloadConfig,
      showFailure,
    ],
  );

  const confirmOpenRef = useRef(false);
  // handleSubmit (not trigger) marks the form submitted, so fields
  // re-validate on change after the first attempt.
  const handleSubmit = useCallback(
    () =>
      form.handleSubmit((answers) => {
        if (confirmOpenRef.current || submittingRef.current) return;
        confirmOpenRef.current = true;
        showConfirmDialog({
          config,
          answers,
          intl,
          onConfirm: () => {
            void submit(answers);
          },
          onClose: () => {
            confirmOpenRef.current = false;
          },
        });
      })(),
    [config, form, intl, submit],
  );

  return (
    <Page scrollEnabled scrollProps={SCROLL_PROPS}>
      <Page.Header title={config.title} />
      <Page.Body px="$5" py="$4">
        <YStack gap="$6">
          {/* The prize's own intro wins over the campaign's, so a contact
              form in a shipping campaign does not talk about shipping. */}
          <PrizeSummary
            prize={config.prize}
            description={config.prize.description || config.description}
          />
          {/* Locked while the confirmed answers are on their way. */}
          <YStack
            pointerEvents={isSubmitting ? 'none' : 'auto'}
            collapsable={platformEnv.isNativeAndroid ? false : undefined}
          >
            <Form form={form}>
              {config.fields.map((field) => (
                <PrizeFormField
                  key={field.key}
                  field={field}
                  countries={countries}
                />
              ))}
            </Form>
          </YStack>
          {/* Icon and text share a 16px line, so top alignment also holds
              when the notice wraps. */}
          <XStack gap="$2" ai="flex-start">
            <Icon name="LockOutline" size="$4" color="$iconSubdued" />
            <SizableText flex={1} size="$bodySm" color="$textSubdued">
              {config.privacyNotice}
            </SizableText>
          </XStack>
        </YStack>
      </Page.Body>
      <Page.Footer
        onConfirm={handleSubmit}
        onConfirmText={intl.formatMessage({
          id: ETranslations.redemption_prize_submit__action,
        })}
        confirmButtonProps={{ loading: isSubmitting, disabled: isSubmitting }}
      />
    </Page>
  );
}

export default PrizeClaimPage;

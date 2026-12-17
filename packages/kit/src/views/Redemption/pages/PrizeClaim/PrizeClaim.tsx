import { useCallback, useMemo, useRef, useState } from 'react';

import { useRoute } from '@react-navigation/core';
import { useIntl } from 'react-intl';

import {
  Dialog,
  Divider,
  Form,
  Icon,
  Page,
  SizableText,
  Toast,
  XStack,
  YStack,
} from '@onekeyhq/components';
import type { IDialogInstance } from '@onekeyhq/components';
import { useForm } from '@onekeyhq/components/src/hooks/useForm';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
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
import { usePrizeDemoCopy } from '../../prize/demoCopy';
import { isLargeToSmallAddress, toSubmitAnswers } from '../../prize/utils';

import type { IPrizeDemoCopy } from '../../prize/demoCopy';
import type { RouteProp } from '@react-navigation/core';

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
  return useMemo(() => {
    const region = locale.split('-')[1]?.toUpperCase();
    const guess = region ?? (locale.startsWith('zh') ? 'CN' : 'US');
    return countries.find((c) => c.code === guess) ?? countries[0];
  }, [countries, locale]);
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
    return phone.number ? `${phone.dialCode} ${phone.number}` : undefined;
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
  field: IPrizeClaimField;
  text: string;
}

function ConfirmRows({ rows }: { rows: IConfirmRow[] }) {
  return (
    <YStack gap="$2">
      {rows.map(({ field, text }) => (
        <XStack key={field.key} gap="$4" jc="space-between">
          <SizableText size="$bodyMd" color="$textSubdued" flexShrink={0}>
            {field.label}
          </SizableText>
          <SizableText size="$bodyMdMedium" flex={1} textAlign="right">
            {text}
          </SizableText>
        </XStack>
      ))}
    </YStack>
  );
}

/**
 * Recipient, phone and address read as one shipping label, the way a parcel
 * shows them; the rest stay label/value rows.
 */
function ShippingLabel({
  name,
  phone,
  address,
}: {
  name?: string;
  phone?: string;
  address?: string;
}) {
  return (
    <YStack gap="$1">
      {name || phone ? (
        <XStack gap="$3" flexWrap="wrap" ai="baseline">
          {name ? <SizableText size="$bodyLgMedium">{name}</SizableText> : null}
          {phone ? <SizableText size="$bodyMd">{phone}</SizableText> : null}
        </XStack>
      ) : null}
      {address ? <SizableText size="$bodyMd">{address}</SizableText> : null}
    </YStack>
  );
}

/** What the user is about to send, shown once more before submitting. */
function ConfirmSummary({
  config,
  answers,
}: {
  config: IPrizeClaimConfig;
  answers: IPrizeAnswers;
}) {
  const rows: IConfirmRow[] = config.fields
    .map((field) => ({
      field,
      text: formatAnswer(field, answers[field.key], config.countries ?? []),
    }))
    .filter((row): row is IConfirmRow => Boolean(row.text));
  const pick = (type: IPrizeClaimField['type']) =>
    config.prize.kind === 'physical'
      ? rows.find((row) => row.field.type === type)
      : undefined;
  const address = pick('address');
  const phone = address ? pick('phone') : undefined;
  const name = address ? pick('text') : undefined;
  const labelled = new Set([address, phone, name]);
  const rest = rows.filter((row) => !labelled.has(row));
  return (
    <Dialog.ScrollView maxHeight={320}>
      <YStack bg="$bgSubdued" borderRadius="$3" p="$4" gap="$3">
        {address ? (
          <ShippingLabel
            name={name?.text}
            phone={phone?.text}
            address={address.text}
          />
        ) : null}
        {address && rest.length ? <Divider /> : null}
        {rest.length ? <ConfirmRows rows={rest} /> : null}
      </YStack>
    </Dialog.ScrollView>
  );
}

function showConfirmDialog({
  config,
  answers,
  copy,
  onConfirm,
  onClose,
}: {
  config: IPrizeClaimConfig;
  answers: IPrizeAnswers;
  copy: IPrizeDemoCopy;
  onConfirm: (
    dialog: IDialogInstance & { preventClose: () => void },
  ) => Promise<void>;
  onClose: () => void;
}) {
  Dialog.show({
    onClose,
    title:
      config.prize.kind === 'physical'
        ? copy('confirmShipTitle')
        : copy('confirmInfoTitle'),
    description: copy('confirmDescription'),
    renderContent: <ConfirmSummary config={config} answers={answers} />,
    onConfirmText: copy('submit'),
    onConfirm,
  });
}

function PrizeClaimPage() {
  const route = useRoute<IRouteParams>();
  const { code } = route.params;
  // Replaced when the server says the form changed since it was resolved.
  const [config, setConfig] = useState(route.params.config);
  const navigation = useAppNavigation();
  const copy = usePrizeDemoCopy();
  const countries = useMemo(() => config.countries ?? [], [config.countries]);
  const defaultCountry = useDefaultCountry(countries);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submittingRef = useRef(false);
  // A retry of the same payload reuses its key, so the server stores it once.
  const idempotencyRef = useRef<{ payload: string; key: string } | null>(null);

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

  // Load the new form, keeping what was typed for fields that kept their
  // key and type. A claim already on this device opens its detail instead.
  const reloadConfig = useCallback(async (): Promise<
    'reloaded' | 'claimed' | 'failed'
  > => {
    const result =
      await backgroundApiProxy.serviceReferralCode.resolveRedemptionCode({
        code,
      });
    const next = result.success ? result.data.prizeCampaign : null;
    if (!next) return 'failed';
    const { myClaim, ...nextConfig } = next;
    if (myClaim) {
      navigation.replace(EModalReferFriendsRoutes.PrizeClaimDetail, {
        record: myClaim,
      });
      return 'claimed';
    }
    const current = form.getValues();
    const previousTypes = new Map(config.fields.map((f) => [f.key, f.type]));
    const nextCountry =
      (nextConfig.countries ?? []).find(
        (c) => c.code === defaultCountry?.code,
      ) ?? nextConfig.countries?.[0];
    form.reset(
      Object.fromEntries(
        nextConfig.fields.map((f) => [
          f.key,
          previousTypes.get(f.key) === f.type && current[f.key] !== undefined
            ? current[f.key]
            : emptyPrizeAnswer(f, nextCountry),
        ]),
      ),
    );
    setConfig(nextConfig);
    return 'reloaded';
  }, [code, config.fields, defaultCountry?.code, form, navigation]);

  // A code this device already claimed opens its detail instead of an error.
  const openExistingClaim = useCallback(async () => {
    const result =
      await backgroundApiProxy.serviceReferralCode.resolveRedemptionCode({
        code,
      });
    const myClaim = result.success
      ? result.data.prizeCampaign?.myClaim
      : undefined;
    if (!myClaim) return false;
    navigation.replace(EModalReferFriendsRoutes.PrizeClaimDetail, {
      record: myClaim,
    });
    return true;
  }, [code, navigation]);

  const submit = useCallback(
    async (answers: IPrizeAnswers, dialog: IDialogInstance) => {
      if (submittingRef.current) return;
      submittingRef.current = true;
      setIsSubmitting(true);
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
        if (!result.success) {
          await dialog.close();
          // The shared result types codes as BTC errors; prize codes are wider.
          const errorCode: number = result.error.code;
          // Sent before but the answer never arrived: show what was stored.
          if (
            errorCode === EPrizeRedemptionErrorCode.CodeInvalid &&
            (await openExistingClaim())
          ) {
            return;
          }
          if (errorCode === EPrizeRedemptionErrorCode.ConfigChanged) {
            const reload = await reloadConfig();
            if (reload === 'claimed') return;
            if (reload === 'failed') {
              Toast.error({ title: copy('submitFailed') });
              return;
            }
          }
          Toast.error({
            title:
              result.error.code === EBtcRewardErrorCode.Unknown ||
              !result.error.message
                ? copy('submitFailed')
                : result.error.message,
          });
          return;
        }
        done = true;
        // Close the confirm dialog before leaving the page under it.
        await dialog.close();
        navigation.replace(EModalReferFriendsRoutes.PrizeClaimSuccess, {
          prize: config.prize,
          title: config.successTitle,
          description: config.successDescription,
        });
      } catch {
        Toast.error({ title: copy('submitFailed') });
      } finally {
        // A finished claim stays locked so a late tap cannot send it again.
        submittingRef.current = done;
        setIsSubmitting(false);
      }
    },
    [
      code,
      config,
      copy,
      idempotencyKeyFor,
      navigation,
      openExistingClaim,
      reloadConfig,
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
          copy,
          onConfirm: (dialog) => submit(answers, dialog),
          onClose: () => {
            confirmOpenRef.current = false;
          },
        });
      })(),
    [config, copy, form, submit],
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
          <Form form={form}>
            {config.fields.map((field) => (
              <PrizeFormField
                key={field.key}
                field={field}
                countries={countries}
              />
            ))}
          </Form>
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
        onConfirmText={copy('submit')}
        confirmButtonProps={{ loading: isSubmitting, disabled: isSubmitting }}
      />
    </Page>
  );
}

export default PrizeClaimPage;

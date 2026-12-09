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
import type { IDialogInstance } from '@onekeyhq/components';
import { useForm } from '@onekeyhq/components/src/hooks/useForm';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import type {
  IPrizeAddressValue,
  IPrizeAnswers,
  IPrizeClaimConfig,
  IPrizeClaimField,
  IPrizeCountry,
  IPrizePhoneValue,
} from '@onekeyhq/shared/src/referralCode/prizeClaim';
import { EModalReferFriendsRoutes } from '@onekeyhq/shared/src/routes';
import type { IModalReferFriendsParamList } from '@onekeyhq/shared/src/routes';

import { PrizeCard } from '../../prize/components/PrizeCard';
import {
  PrizeFormField,
  emptyPrizeAnswer,
} from '../../prize/components/PrizeFieldControl';
import { usePrizeDemoCopy } from '../../prize/demoCopy';
import { mockSubmitPrizeClaim } from '../../prize/mockPrizeApi';

import type { IPrizeDemoCopy } from '../../prize/demoCopy';
import type { RouteProp } from '@react-navigation/core';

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

function formatAnswer(
  field: IPrizeClaimField,
  value: IPrizeAnswers[string],
  countries: IPrizeCountry[],
): string | undefined {
  if (value === undefined || value === '' || typeof value === 'boolean') {
    return undefined;
  }
  if (field.type === 'phone') {
    const phone = value as IPrizePhoneValue;
    return phone.number ? `${phone.dialCode} ${phone.number}` : undefined;
  }
  if (field.type === 'address') {
    const a = value as IPrizeAddressValue;
    const country = countries.find((c) => c.code === a.country)?.name;
    return [country, a.region, a.city, a.line1, a.line2, a.postalCode]
      .filter(Boolean)
      .join(' ');
  }
  return String(value).trim();
}

/** What the user is about to send, shown once more before submitting. */
function ConfirmSummary({
  config,
  answers,
}: {
  config: IPrizeClaimConfig;
  answers: IPrizeAnswers;
}) {
  const rows = config.fields
    .map((field) => ({
      field,
      text: formatAnswer(field, answers[field.key], config.countries ?? []),
    }))
    .filter((row) => row.text);
  return (
    <YStack bg="$bgSubdued" borderRadius="$3" p="$3" gap="$2">
      {rows.map(({ field, text }) => (
        <YStack key={field.key} gap="$0.5">
          <SizableText size="$bodySm" color="$textSubdued">
            {field.label}
          </SizableText>
          <SizableText size="$bodyMdMedium">{text}</SizableText>
        </YStack>
      ))}
    </YStack>
  );
}

function showConfirmDialog({
  config,
  answers,
  copy,
  onConfirm,
}: {
  config: IPrizeClaimConfig;
  answers: IPrizeAnswers;
  copy: IPrizeDemoCopy;
  onConfirm: (
    dialog: IDialogInstance & { preventClose: () => void },
  ) => Promise<void>;
}) {
  Dialog.show({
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
  const { code, config } = route.params;
  const navigation = useAppNavigation();
  const copy = usePrizeDemoCopy();
  const countries = useMemo(() => config.countries ?? [], [config.countries]);
  const defaultCountry = useDefaultCountry(countries);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submittingRef = useRef(false);

  const form = useForm<IPrizeAnswers>({
    defaultValues: Object.fromEntries(
      config.fields.map((f) => [f.key, emptyPrizeAnswer(f, defaultCountry)]),
    ),
    mode: 'onSubmit',
    reValidateMode: 'onChange',
  });

  const submit = useCallback(
    async (answers: IPrizeAnswers) => {
      if (submittingRef.current) return;
      submittingRef.current = true;
      setIsSubmitting(true);
      try {
        const result = await mockSubmitPrizeClaim({ code, config, answers });
        if (!result.ok) {
          Toast.error({ title: result.message });
          return;
        }
        navigation.replace(EModalReferFriendsRoutes.PrizeClaimSuccess, {
          kind: config.prize.kind,
          title: config.successTitle,
          description: config.successDescription,
        });
      } catch {
        Toast.error({ title: copy('submitFailed') });
      } finally {
        submittingRef.current = false;
        setIsSubmitting(false);
      }
    },
    [code, config, copy, navigation],
  );

  // handleSubmit (not trigger) marks the form submitted, so fields
  // re-validate on change after the first attempt.
  const handleSubmit = useCallback(
    () =>
      form.handleSubmit((answers) => {
        showConfirmDialog({
          config,
          answers,
          copy,
          onConfirm: () => submit(answers),
        });
      })(),
    [config, copy, form, submit],
  );

  return (
    <Page scrollEnabled>
      <Page.Header title={config.title} />
      <Page.Body px="$5" py="$4">
        <YStack gap="$5">
          <PrizeCard prize={config.prize} />
          {config.description ? (
            <SizableText size="$bodyMd" color="$textSubdued">
              {config.description}
            </SizableText>
          ) : null}
          <Form form={form}>
            {config.fields.map((field) => (
              <PrizeFormField
                key={field.key}
                field={field}
                countries={countries}
              />
            ))}
          </Form>
          <XStack gap="$2" ai="flex-start">
            <Icon name="LockOutline" size="$4" color="$iconSubdued" mt="$0.5" />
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

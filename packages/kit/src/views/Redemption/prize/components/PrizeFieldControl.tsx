import { useMemo, useRef } from 'react';

import { useIntl } from 'react-intl';

import {
  Checkbox,
  Form,
  Input,
  Select,
  Stack,
  TextAreaInput,
  XStack,
  YStack,
} from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type {
  IPrizeAddressValue,
  IPrizeAnswerValue,
  IPrizeClaimField,
  IPrizeCountry,
  IPrizePhoneValue,
} from '@onekeyhq/shared/src/referralCode/prizeClaim';
import stringUtils from '@onekeyhq/shared/src/utils/stringUtils';

import { RedemptionTestIDs } from '../../testIDs';
import { isValidPrizePhone, parsePrizePhone } from '../phone';
import { isCityOptional, isLargeToSmallAddress } from '../utils';

import type { IntlShape } from 'react-intl';

const blankText = (text?: string) => !text?.trim();

/** Untouched counts as blank; an address with only its default country too. */
function isBlank(value: IPrizeAnswerValue): boolean {
  if (value === undefined || value === false) return true;
  if (typeof value === 'string') return blankText(value);
  if (typeof value !== 'object') return false;
  if ('number' in value) return blankText(value.number);
  return [
    value.region,
    value.city,
    value.line1,
    value.line2,
    value.postalCode,
  ].every(blankText);
}

function validateLength(
  field: IPrizeClaimField,
  text: string,
  intl: IntlShape,
): string | true {
  const isDigits = field.pattern === 'digits';
  if (field.minLength && text.length < field.minLength) {
    return intl.formatMessage(
      {
        id: isDigits
          ? ETranslations.redemption_prize_field_min_digits__msg
          : ETranslations.redemption_prize_field_min_length__msg,
      },
      { count: field.minLength },
    );
  }
  if (field.maxLength && text.length > field.maxLength) {
    return intl.formatMessage(
      {
        id: isDigits
          ? ETranslations.redemption_prize_field_max_digits__msg
          : ETranslations.redemption_prize_field_max_length__msg,
      },
      { count: field.maxLength },
    );
  }
  if (field.pattern === 'digits' && !/^\d+$/.test(text)) {
    return intl.formatMessage({
      id: ETranslations.redemption_prize_field_digits_only__msg,
    });
  }
  if (field.pattern === 'alphanumeric' && !/^[0-9a-z]+$/i.test(text)) {
    return intl.formatMessage({
      id: ETranslations.redemption_prize_field_alphanumeric_only__msg,
    });
  }
  return true;
}

/** Client-side check of one field; the server validates again. */
export function validatePrizeField(
  field: IPrizeClaimField,
  value: IPrizeAnswerValue,
  intl: IntlShape,
): string | true {
  if (isBlank(value)) {
    if (!field.required) return true;
    return field.type === 'checkbox'
      ? intl.formatMessage({
          id: ETranslations.redemption_prize_checkbox_required__msg,
        })
      : intl.formatMessage({
          id: ETranslations.redemption_prize_field_required__msg,
        });
  }
  switch (field.type) {
    case 'email': {
      const email = String(value).trim();
      // Not isValidEmail: that one also rejects non-ASCII domains, a limit of
      // the login email provider.
      return stringUtils.validator.isEmail(email)
        ? validateLength(field, email, intl)
        : intl.formatMessage({
            id: ETranslations.redemption_prize_email_invalid__msg,
          });
    }
    case 'phone': {
      const phone = value as IPrizePhoneValue;
      // Check the number that is sent, not the digits as typed.
      const parsed = parsePrizePhone(phone);
      if (!parsed || !isValidPrizePhone(parsed)) {
        return intl.formatMessage({
          id: ETranslations.redemption_prize_phone_invalid__msg,
        });
      }
      return validateLength(
        { ...field, pattern: 'digits' },
        parsed.nationalNumber,
        intl,
      );
    }
    case 'address': {
      const address = value as IPrizeAddressValue;
      const cityOptional = isCityOptional(address.country);
      return (
        Boolean(
          address.country &&
          (address.city.trim() || cityOptional) &&
          address.line1.trim(),
        ) ||
        intl.formatMessage({
          id: cityOptional
            ? ETranslations.redemption_prize_address_incomplete_no_city__msg
            : ETranslations.redemption_prize_address_incomplete__msg,
        })
      );
    }
    case 'select':
      // An option removed by a config change no longer counts as chosen.
      return (
        (field.options ?? []).some((o) => o.value === value) ||
        intl.formatMessage({
          id: ETranslations.redemption_prize_field_required__msg,
        })
      );
    case 'text':
    case 'textarea':
      return validateLength(field, String(value).trim(), intl);
    default:
      return true;
  }
}

export function emptyPrizeAnswer(
  field: IPrizeClaimField,
  defaultCountry?: IPrizeCountry,
): IPrizeAnswerValue {
  switch (field.type) {
    case 'checkbox':
      return false;
    case 'phone':
      return {
        country: defaultCountry?.code ?? '',
        dialCode: defaultCountry?.dialCode ?? '',
        number: '',
      };
    case 'address':
      return { country: defaultCountry?.code ?? '', city: '', line1: '' };
    case 'select':
      return undefined;
    default:
      return '';
  }
}

function useCountryItems(countries: IPrizeCountry[], withDialCode: boolean) {
  return useMemo(
    () =>
      countries.map((c) => ({
        value: c.code,
        label: withDialCode ? `${c.name} ${c.dialCode}` : c.name,
        searchKeywords: [c.code, c.dialCode],
      })),
    [countries, withDialCode],
  );
}

function PhoneInput({
  value,
  onChange,
  hasError,
  countries,
  label,
  testID,
}: {
  value?: IPrizePhoneValue;
  onChange?: (value: IPrizePhoneValue) => void;
  hasError?: boolean;
  countries: IPrizeCountry[];
  label: string;
  testID: string;
}) {
  const intl = useIntl();
  const items = useCountryItems(countries, true);
  const current: IPrizePhoneValue = value ?? {
    country: '',
    dialCode: '',
    number: '',
  };
  // An open Select keeps the onChange it rendered with, and several inputs
  // can report in one tick (autofill). Build each change on the latest value,
  // not on this render's.
  const latest = useRef(current);
  latest.current = current;
  const set = (patch: Partial<IPrizePhoneValue>) => {
    const next = { ...latest.current, ...patch };
    latest.current = next;
    onChange?.(next);
  };
  return (
    <XStack gap="$2">
      <Stack width={120}>
        <Select
          testID={`${testID}-dial-code`}
          title={intl.formatMessage({
            id: ETranslations.redemption_prize_dial_code__title,
          })}
          searchable
          // Apply the choice before closing, so a quick Submit reads it.
          waitForChangeBeforeClose
          items={items}
          value={current.country}
          onChange={(code: string) => {
            const country = countries.find((c) => c.code === code);
            set({ country: code, dialCode: country?.dialCode ?? '' });
          }}
          renderTrigger={() => (
            <Input
              testID={`${testID}-dial-code-input`}
              size="large"
              readonly
              value={current.dialCode}
              placeholder={intl.formatMessage({
                id: ETranslations.redemption_prize_dial_code__title,
              })}
              InputComponentStyle={{ pr: '$1' }}
              addOns={[{ iconName: 'ChevronDownSmallOutline' }]}
            />
          )}
        />
      </Stack>
      <Stack flex={1}>
        <Input
          testID={`${testID}-number`}
          size="large"
          keyboardType="phone-pad"
          accessibilityLabel={label}
          error={hasError}
          value={current.number}
          // Kept as typed, so an extension is read whole once it is
          // complete; parsing cleans it.
          onChangeText={(text) => set({ number: text })}
        />
      </Stack>
    </XStack>
  );
}

function AddressInput({
  value,
  onChange,
  hasError,
  countries,
  testID,
}: {
  value?: IPrizeAddressValue;
  onChange?: (value: IPrizeAddressValue) => void;
  hasError?: boolean;
  countries: IPrizeCountry[];
  testID: string;
}) {
  const intl = useIntl();
  const items = useCountryItems(countries, false);
  const current: IPrizeAddressValue = value ?? {
    country: '',
    city: '',
    line1: '',
  };
  // See PhoneInput.
  const latest = useRef(current);
  latest.current = current;
  const set = (patch: Partial<IPrizeAddressValue>) => {
    const next = { ...latest.current, ...patch };
    latest.current = next;
    onChange?.(next);
  };
  // Mark the required parts still empty when the field has an error.
  const isMissing = (
    key: 'region' | 'city' | 'line1' | 'line2' | 'postalCode',
  ) =>
    Boolean(hasError) &&
    !current[key]?.trim() &&
    (key === 'line1' || (key === 'city' && !isCityOptional(current.country)));
  const input = (
    key: 'region' | 'city' | 'line1' | 'line2' | 'postalCode',
    placeholder: ETranslations,
  ) => (
    <Input
      testID={`${testID}-${key}`}
      size="large"
      placeholder={intl.formatMessage({ id: placeholder })}
      value={current[key] ?? ''}
      error={isMissing(key)}
      onChangeText={(text) => set({ [key]: text })}
    />
  );
  const region = input(
    'region',
    ETranslations.redemption_prize_address_region__title,
  );
  const city = input(
    'city',
    ETranslations.redemption_prize_address_city__title,
  );
  const line1 = input(
    'line1',
    ETranslations.redemption_prize_address_street__title,
  );
  const line2 = input(
    'line2',
    ETranslations.redemption_prize_address_unit__title,
  );
  const postalCode = input(
    'postalCode',
    ETranslations.redemption_prize_address_postal_code__title,
  );
  return (
    <YStack gap="$2">
      <Select
        testID={`${testID}-country`}
        waitForChangeBeforeClose
        title={intl.formatMessage({
          id: ETranslations.redemption_prize_address_country__title,
        })}
        placeholder={intl.formatMessage({
          id: ETranslations.redemption_prize_address_country__title,
        })}
        searchable
        items={items}
        value={current.country}
        onChange={(country: string) => set({ country })}
        defaultTriggerInputProps={{ size: 'large' }}
      />
      {/* Follow how the destination country writes addresses. */}
      {isLargeToSmallAddress(current.country) ? (
        <>
          <XStack gap="$2">
            <Stack flex={1}>{region}</Stack>
            <Stack flex={1}>{city}</Stack>
          </XStack>
          {line1}
          <XStack gap="$2">
            <Stack flex={1}>{line2}</Stack>
            <Stack width="40%">{postalCode}</Stack>
          </XStack>
        </>
      ) : (
        <>
          {line1}
          {line2}
          {city}
          <XStack gap="$2">
            <Stack flex={1}>{region}</Stack>
            <Stack width="40%">{postalCode}</Stack>
          </XStack>
        </>
      )}
    </YStack>
  );
}

/**
 * The control for one field. Returned as the element itself (not wrapped in
 * a component) so Form.Field can bind value and change handlers to it.
 */
function renderFieldInput(
  field: IPrizeClaimField,
  countries: IPrizeCountry[],
  intl: IntlShape,
) {
  const testID = `${RedemptionTestIDs.prizeFieldInput}-${field.key}`;
  switch (field.type) {
    case 'textarea':
      return <TextAreaInput testID={testID} numberOfLines={4} />;
    case 'email':
      return (
        <Input
          testID={testID}
          size="large"
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
        />
      );
    case 'phone':
      return (
        <PhoneInput countries={countries} label={field.label} testID={testID} />
      );
    case 'address':
      return <AddressInput countries={countries} testID={testID} />;
    case 'select':
      return (
        <Select
          testID={testID}
          waitForChangeBeforeClose
          title={field.label}
          placeholder={intl.formatMessage({
            id: ETranslations.redemption_prize_select_placeholder__desc,
          })}
          items={(field.options ?? []).map((o) => ({
            value: o.value,
            label: o.label ?? o.value,
          }))}
          defaultTriggerInputProps={{ size: 'large' }}
        />
      );
    case 'checkbox':
      return (
        <Checkbox
          testID={testID}
          label={field.label}
          labelProps={{ variant: '$bodyMd' }}
          labelContainerProps={{ flex: 1 }}
        />
      );
    default:
      return <Input testID={testID} size="large" />;
  }
}

/** One configured field, bound to the claim form by its key. */
export function PrizeFormField({
  field,
  countries,
}: {
  field: IPrizeClaimField;
  countries: IPrizeCountry[];
}) {
  const intl = useIntl();
  const isCheckbox = field.type === 'checkbox';
  return (
    <Form.Field
      testID={`${RedemptionTestIDs.prizeFieldInput}-${field.key}`}
      name={field.key}
      label={isCheckbox ? undefined : field.label}
      optional={!field.required && !isCheckbox}
      rules={{
        validate: (value: IPrizeAnswerValue) =>
          validatePrizeField(field, value, intl),
      }}
    >
      {renderFieldInput(field, countries, intl)}
    </Form.Field>
  );
}

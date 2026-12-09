import { useMemo, useRef } from 'react';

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
import type {
  IPrizeAddressValue,
  IPrizeAnswerValue,
  IPrizeClaimField,
  IPrizeCountry,
  IPrizePhoneValue,
} from '@onekeyhq/shared/src/referralCode/prizeClaim';

import { RedemptionTestIDs } from '../../testIDs';
import { usePrizeDemoCopy } from '../demoCopy';

import type { IPrizeDemoCopy } from '../demoCopy';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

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
  copy: IPrizeDemoCopy,
): string | true {
  if (field.minLength && text.length < field.minLength) {
    return copy('tooShort', { n: field.minLength });
  }
  if (field.maxLength && text.length > field.maxLength) {
    return copy('tooLong', { n: field.maxLength });
  }
  if (field.pattern === 'digits' && !/^\d+$/.test(text)) {
    return copy('digitsOnly');
  }
  if (field.pattern === 'alphanumeric' && !/^[0-9a-z]+$/i.test(text)) {
    return copy('alphanumericOnly');
  }
  return true;
}

/** Client-side check of one field; the server validates again. */
export function validatePrizeField(
  field: IPrizeClaimField,
  value: IPrizeAnswerValue,
  copy: IPrizeDemoCopy,
): string | true {
  if (isBlank(value)) {
    if (!field.required) return true;
    return field.type === 'checkbox' ? copy('mustCheck') : copy('required');
  }
  switch (field.type) {
    case 'email':
      return EMAIL_PATTERN.test(String(value).trim()) || copy('invalidEmail');
    case 'phone':
      return validateLength(
        { ...field, pattern: 'digits' },
        (value as IPrizePhoneValue).number,
        copy,
      );
    case 'address': {
      const address = value as IPrizeAddressValue;
      return (
        Boolean(
          address.country && address.city.trim() && address.line1.trim(),
        ) || copy('addressIncomplete')
      );
    }
    case 'text':
    case 'textarea':
      return validateLength(field, String(value).trim(), copy);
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
  countries,
  label,
  testID,
}: {
  value?: IPrizePhoneValue;
  onChange?: (value: IPrizePhoneValue) => void;
  countries: IPrizeCountry[];
  label: string;
  testID: string;
}) {
  const copy = usePrizeDemoCopy();
  const items = useCountryItems(countries, true);
  const current: IPrizePhoneValue = value ?? {
    country: '',
    dialCode: '',
    number: '',
  };
  // Select reports its change a moment after closing; read the latest value
  // then, not the one from the render that opened it.
  const latest = useRef(current);
  latest.current = current;
  return (
    <XStack gap="$2">
      <Stack width={120}>
        <Select
          testID={`${testID}-dial-code`}
          title={copy('dialCode')}
          searchable
          items={items}
          value={current.country}
          onChange={(code: string) => {
            const country = countries.find((c) => c.code === code);
            onChange?.({
              ...latest.current,
              country: code,
              dialCode: country?.dialCode ?? '',
            });
          }}
          renderTrigger={() => (
            <Input
              testID={`${testID}-dial-code-input`}
              size="large"
              readonly
              value={current.dialCode}
              placeholder={copy('dialCode')}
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
          value={current.number}
          onChangeText={(text) =>
            onChange?.({ ...current, number: text.replace(/[^\d]/g, '') })
          }
        />
      </Stack>
    </XStack>
  );
}

function AddressInput({
  value,
  onChange,
  countries,
  testID,
}: {
  value?: IPrizeAddressValue;
  onChange?: (value: IPrizeAddressValue) => void;
  countries: IPrizeCountry[];
  testID: string;
}) {
  const copy = usePrizeDemoCopy();
  const items = useCountryItems(countries, false);
  const current: IPrizeAddressValue = value ?? {
    country: '',
    city: '',
    line1: '',
  };
  // See PhoneInput: the country Select reports late.
  const latest = useRef(current);
  latest.current = current;
  const set = (patch: Partial<IPrizeAddressValue>) =>
    onChange?.({ ...latest.current, ...patch });
  return (
    <YStack gap="$2">
      <Select
        testID={`${testID}-country`}
        title={copy('addressCountry')}
        placeholder={copy('addressCountry')}
        searchable
        items={items}
        value={current.country}
        onChange={(country: string) => set({ country })}
        defaultTriggerInputProps={{ size: 'large' }}
      />
      <XStack gap="$2">
        <Stack flex={1}>
          <Input
            testID={`${testID}-region`}
            size="large"
            placeholder={copy('addressRegion')}
            value={current.region ?? ''}
            onChangeText={(region) => set({ region })}
          />
        </Stack>
        <Stack flex={1}>
          <Input
            testID={`${testID}-city`}
            size="large"
            placeholder={copy('addressCity')}
            value={current.city}
            onChangeText={(city) => set({ city })}
          />
        </Stack>
      </XStack>
      <Input
        testID={`${testID}-line1`}
        size="large"
        placeholder={copy('addressLine1')}
        value={current.line1}
        onChangeText={(line1) => set({ line1 })}
      />
      <XStack gap="$2">
        <Stack flex={1}>
          <Input
            testID={`${testID}-line2`}
            size="large"
            placeholder={copy('addressLine2')}
            value={current.line2 ?? ''}
            onChangeText={(line2) => set({ line2 })}
          />
        </Stack>
        <Stack width="40%">
          <Input
            testID={`${testID}-postalCode`}
            size="large"
            placeholder={copy('addressPostalCode')}
            value={current.postalCode ?? ''}
            onChangeText={(postalCode) => set({ postalCode })}
          />
        </Stack>
      </XStack>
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
  copy: IPrizeDemoCopy,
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
          title={field.label}
          placeholder={copy('selectPlaceholder')}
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
  const copy = usePrizeDemoCopy();
  const isCheckbox = field.type === 'checkbox';
  return (
    <Form.Field
      name={field.key}
      label={isCheckbox ? undefined : field.label}
      optional={!field.required && !isCheckbox}
      rules={{
        validate: (value: IPrizeAnswerValue) =>
          validatePrizeField(field, value, copy),
      }}
    >
      {renderFieldInput(field, countries, copy)}
    </Form.Field>
  );
}

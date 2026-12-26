// PROTO(search) — a figure and a change, written as the app writes them.
import { numberFormatAsRenderText } from '@onekeyhq/shared/src/utils/numberUtils';
import type { INumberFormatProps } from '@onekeyhq/shared/src/utils/numberUtils';

export function Num({
  value,
  formatter,
  formatterOptions,
}: { value?: string | number } & INumberFormatProps) {
  if (value === undefined || value === '') {
    return <span className="tw:text-muted-foreground">--</span>;
  }
  const parts = numberFormatAsRenderText(String(value), {
    formatter,
    formatterOptions,
  });
  if (typeof parts === 'string') return parts;
  return parts.map((part, index) => {
    if (typeof part === 'string') return part;
    return part.type === 'sub' ? (
      // How many zeros were left out, as in 0.0₅41.
      // eslint-disable-next-line react/no-array-index-key
      <sub key={index} className="tw:text-[0.6em] tw:leading-0">
        {part.value}
      </sub>
    ) : (
      part.value
    );
  });
}

export function Change({ value }: { value?: number }) {
  if (!value) {
    return (
      <span className="tw:text-muted-foreground">
        <Num value={value} formatter="priceChangeCapped" />
      </span>
    );
  }
  return (
    <span className={value > 0 ? 'tw:text-success' : 'tw:text-destructive'}>
      <Num
        value={value}
        formatter="priceChangeCapped"
        formatterOptions={{ showPlusMinusSigns: true }}
      />
    </span>
  );
}

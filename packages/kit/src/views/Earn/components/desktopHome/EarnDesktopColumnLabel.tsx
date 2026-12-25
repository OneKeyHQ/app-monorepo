import { SizableText } from '@onekeyhq/components';

/** A column's label over the home's wide rows: the holdings' and Your loans' */
export function EarnDesktopColumnLabel({
  children,
  align = 'left',
}: {
  children: string;
  align?: 'left' | 'right';
}) {
  return (
    <SizableText
      size="$bodySmMedium"
      color="$textSubdued"
      textAlign={align}
      numberOfLines={1}
    >
      {children}
    </SizableText>
  );
}

// The passcode's field at the lock's door: the one every place has (components/Password/components/PassField.desktop.tsx), with
// what is only true here. The door is there before the field and is typed into at once, and the mark is part of its answer.
import type { ComponentProps } from 'react';

import { shake } from '@onekeyhq/components/src/desktop/PasscodeField';
import { PassField } from '@onekeyhq/kit/src/components/Password/components/PassField.desktop';

import { takeEarly, typedEarly } from './firstFrame';

const EARLY = { typed: typedEarly, take: takeEarly };
const shakeMark = (input: Element) =>
  shake(input.closest('.unl')?.querySelector('.unl-mark'));

export function LockField(
  props: Omit<
    ComponentProps<typeof PassField>,
    'variant' | 'className' | 'early' | 'onRefuse'
  >,
) {
  return (
    <PassField
      {...props}
      variant="lock"
      className="unl-field"
      early={EARLY}
      onRefuse={shakeMark}
    />
  );
}

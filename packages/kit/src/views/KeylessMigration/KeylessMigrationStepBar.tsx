import { Stack, XStack } from '@onekeyhq/components';

const TOTAL_STEPS = 7;

export function KeylessMigrationStepBar({
  currentStep,
}: {
  currentStep: number;
}) {
  return (
    <XStack
      gap="$1.5"
      px="$5"
      pt="$2"
      pb="$1"
      testID={`keyless-migration-step-bar-${currentStep}`}
    >
      {Array.from({ length: TOTAL_STEPS }, (_, index) => {
        const stepNumber = index + 1;
        const isActive = stepNumber <= currentStep;
        return (
          <Stack
            key={stepNumber}
            flex={1}
            h={3}
            borderRadius="$full"
            bg={isActive ? '$bgPrimary' : '$border'}
          />
        );
      })}
    </XStack>
  );
}

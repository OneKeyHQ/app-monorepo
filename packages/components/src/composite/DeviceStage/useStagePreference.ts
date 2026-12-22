import { useLayoutEffect, useState } from 'react';

// DeviceStage lives outside the replaceable native host. Keep only the
// current step's switch choice here. Credentials stay local to the form.
export function useStagePreference(active: boolean, remembered = true) {
  const [choice, setChoice] = useState<boolean | undefined>(
    active ? remembered : undefined,
  );
  useLayoutEffect(() => {
    // Sample on entry, even if the last save arrived while the panel was
    // parked. A settings broadcast during this visit must not flip the switch.
    setChoice((current) => (active ? (current ?? remembered) : undefined));
  }, [active, remembered]);
  return [choice ?? remembered, setChoice] as const;
}

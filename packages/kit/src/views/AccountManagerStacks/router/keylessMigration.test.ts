import { AccountManagerStacks } from '.';

import { EAccountManagerStacksRoutes } from '@onekeyhq/shared/src/routes/accountManagerStacks';

jest.mock('@onekeyhq/components', () => ({
  Spinner: () => null,
  Stack: () => null,
}));

it('registers the protected migration steps without loading the wizard', () => {
  const steps = AccountManagerStacks.filter(({ name }) =>
    name.startsWith('KeylessMigration'),
  );
  expect(steps.map(({ name }) => name)).toEqual(
    Object.values(EAccountManagerStacksRoutes).filter((name) =>
      name.startsWith('KeylessMigration'),
    ),
  );
  for (const step of steps) {
    expect(step.component).toHaveProperty('preload', expect.any(Function));
    expect(step.dismissOnOverlayPress).toBe(false);
    expect(step.options).toMatchObject({ gestureEnabled: false });
  }
  expect(
    require.cache[require.resolve('../../KeylessMigration/keylessSunsetCopy')],
  ).toBeUndefined();
});

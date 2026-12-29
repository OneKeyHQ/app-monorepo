import {
  buildSubSettingsPaneStack,
  resolveLinkPaneRootOptions,
} from './subSettingsStack';

jest.mock('./basicSubSettingsModalStack', () => ({
  BasicSubSettingsModalStack: [
    { name: 'SettingNotificationsModal', component: () => null },
  ],
}));

const Pane = () => null;

describe('resolveLinkPaneRootOptions', () => {
  it('gives the iOS 26 pane root an opaque header that content stays below', () => {
    // OK-69826 / OK-69827: on the transparent Liquid Glass header the
    // notification switches and the dApp empty state started behind the title.
    expect(
      resolveLinkPaneRootOptions({ isNativeIOS26Plus: true, bgColor: '#fff' }),
    ).toEqual({
      headerTransparent: false,
      headerStyle: { backgroundColor: '#fff' },
      scrollEdgeEffects: { top: 'hidden' },
    });
  });

  it('keeps the default root header elsewhere', () => {
    expect(
      resolveLinkPaneRootOptions({ isNativeIOS26Plus: false, bgColor: '#fff' }),
    ).toBeUndefined();
  });
});

describe('buildSubSettingsPaneStack', () => {
  it('applies root options to the pane screen only', () => {
    const rootOptions = { headerTransparent: false };
    const [root, ...pushed] = buildSubSettingsPaneStack(
      'Notifications',
      Pane,
      rootOptions,
    );
    expect(root).toEqual({
      name: 'Notifications',
      component: Pane,
      options: rootOptions,
    });
    expect(pushed).toHaveLength(1);
    expect(pushed[0]).not.toHaveProperty('options');
  });

  it('leaves the pane screen without options when none are given', () => {
    const [root] = buildSubSettingsPaneStack('Connections', Pane);
    expect(root).toEqual({ name: 'Connections', component: Pane });
  });
});

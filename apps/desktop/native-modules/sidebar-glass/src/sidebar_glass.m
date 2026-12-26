// macOS 27's Liquid Glass under an Electron window's page, the way a native AppKit window has it: the window's
// content-background material, a flat copy of it at 70% so less of the desktop shows, and AppKit's own sidebar glass on
// top. The whole stack reaches 8pt past the window on every side, so the bright rim Liquid Glass draws along its own edge
// is cut off by the window. Loaded by app/libs/sidebarGlass.ts.
#import <AppKit/AppKit.h>
#include <node_api.h>

static const CGFloat kOutset = 8;
static const CGFloat kFlat = 0.7;

// Chromium re-sorts the window's views after the page loads and puts views it does not know about on top, so the
// host draws itself below its siblings by layer depth instead of relying on its place among them, and never takes
// a click: everything passes through to the page.
@interface OKSidebarGlassHost : NSView
@end

@implementation OKSidebarGlassHost
- (NSView *)hitTest:(NSPoint)point {
  return nil;
}
- (void)keepBelow {
  self.wantsLayer = YES;
  self.layer.zPosition = -1000;
}
- (void)viewDidMoveToWindow {
  [super viewDidMoveToWindow];
  [self keepBelow];
}
- (void)layout {
  [super layout];
  [self keepBelow];
}
@end

static OKSidebarGlassHost *gHost = nil;
static NSSplitViewController *gSplit = nil;

static napi_value NapiBool(napi_env env, bool value) {
  napi_value result;
  napi_get_boolean(env, value, &result);
  return result;
}

// AppKit draws its sidebar as this glass from macOS 27 on.
static bool IsSupportedSystem(void) {
  return [[NSProcessInfo processInfo] isOperatingSystemAtLeastVersion:(NSOperatingSystemVersion){27, 0, 0}];
}

// isSupported() -> boolean
static napi_value IsSupported(napi_env env, napi_callback_info info) {
  (void)info;
  return NapiBool(env, IsSupportedSystem());
}

static NSVisualEffectView *WindowMaterial(NSRect frame, NSVisualEffectState state) {
  NSVisualEffectView *view = [[NSVisualEffectView alloc] initWithFrame:frame];
  view.material = NSVisualEffectMaterialContentBackground;
  view.blendingMode = NSVisualEffectBlendingModeWithinWindow;
  view.state = state;
  view.autoresizingMask = NSViewWidthSizable | NSViewHeightSizable;
  return view;
}

// attach(nativeWindowHandle: Buffer) -> boolean
static napi_value Attach(napi_env env, napi_callback_info info) {
  size_t argc = 1;
  napi_value argv[1];
  napi_get_cb_info(env, info, &argc, argv, NULL, NULL);
  if (argc < 1) return NapiBool(env, false);
  void *data = NULL;
  size_t length = 0;
  if (napi_get_buffer_info(env, argv[0], &data, &length) != napi_ok || length < sizeof(void *)) {
    return NapiBool(env, false);
  }
  if (!IsSupportedSystem()) return NapiBool(env, false);
  NSView *contentView = (__bridge NSView *)(*(void **)data);
  if (![contentView isKindOfClass:[NSView class]]) return NapiBool(env, false);

  [gHost removeFromSuperview];
  OKSidebarGlassHost *host = [[OKSidebarGlassHost alloc] initWithFrame:NSInsetRect(contentView.bounds, -kOutset, -kOutset)];
  host.autoresizingMask = NSViewWidthSizable | NSViewHeightSizable;
  [host keepBelow];
  [host addSubview:WindowMaterial(host.bounds, NSVisualEffectStateFollowsWindowActiveState)];
  NSVisualEffectView *flat = WindowMaterial(host.bounds, NSVisualEffectStateInactive);
  flat.alphaValue = kFlat;
  [host addSubview:flat];
  // A split view whose only item is a sidebar fills the window; the page covers all but our sidebar. No collapsing or
  // spring-loading, so it adds no hover strips at the edges.
  NSViewController *sidebar = [[NSViewController alloc] init];
  sidebar.view = [[NSView alloc] initWithFrame:host.bounds];
  NSSplitViewItem *item = [NSSplitViewItem sidebarWithViewController:sidebar];
  item.canCollapse = NO;
  item.springLoaded = NO;
  item.minimumThickness = 0;
  item.maximumThickness = 100000;
  NSSplitViewController *split = [[NSSplitViewController alloc] init];
  [split addSplitViewItem:item];
  split.view.frame = host.bounds;
  split.view.autoresizingMask = NSViewWidthSizable | NSViewHeightSizable;
  [host addSubview:split.view];
  // Below the page, as Electron puts its own material; the page is clear only over the sidebar.
  [contentView addSubview:host positioned:NSWindowBelow relativeTo:nil];
  gHost = host;
  gSplit = split;
  return NapiBool(env, true);
}

// setDark(dark: boolean): the app's own theme, which can differ from the system's.
static napi_value SetDark(napi_env env, napi_callback_info info) {
  size_t argc = 1;
  napi_value argv[1];
  bool dark = false;
  napi_get_cb_info(env, info, &argc, argv, NULL, NULL);
  if (argc < 1 || napi_get_value_bool(env, argv[0], &dark) != napi_ok) return NapiBool(env, false);
  gHost.appearance = [NSAppearance appearanceNamed:dark ? NSAppearanceNameDarkAqua : NSAppearanceNameAqua];
  return NapiBool(env, gHost != nil);
}

NAPI_MODULE_INIT() {
  napi_property_descriptor properties[] = {
      {"isSupported", NULL, IsSupported, NULL, NULL, NULL, napi_default, NULL},
      {"attach", NULL, Attach, NULL, NULL, NULL, napi_default, NULL},
      {"setDark", NULL, SetDark, NULL, NULL, NULL, napi_default, NULL},
  };
  napi_define_properties(env, exports, sizeof(properties) / sizeof(properties[0]), properties);
  return exports;
}

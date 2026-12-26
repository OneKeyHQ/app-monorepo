export interface ISidebarGlassModule {
  /** macOS 27 or later. */
  isSupported(): boolean;
  /** Puts the glass under the page of the window with this native handle. */
  attach(nativeWindowHandle: Buffer): boolean;
  /** Follows the app's own theme, which can differ from the system's. */
  setDark(dark: boolean): boolean;
}

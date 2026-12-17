import type { createStackNavigator } from '../StackNavigator';

// Native builds use `createStackNavigator` in `ModalFlowNavigator` and never
// call the web modal navigator. This stub keeps web-only modal modules out of
// the iOS/Android Metro dependency graph.
const createWebModalNavigator: typeof createStackNavigator = () =>
  undefined as never;

export default createWebModalNavigator;

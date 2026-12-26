// One guard per change-password dialog. A close request and a submit must
// claim the same lifecycle synchronously, before either waits for native UI.
export function createPasswordUpdateCloseGuard() {
  let state: 'idle' | 'updating' | 'closing' = 'idle';

  return {
    tryStart: () => {
      if (state !== 'idle') {
        return false;
      }
      state = 'updating';
      return true;
    },
    finish: () => {
      if (state === 'updating') {
        state = 'idle';
      }
    },
    canClose: () => {
      if (state === 'updating') {
        return false;
      }
      state = 'closing';
      return true;
    },
  };
}

export type IPasswordUpdateCloseGuard = ReturnType<
  typeof createPasswordUpdateCloseGuard
>;

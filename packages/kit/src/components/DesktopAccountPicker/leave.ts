// Something of the app's own opens: the picker goes first, and has let go of the keyboard by then.
const LEFT_MS = 120;
export const leaveFor = (close: () => void, open: () => void) => {
  close();
  setTimeout(open, LEFT_MS);
};

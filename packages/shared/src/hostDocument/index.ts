import { createContext, useContext } from 'react';

/**
 * Another document the app renders a part of itself into, such as a floating
 * window of its page. That part's overlays show in that document, and what it
 * draws or listens for belongs to that document's window.
 */
const HostDocumentContext = createContext<Document | undefined>(undefined);

export const HostDocumentProvider = HostDocumentContext.Provider;

/** Undefined in the app's own document. */
export function useHostDocument(): Document | undefined {
  return useContext(HostDocumentContext);
}

// What the support screens keep in memory belongs to one identity. Their stores
// load with them and not with the app, so each says how to clear itself.
const clears = new Set<() => void>();

export const onSupportIdentityChange = (clear: () => void) => {
  clears.add(clear);
};

export const clearSupportMemory = () => clears.forEach((clear) => clear());

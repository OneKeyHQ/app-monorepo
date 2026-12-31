// Reads something of each. One that fails goes without it, and the others are there all the same.
export const readEach = <T extends object, R extends object>(
  all: T[],
  read: (one: T) => Promise<R>,
): Promise<(T & Partial<R>)[]> =>
  Promise.all(
    all.map(async (one) => {
      try {
        return { ...one, ...(await read(one)) };
      } catch {
        return one as T & Partial<R>;
      }
    }),
  );

export function readEip712TypeFields(fields: unknown) {
  if (!Array.isArray(fields)) return undefined;
  const declarations = new Map<string, string>();
  for (const entry of fields as unknown[]) {
    const { name, type } = (entry ?? {}) as { name?: unknown; type?: unknown };
    if (
      typeof name !== 'string' ||
      !name ||
      typeof type !== 'string' ||
      !type ||
      declarations.has(name)
    ) {
      return undefined;
    }
    declarations.set(name, type);
  }
  return declarations;
}

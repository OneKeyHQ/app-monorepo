export function getCfRay(
  headers: Record<string, string | string[]> | undefined,
): string | undefined {
  const entry = Object.entries(headers ?? {}).find(
    ([name]) => name.toLowerCase() === 'cf-ray',
  );
  const value = entry?.[1];
  const rayId = (Array.isArray(value) ? value[0] : value)?.trim();
  return rayId || undefined;
}

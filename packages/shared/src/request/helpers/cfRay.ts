export function getCfRay(
  headers: Record<string, string | string[]> | undefined,
): string | undefined {
  const entry = Object.entries(headers ?? {}).find(
    ([name]) => name.toLowerCase() === 'cf-ray',
  );
  const value = entry?.[1];
  const rayId = (Array.isArray(value) ? value[0] : value)?.trim();
  return rayId && /^[\da-f]{16,32}(?:-[a-z]{3})?$/i.test(rayId)
    ? rayId
    : undefined;
}

const bindingValues: Readonly<Record<string, number>> = {
  cloudBindingRequestMissing: -15107,
  cloudBindingRequestMismatch: -15108,
  cloudBindingRequestExpired: -15109,
  cloudBindingCloudChanged: -15110,
  cloudBindingRequestFailed: -15111,
  cloudBindingRegisterFailed: -15112,
  cloudBindingInvalidRequest: -15113,
};

function object(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown> : undefined;
}

/** Only recognized binding codes override the page's existing fallback. */
export function getCloudBindingErrorKey(response: unknown): string | undefined {
  const body = object(response);
  if (!body) return undefined;
  const raw = object(body.error);
  const nested = object(raw?.error);
  const candidates = [object(nested?.data), object(raw?.data), object(body.data), body];
  for (const candidate of candidates) {
    if (!candidate) continue;
    const value = typeof candidate.value === 'number' ? candidate.value
      : typeof candidate.code === 'string' ? bindingValues[candidate.code] : undefined;
    if (value === undefined || !Object.values(bindingValues).includes(value)) continue;
    return `errors:${value}`;
  }
  return undefined;
}

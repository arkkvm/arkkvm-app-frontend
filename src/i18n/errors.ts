import i18n from '@/i18n';

export enum ErrorMessageKey {
  RpcChannelClosed = 'rpcChannelClosed',
  RpcDataChannelMissing = 'rpcDataChannelMissing',
  RpcChannelNotReady = 'rpcChannelNotReady',
  RpcRequestTimedOut = 'rpcRequestTimedOut',
  RpcError = 'rpcError',
  Unknown = 'unknown',
}

export type ErrorMessageOptions = Record<string, string | number | undefined>;

export function getErrorMessage(
  key: ErrorMessageKey,
  options?: ErrorMessageOptions,
  locale?: 'en' | 'zh'
): string {
  const lng = locale ?? (i18n.language as 'en' | 'zh');
  const t = i18n.getFixedT(lng);
  return t(`messages:errors.${key}`, options);
}

// Business values live in the errors namespace; protocol codes retain their original meaning.
export function getRpcErrorMessage(error: unknown): string {
  if (!error || typeof error !== 'object' || Array.isArray(error)) {
    return i18n.t('errors:-19001');
  }
  const message = 'message' in error && typeof error.message === 'string' && error.message.trim()
    ? error.message : undefined;
  if ('code' in error && typeof error.code === 'number' && [-32700, -32600, -32601, -32602].includes(error.code)) {
    return message || i18n.t('errors:-19001');
  }
  const data = 'data' in error ? error.data : undefined;
  if (typeof data === 'string' && data.trim()) return data;
  if (data && typeof data === 'object' && !Array.isArray(data)) {
    if ('value' in data && typeof data.value === 'number') {
      const key = `errors:${data.value}`;
      if (i18n.exists(key)) return i18n.t(key);
    }
    if ('code' in data && typeof data.code === 'string') {
      // Old control errors have code/message but no numeric value.
      if (
        !('value' in data) &&
        ['controlDenied', 'controlBusy', 'controlStale', 'mcpDisabled'].includes(data.code) &&
        'message' in data &&
        typeof data.message === 'string' &&
        data.message.trim()
      ) return data.message;
      return i18n.t('errors:-19001');
    }
    if ('value' in data) return i18n.t('errors:-19001');
  }
  return message && message !== 'Internal error'
    ? message
    : i18n.t('errors:-19001');
}

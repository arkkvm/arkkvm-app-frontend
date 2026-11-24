import { createLogger } from './logger';
import { normalizeCloudOrigin, normalizeDeviceId } from './security';

const logger = createLogger('CloudRegistration');

const KEY = 'arkkvm:pending-cloud-registration';
const MAX_AGE = 5 * 60 * 1000;

// Diagnostic only: never log raw credentials or URLs containing credentials.
export function logCloudRegistration(
  stage: string,
  deviceId: string | null,
  _credentials: unknown = {},
  details: Record<string, string | number | boolean | null> = {}
): void {
  const timestamp = new Date().toISOString();
  logger.info('[cloud-registration]', { stage, deviceId, timestamp, ...details });

}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export interface CloudRegistrationContext {
  requestId: string;
  deviceId: string;
  deviceReturnTo: string;
  name: string;
  firmwareVersion: string;
  systemVersion: string;
  createdAt: number;
}

function optionalString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value : null;
}

function normalizeDeviceCallback(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const origin = normalizeCloudOrigin(value);
  if (!origin) return null;
  try {
    return new URL(value).pathname === '/ad-login' ? `${origin}/ad-login` : null;
  } catch {
    return null;
  }
}

export function beginCloudRegistrationContext(input: {
  requestId?: string;
  deviceId: string;
  deviceReturnTo: string;
  firmwareVersion?: string | null;
  preserveName?: boolean;
  systemVersion?: string | null;
}): void {
  const deviceId = normalizeDeviceId(input.deviceId);
  const deviceReturnTo = normalizeDeviceCallback(input.deviceReturnTo);
  if (!deviceId || !deviceReturnTo) return;
  const existing = readCloudRegistrationContext(deviceId);
  sessionStorage.setItem(KEY, JSON.stringify({
    deviceId,
    requestId: input.requestId || existing?.requestId || '',
    deviceReturnTo,
    name: input.preserveName ? existing?.name || 'arkkvm' : 'arkkvm',
    firmwareVersion: input.firmwareVersion || '',
    systemVersion: input.systemVersion || (input.preserveName ? existing?.systemVersion : '') || '',
    createdAt: Date.now(),
  } satisfies CloudRegistrationContext));
}

export function saveCloudRegistrationName(deviceId: string, name: string): boolean {
  const context = readCloudRegistrationContext(deviceId);
  const trimmedName = name.trim();
  if (!context || !trimmedName) return false;
  sessionStorage.setItem(KEY, JSON.stringify({ ...context, name: trimmedName }));
  return true;
}

export function readCloudRegistrationContext(deviceId: string): CloudRegistrationContext | null {
  try {
    const value: unknown = JSON.parse(sessionStorage.getItem(KEY) || 'null');
    const normalizedId = normalizeDeviceId(deviceId);
    const deviceReturnTo = isRecord(value) ? normalizeDeviceCallback(value.deviceReturnTo) : null;
    if (!isRecord(value) || !deviceReturnTo || typeof value.createdAt !== 'number' ||
      !Number.isFinite(value.createdAt) || value.createdAt > Date.now() ||
      Date.now() - value.createdAt > MAX_AGE) {
      clearCloudRegistrationContext();
      return null;
    }
    const storedId = normalizeDeviceId(value.deviceId);
    if (!storedId) { clearCloudRegistrationContext(); return null; }
    if (!normalizedId || storedId !== normalizedId) return null;
    return {
      deviceId: normalizedId,
      requestId: optionalString(value.requestId) || '',
      deviceReturnTo,
      name: optionalString(value.name) || 'arkkvm',
      firmwareVersion: optionalString(value.firmwareVersion) || '',
      systemVersion: optionalString(value.systemVersion) || '',
      createdAt: value.createdAt,
    };
  } catch {
    clearCloudRegistrationContext();
    return null;
  }
}

export function clearCloudRegistrationContext(): void {
  try { sessionStorage.removeItem(KEY); } catch { /* Storage may be unavailable. */ }
}

// Remove any credentials retained by an older frontend, preserving only the
// parsed metadata of a valid pending request when the user switches accounts.
export function clearCloudRegistrationCredentials(): void {
  try {
    const value: unknown = JSON.parse(sessionStorage.getItem(KEY) || 'null');
    const id = isRecord(value) ? normalizeDeviceId(value.deviceId) : null;
    const context = id ? readCloudRegistrationContext(id) : null;
    if (!context) { clearCloudRegistrationContext(); return; }
    sessionStorage.setItem(KEY, JSON.stringify(context));
  } catch { clearCloudRegistrationContext(); }
}

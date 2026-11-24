import type { WakeOnLanDevice } from '@/api/rpc/network';
import { validators } from './regex';

export const DEFAULT_WOL_BROADCAST = '255.255.255.255';
export const DEFAULT_WOL_PORT = 9;

export function isValidWolIPv4(value: string): boolean {
  return value.trim() === value && validators.isValidIPv4(value);
}

function ipv4ToUint32(value: string): number {
  return value.split('.').reduce((address, octet) => (address * 256 + Number(octet)) >>> 0, 0);
}

/** Includes the valid boundary masks /0 and /32. */
export function isValidIPv4Netmask(value: string): boolean {
  if (!isValidWolIPv4(value)) return false;
  const inverse = (~ipv4ToUint32(value)) >>> 0;
  return (inverse & (inverse + 1)) === 0;
}

/** Returns null for invalid inputs; unsigned conversion avoids negative addresses. */
export function calculateBroadcastAddress(ip: string, netmask: string): string | null {
  if (!isValidWolIPv4(ip) || !isValidIPv4Netmask(netmask)) return null;
  const broadcast = (ipv4ToUint32(ip) | ~ipv4ToUint32(netmask)) >>> 0;
  return [24, 16, 8, 0].map(shift => (broadcast >>> shift) & 255).join('.');
}

export function parseWolPort(value: string): number | null {
  if (!/^\d+$/.test(value) || value.trim() !== value) return null;
  const port = Number(value);
  return Number.isSafeInteger(port) && port >= 1 && port <= 65535 ? port : null;
}

/** Reject the entire invalid list rather than drop entries and overwrite saved devices. */
export function parseWakeOnLanDevices(value: unknown): WakeOnLanDevice[] | null {
  if (!Array.isArray(value)) return null;
  const devices: WakeOnLanDevice[] = [];
  for (const entry of value) {
    const item: unknown = entry;
    if (!item || typeof item !== 'object' ||
        !('name' in item) || typeof item.name !== 'string' ||
        !('macAddress' in item) || typeof item.macAddress !== 'string') return null;
    const broadcastAddress = 'broadcastAddress' in item ? item.broadcastAddress ?? DEFAULT_WOL_BROADCAST : DEFAULT_WOL_BROADCAST;
    const port = 'port' in item ? item.port ?? DEFAULT_WOL_PORT : DEFAULT_WOL_PORT;
    if (typeof broadcastAddress !== 'string' || !isValidWolIPv4(broadcastAddress) ||
        typeof port !== 'number' || !Number.isInteger(port) || port < 1 || port > 65535) return null;
    devices.push({ ...item, name: item.name, macAddress: item.macAddress, broadcastAddress, port });
  }
  return devices;
}

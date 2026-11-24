import { request } from '@/api';
import type { kvmIceConfigResponse } from '@/api/types';

/** Establish Cookie/CSRF state before the protected ICE POST. */
export async function loadCloudIceConfig(signal?: AbortSignal) {
  const session = await request.get('/me', { signal });
  if (!session.success || signal?.aborted) return { success: false as const, code: session.code };
  const response = await request.post<kvmIceConfigResponse>('/webrtc/ice_config', {}, { signal });
  if (!response.success || signal?.aborted) return { success: false as const, code: response.code };
  const servers = response.data?.iceServers;
  if (!servers) return { success: false as const, code: 502 };
  return { success: true as const, iceServers: Array.isArray(servers) ? servers : [servers] };
}

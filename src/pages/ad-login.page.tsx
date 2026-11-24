import { request } from '@/api';
import { verifyCloudSession } from '@/utils/webrtcSignalingAuth';
import { TopNavbar, WelcomeBackground } from '@/components';
import DeviceConnectionFailure from '@/components/auth/DeviceConnectionFailure';
import { Button } from '@/components/ui/button';
import { useAppStore } from '@/stores';
import {
  beginCloudRegistrationContext,
  readCloudRegistrationContext,
} from '@/utils/cloudRegistrationContext';
import { env } from '@/utils/env';
import { getCloudBindingErrorKey } from '@/utils/cloudBindingError';
import { normalizeCloudOrigin, normalizeDeviceId } from '@/utils/security';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';

export const meta = {};

export default function AdLoginRoute() {
  const { t } = useTranslation('common');
  const navigate = useNavigate();
  const setToken = useAppStore(state => state.setToken);
  const [error, setError] = useState('');
  const [authenticated, setAuthenticated] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const handoff = useRef(new URLSearchParams(window.location.hash.slice(1)));
  const registered = useRef(false);
  const registration = useRef<ReturnType<typeof request.post> | null>(null);
  useEffect(() => {
    window.history.replaceState(window.history.state, '', window.location.pathname);
    const controller = new AbortController();
    let cancelled = false;
    const timer = window.setTimeout(() => controller.abort(), 30000);
    void (async () => {
      try {
        setError('');
        setAuthenticated(false);
        if (env.target === 'cloud') {
          const token = await verifyCloudSession(env.apiBaseUrl, controller.signal);
          if (cancelled) return;
          setToken(token);
          setAuthenticated(true);
          const entry: unknown = JSON.parse(
            sessionStorage.getItem('arkkvm:binding-request') || 'null'
          );
          const pending =
            typeof entry === 'object' && entry !== null && 'requestId' in entry ? entry : null;
          const requestId =
            pending && typeof pending.requestId === 'string' ? pending.requestId : null;
          if (!requestId) {
            navigate('/devices/list', { replace: true });
            return;
          }
          const response = await request.get<{ deviceId: string; deviceReturnTo: string }>(
            `/device-bindings/${encodeURIComponent(requestId)}`,
            { signal: controller.signal }
          );
          if (cancelled) return;
          const deviceId = normalizeDeviceId(response.data?.deviceId);
          if (!response.success || !deviceId) throw new Error('Expired request');
          const previous = readCloudRegistrationContext(deviceId);
          beginCloudRegistrationContext({
            requestId,
            deviceId,
            deviceReturnTo: response.data.deviceReturnTo,
            preserveName: previous?.requestId === requestId,
            firmwareVersion:
              pending && 'firmwareVersion' in pending && typeof pending.firmwareVersion === 'string'
                ? pending.firmwareVersion
                : '',
            systemVersion:
              pending && 'systemVersion' in pending && typeof pending.systemVersion === 'string'
                ? pending.systemVersion
                : '',
          });
          navigate(`/devices/${deviceId}/connect`, { replace: true });
        } else {
          const requestId = handoff.current.get('requestId');
          const token = handoff.current.get('token');
          const deviceId = normalizeDeviceId(handoff.current.get('deviceId'));
          if (!requestId || !token || !deviceId) throw new Error('Invalid handoff');

          if (!registered.current) {
            registration.current ??= request.post(
              '/cloud/register',
              { requestId, token },
              { timeout: 30000 }
            );
            const response = await registration.current;
            if (!response.success) {
              registration.current = null;
              throw response;
            }
            registered.current = true;
          }
          if (cancelled) return;
          const state = await request.get<{ appUrl?: string }>('/cloud/state', {
            signal: controller.signal,
          });
          if (cancelled) return;
          const origin = normalizeCloudOrigin(state.data?.appUrl);
          if (!state.success || !origin) throw new Error('Cloud unavailable');
          window.location.replace(`${origin}/devices/${deviceId}/connect?complete=1`);
        }
      } catch (cause: unknown) {
        if (!registered.current) registration.current = null;
        if (!cancelled) {
          const key = env.target === 'device' ? getCloudBindingErrorKey(cause) : undefined;
          setError(key ? t(key) :
            t(env.target === 'device' ? 'deviceConnect.restartBinding' : 'adLoginError.description'));
        }
      } finally {
        window.clearTimeout(timer);
      }
    })();
    return () => {
      cancelled = true;
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [attempt, navigate, setToken, t]);
  return (
    <div className="flex min-h-screen flex-col">
      <TopNavbar showLinks={false} showLoggedIn={env.target === 'cloud' && authenticated} />
      {error ? (
        <WelcomeBackground
          showLogo={false}
          minHeight="min-h-0"
          className="min-h-0! flex flex-1 items-center bg-(--bg-primary)"
        >
          <main className="w-full py-16">
            <DeviceConnectionFailure
              title={t(
                env.target === 'device' ? 'deviceConnect.bindingExpiredTitle' : 'connectionFailed'
              )}
              paragraphs={env.target === 'cloud' ? [error, t('adLoginError.pairingHint')] : [error]}
              actions={
                env.target === 'device' ? (
                  <Button
                    variant="primary"
                    onClick={() => window.location.replace('/?settings=accessibility')}
                  >
                    {t('deviceConnect.returnToDevice')}
                  </Button>
                ) : (
                  <Button variant="primary" onClick={() => setAttempt(value => value + 1)}>
                    {t('deviceConnect.retry')}
                  </Button>
                )
              }
            />
          </main>
        </WelcomeBackground>
      ) : (
        <main className="flex flex-1 items-center justify-center px-6 text-center">
          <p role="status" className="text-sm text-muted-foreground">
            {t('deviceConnect.finishing')}
          </p>
        </main>
      )}
    </div>
  );
}

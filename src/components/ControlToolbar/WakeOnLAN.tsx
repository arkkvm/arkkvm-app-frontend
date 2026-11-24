import { getRpcErrorMessage } from '@/i18n/errors';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useJsonRpc } from '@/hooks/useJsonRpc';
import { cn } from '@/lib/utils';
import type { WakeOnLanDevice as WakeOnLANDevice } from '@/api/rpc/network';
import { ChevronDown } from 'lucide-react';
import WolBroadcastCalculator from './WolBroadcastCalculator';
import {
  DEFAULT_WOL_BROADCAST,
  DEFAULT_WOL_PORT,
  isValidWolIPv4,
  parseWakeOnLanDevices,
  parseWolPort,
} from '@/utils/wakeOnLan';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RiDeleteBin5Line } from 'react-icons/ri';
import { toast } from 'sonner';
import { createLogger } from '@/utils/logger';

const logger = createLogger('WakeOnLAN');

interface WakeOnLANProps {
  onWake?: (device: WakeOnLANDevice) => void;
  onClose?: () => void;
}

const WakeOnLAN: React.FC<WakeOnLANProps> = ({ onWake }) => {
  const [send, isConnected, sendAsync] = useJsonRpc();
  const { t } = useTranslation('common');
  const [view, setView] = useState<'list' | 'add'>('list');
  const [devices, setDevices] = useState<WakeOnLANDevice[]>([
    // { name: 'Remote Device 001', macAddress: '00:11:22:33:45:67' },
    // { name: 'Remote Device 002', macAddress: '00:11:22:33:45:68' }
  ]);

  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [calculatorOpen, setCalculatorOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [devicesLoaded, setDevicesLoaded] = useState(false);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Add-device form state
  const [newDevice, setNewDevice] = useState({
    name: '',
    macAddress: '',
    broadcastAddress: DEFAULT_WOL_BROADCAST,
    port: String(DEFAULT_WOL_PORT),
  });
  const [errors, setErrors] = useState({
    name: '',
    macAddress: '',
    broadcastAddress: '',
    port: '',
  });

  // Unified helper to clear validation errors
  const clearError = useCallback((field?: keyof typeof errors) => {
    if (field) {
      setErrors(prev => ({ ...prev, [field]: '' }));
    } else {
      setErrors({ name: '', macAddress: '', broadcastAddress: '', port: '' });
    }
  }, []);

  // Clear all errors and reset form
  const resetForm = useCallback(() => {
    setNewDevice({
      name: '',
      macAddress: '',
      broadcastAddress: DEFAULT_WOL_BROADCAST,
      port: String(DEFAULT_WOL_PORT),
    });
    setAdvancedOpen(false);
    setCalculatorOpen(false);
    clearError();
  }, [clearError]);

  // Validate MAC address format
  const validateMacAddress = (mac: string): boolean => {
    const macRegex = /^([0-9A-Fa-f]{2}[:-]){5}([0-9A-Fa-f]{2})$|^[0-9A-Fa-f]{12}$/;
    const isValid = macRegex.test(mac);
    return isValid;
  };

  // Normalize MAC address to canonical format
  const formatMacAddress = (mac: string): string => {
    // Remove all non-hex characters
    const cleanMac = mac.replace(/[^0-9A-Fa-f]/g, '');
    // Add colon separators when length is 12
    if (cleanMac.length === 12) {
      return cleanMac.match(/.{2}/g)?.join(':') || cleanMac;
    }
    return mac;
  };
  useEffect(() => {
    setDevicesLoaded(false);
    if (!isConnected) return;
    let cancelled = false;
    void sendAsync({ method: 'getWakeOnLanDevices' }, { showUnhandledErrorToast: false }).then(response => {
      const { success, result } = response;
      if (cancelled) return;
      const loaded = success ? parseWakeOnLanDevices(result) : null;
      if (!loaded) {
        toast.error(!response.success && response.error ? getRpcErrorMessage(response.error) : t('wol.toastLoadFailed'));
        return;
      }
      setDevices(loaded);
      setDevicesLoaded(true);
    });
    return () => {
      cancelled = true;
    };
  }, [sendAsync, isConnected, t]);
  const handleWakeDevice = useCallback(
    (device: WakeOnLANDevice) => {
      send({
        method: 'sendWOLMagicPacket',
        params: { macAddress: device.macAddress },
        onResponse: resp => {
          if ('error' in resp) {
            toast.error(getRpcErrorMessage(resp.error));
          } else {
            toast.success(t('wol.toastSendSuccess'));
            onWake?.(device);
          }
        },
      });
    },
    [send, t, onWake]
  );

  const handleDeleteDevice = (macAddress: string) => {
    const nDevices = devices.filter(d => d.macAddress !== macAddress);
    asynSetWakeOnLanDevices(nDevices, 'delete');
  };

  const validateForm = useCallback((): boolean => {
    const newErrors = { name: '', macAddress: '', broadcastAddress: '', port: '' };
    let isValid = true;
    // Validate device name
    if (!newDevice.name.trim()) {
      newErrors.name = t('wol.errorNameRequired');
      isValid = false;
    } else if (newDevice.name.trim().length < 2) {
      newErrors.name = t('wol.errorNameMinLength');
      isValid = false;
    }
    // Validate MAC address
    const trimmedMac = newDevice.macAddress.trim();
    if (!trimmedMac) {
      newErrors.macAddress = t('wol.errorMacRequired');
      isValid = false;
    } else if (!validateMacAddress(trimmedMac)) {
      newErrors.macAddress = t('wol.errorMacInvalid');
      isValid = false;
    }
    if (!isValidWolIPv4(newDevice.broadcastAddress)) {
      newErrors.broadcastAddress = t('wol.errorIPv4Invalid');
      isValid = false;
    }
    if (parseWolPort(newDevice.port) === null) {
      newErrors.port = t('wol.errorPortInvalid');
      isValid = false;
    }
    if (newErrors.broadcastAddress || newErrors.port) setAdvancedOpen(true);
    setErrors(newErrors);
    return isValid;
  }, [newDevice, t]);
  const asynSetWakeOnLanDevices = useCallback(
    async (nextDevices: WakeOnLANDevice[], type = 'add') => {
      if (savingRef.current || !devicesLoaded || !isConnected) return;
      savingRef.current = true;
      setSaving(true);
      const params = { params: { devices: nextDevices } };
      if (type === 'add') {
        logger.info('setWakeOnLanDevices', params);
      }
      const response = await sendAsync({
        method: 'setWakeOnLanDevices',
        params,
      }, { showUnhandledErrorToast: false });
      if (!mountedRef.current) return;
      if (!response.success) {
        savingRef.current = false;
        setSaving(false);
        toast.error(response.error ? getRpcErrorMessage(response.error) : t('wol.toastSaveFailed'));
        return;
      }
      // Older firmware may accept the request while silently dropping new fields.
      const saved = await sendAsync({ method: 'getWakeOnLanDevices' }, { showUnhandledErrorToast: false });
      if (!mountedRef.current) return;
      savingRef.current = false;
      setSaving(false);
      const confirmed = saved.success ? parseWakeOnLanDevices(saved.result) : null;
      if (!confirmed) {
        toast.error(!saved.success && saved.error ? getRpcErrorMessage(saved.error) : t('wol.toastVerifyFailed'));
        return;
      }
      setDevices(confirmed);
      const matches =
        confirmed.length === nextDevices.length &&
        nextDevices.every(expected => {
          const actual = confirmed.find(device => device.macAddress === expected.macAddress);
          return (
            actual &&
            actual.name === expected.name &&
            actual.broadcastAddress === (expected.broadcastAddress ?? DEFAULT_WOL_BROADCAST) &&
            actual.port === (expected.port ?? DEFAULT_WOL_PORT)
          );
        });
      if (!matches) {
        toast.error(t('wol.toastSettingsNotSaved'));
        return;
      }
      toast.success(type === 'add' ? t('wol.toastAddSuccess') : t('wol.toastDeleteSuccess'));
      resetForm();
      setView('list');
    },
    [sendAsync, devicesLoaded, isConnected, t, resetForm]
  );
  const handleAddDevice = useCallback(() => {
    if (savingRef.current || !devicesLoaded || !isConnected) return;
    if (validateForm()) {
      const formattedMac = formatMacAddress(newDevice.macAddress);

      // Check whether a device with the same MAC already exists
      const existingDevice = devices.find(d => d.macAddress === formattedMac);
      if (existingDevice) {
        setErrors(prev => ({
          ...prev,
          macAddress: t('wol.errorMacDuplicate'),
        }));
        return;
      }

      const device: WakeOnLANDevice = {
        name: newDevice.name.trim(),
        macAddress: formattedMac,
        broadcastAddress: newDevice.broadcastAddress,
        port: parseWolPort(newDevice.port) ?? DEFAULT_WOL_PORT,
      };

      asynSetWakeOnLanDevices([...devices, device]);
    }
  }, [newDevice, devices, validateForm, asynSetWakeOnLanDevices, devicesLoaded, isConnected, t]);

  const handleBack = () => {
    setView('list');
    resetForm();
  };

  if (view === 'add') {
    return (
      <div className="w-full text-[var(--text-color)] rounded-lg">
        <h2 className="font-semibold mb-2 text-[var(--text-color)] text-base">{t('wol.title')}</h2>

        <div className="space-y-[12px]">
          <div>
            <Input
              label={t('wol.deviceNameLabel')}
              id="device-name"
              allowChinese
              size="mini"
              placeholder={t('wol.deviceNamePlaceholder')}
              value={newDevice.name}
              onChange={e => {
                setNewDevice({ ...newDevice, name: e.target.value });
                // Clear field error
                if (errors.name) {
                  clearError('name');
                }
              }}
              className={cn(
                'mt-1  border-gray-700 text-[var(--text-color)] placeholder-gray-400',
                errors.name && 'border-red-500 focus:border-red-500'
              )}
            />
            {errors.name && <p className="text-caption text-red-400 mt-1">{errors.name}</p>}
          </div>

          <div>
            <Input
              label={t('wol.macLabel')}
              id="mac-address"
              size="mini"
              placeholder={t('wol.macPlaceholder')}
              value={newDevice.macAddress}
              onChange={e => {
                const value = e.target.value;
                setNewDevice({ ...newDevice, macAddress: value });
                // Clear field error
                if (errors.macAddress) {
                  clearError('macAddress');
                }
              }}
              onBlur={() => {
                // Auto-normalize MAC address on blur
                if (newDevice.macAddress && validateMacAddress(newDevice.macAddress)) {
                  setNewDevice({
                    ...newDevice,
                    macAddress: formatMacAddress(newDevice.macAddress),
                  });
                }
              }}
              className={cn(
                'mt-1  border-[var(--border-color)] text-[var(--text-color)] placeholder-gray-400',
                errors.macAddress && 'border-red-500 focus:border-red-500'
              )}
            />
            {errors.macAddress && (
              <p className="text-caption text-red-400 mt-1">{errors.macAddress}</p>
            )}
            <p className="text-micro text-gray-500 mt-1">{t('wol.macFormatsHint')}</p>
          </div>
          <div>
            <button
              type="button"
              className="flex items-center gap-1 text-sm"
              aria-expanded={advancedOpen}
              aria-controls="wol-advanced-settings"
              onClick={() => setAdvancedOpen(open => !open)}
            >
              {t('wol.advancedSettings')}
              <ChevronDown
                aria-hidden="true"
                className={cn('size-4 transition-transform', !advancedOpen && '-rotate-90')}
              />
            </button>
            <div id="wol-advanced-settings" hidden={!advancedOpen} className="mt-3 space-y-3 pl-4">
              <div>
                <label htmlFor="wol-broadcast" className="mb-1 block text-sm">
                  {t('wol.broadcastAddress')}
                </label>
                <div className="flex flex-wrap items-start gap-2">
                  <Input
                    id="wol-broadcast"
                    size="mini"
                    className="min-w-0 flex-1"
                    value={newDevice.broadcastAddress}
                    aria-invalid={!!errors.broadcastAddress}
                    aria-describedby={errors.broadcastAddress ? 'wol-broadcast-error' : undefined}
                    onChange={event => {
                      setNewDevice(prev => ({ ...prev, broadcastAddress: event.target.value }));
                      clearError('broadcastAddress');
                    }}
                  />
                  <Button size="mini" variant="primary" onClick={() => setCalculatorOpen(true)}>
                    {t('wol.calculate')}
                  </Button>
                </div>
                {errors.broadcastAddress && (
                  <p
                    id="wol-broadcast-error"
                    role="alert"
                    className="mt-1 text-caption text-destructive"
                  >
                    {errors.broadcastAddress}
                  </p>
                )}
              </div>
              <div>
                <Input
                  id="wol-port"
                  label={t('wol.udpPort')}
                  size="mini"
                  inputMode="numeric"
                  value={newDevice.port}
                  aria-label={t('wol.udpPort')}
                  aria-invalid={!!errors.port}
                  aria-describedby={errors.port ? 'wol-port-error' : undefined}
                  onChange={event => {
                    setNewDevice(prev => ({ ...prev, port: event.target.value }));
                    clearError('port');
                  }}
                />
                {errors.port && (
                  <p
                    id="wol-port-error"
                    role="alert"
                    className="mt-1 text-caption text-destructive"
                  >
                    {errors.port}
                  </p>
                )}
              </div>
              <p className="text-caption text-warning">{t('wol.directedBroadcastHint')}</p>
            </div>
          </div>
        </div>
        {calculatorOpen && (
          <WolBroadcastCalculator
            onClose={() => setCalculatorOpen(false)}
            onApply={broadcastAddress => {
              setNewDevice(prev => ({ ...prev, broadcastAddress }));
              clearError('broadcastAddress');
            }}
          />
        )}

        <div className="flex justify-between mt-6">
          <Button size="mini" variant="default" onClick={handleBack} disabled={saving}>
            <span>←</span>
            {t('wol.backButton')}
          </Button>
          <Button
            size="mini"
            onClick={handleAddDevice}
            disabled={saving || !devicesLoaded || !isConnected}
            variant="primary"
          >
            {t('wol.addDeviceButton')}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full min-w-0 text-[var(--text-color)] rounded-lg flex flex-col min-h-0">
      {/* Fixed header */}
      <div className="flex-shrink-0">
        <h2 className="text-h1 mb-2 text-[var(--text-color)]">{t('wol.title')}</h2>
        <p className="text-sub mb-4">{t('wol.subtitle')}</p>
      </div>

      {/* Scrollable device list area */}
      <div className="flex-1 overflow-y-auto min-w-0 min-h-0 mb-4 max-h-[50vh]">
        <div className="space-y-3 pr-2">
          {devices.map((device, index) => (
            <div
              key={`${device.macAddress}-${index}`}
              className="flex min-w-0 items-end justify-between gap-3 p-[12px] rounded-[4px] border border-[var(--border-color)]"
            >
              <div className="min-w-0 flex-1">
                <div className="truncate text-body text-[var(--text-color)]" title={device.name}>{device.name}</div>
                <div className="text-caption text-gray-400">{device.macAddress}</div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <Button
                  size="mini"
                  variant="primary"
                  disabled={saving}
                  onClick={() => handleWakeDevice(device)}
                >
                  {t('wol.wakeButton')}
                </Button>
                <Button
                  size="mini"
                  variant="destructive"
                  disabled={saving || !devicesLoaded || !isConnected}
                  onClick={() => handleDeleteDevice(device.macAddress)}
                >
                  {/* {t('wol.wakeDel')} */}
                  <RiDeleteBin5Line></RiDeleteBin5Line>
                </Button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Fixed footer action */}
      <div className="flex-shrink-0 flex justify-end pt-2]">
        <Button
          disabled={saving || !devicesLoaded || !isConnected}
          onClick={() => {
            setView('add');
            resetForm(); // clear previous validation errors and form values
          }}
          size="mini"
          variant="primary"
        >
          {t('wol.addDeviceButton')}
        </Button>
      </div>
    </div>
  );
};

export default WakeOnLAN;

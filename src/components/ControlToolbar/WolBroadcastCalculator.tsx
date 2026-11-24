import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Dialog } from '@/components/Dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { calculateBroadcastAddress, isValidIPv4Netmask, isValidWolIPv4 } from '@/utils/wakeOnLan';

export default function WolBroadcastCalculator({ onClose, onApply }: {
  onClose: () => void;
  onApply: (broadcast: string) => void;
}) {
  const { t } = useTranslation('common');
  const [ip, setIp] = useState('');
  const [netmask, setNetmask] = useState('');
  const [errors, setErrors] = useState({ ip: '', netmask: '' });
  const result = calculateBroadcastAddress(ip, netmask) || '';

  const ipError = () => !ip ? t('wol.errorIPv4Required') : !isValidWolIPv4(ip) ? t('wol.errorIPv4Invalid') : '';
  const netmaskError = () => !netmask ? t('wol.errorNetmaskRequired') : !isValidIPv4Netmask(netmask) ? t('wol.errorNetmaskInvalid') : '';

  const calculate = () => {
    setErrors({ ip: ipError(), netmask: netmaskError() });
  };

  return (
    <Dialog open onOpenChange={open => { if (!open) onClose(); }}
      width={448}
      contentClassName="z-[201]"
      overlayClassName="z-[200]"
      title={t('wol.calculatorTitle')} description={t('wol.calculatorDescription')}
      footerSlot={<div className="flex justify-between gap-2 pb-6">
        <Button size="mini" onClick={onClose}>{t('wol.cancel')}</Button>
        <Button size="mini" variant="primary" disabled={!result} onClick={() => { onApply(result); onClose(); }}>
          {t('wol.apply')}
        </Button>
      </div>}>
      <div className="space-y-4">
        <div>
          <Input id="wol-calc-ip" label={t('wol.ipv4Address')} size="mini" value={ip} placeholder="192.168.66.66"
            aria-label={t('wol.ipv4Address')}
            required aria-invalid={!!errors.ip} aria-describedby={errors.ip ? 'wol-calc-ip-error' : undefined}
            onBlur={() => setErrors(prev => ({ ...prev, ip: ipError() }))}
            onChange={event => { setIp(event.target.value); setErrors(prev => ({ ...prev, ip: '' })); }} />
          {errors.ip && <p id="wol-calc-ip-error" role="alert" className="mt-1 text-caption text-destructive">{errors.ip}</p>}
        </div>
        <div>
          <Input id="wol-calc-netmask" label={t('wol.ipv4Netmask')} size="mini" value={netmask} placeholder="255.255.248.0"
            aria-label={t('wol.ipv4Netmask')}
            required aria-invalid={!!errors.netmask} aria-describedby={errors.netmask ? 'wol-calc-netmask-error' : undefined}
            onBlur={() => setErrors(prev => ({ ...prev, netmask: netmaskError() }))}
            onChange={event => { setNetmask(event.target.value); setErrors(prev => ({ ...prev, netmask: '' })); }} />
          {errors.netmask && <p id="wol-calc-netmask-error" role="alert" className="mt-1 text-caption text-destructive">{errors.netmask}</p>}
        </div>
        <div className="flex justify-end"><Button size="mini" variant="primary" onClick={calculate}>{t('wol.calculate')}</Button></div>
        <div className="border-t border-border pt-4">
          <label htmlFor="wol-calc-result" className="mb-1 block text-sm">{t('wol.broadcastAddress')}</label>
          <Input id="wol-calc-result" size="mini" readOnly value={result} />
        </div>
      </div>
    </Dialog>
  );
}

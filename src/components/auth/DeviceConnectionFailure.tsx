// @no-export
import type { ReactNode } from 'react';
import { StatusPalette } from '@/ui/statusColors';
import { TriangleAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';

interface DeviceConnectionFailureProps {
  title: string;
  paragraphs: string[];
  deviceId?: string;
  actions?: ReactNode;
}

/** Shared connection-failure presentation; callers own copy and actions. */
export default function DeviceConnectionFailure({
  title, paragraphs, deviceId, actions,
}: DeviceConnectionFailureProps) {
  const { t } = useTranslation('common');
  return (
    <section role="alert" className="mx-auto w-full max-w-3xl space-y-6 px-4 text-center sm:px-0">
      <TriangleAlert aria-hidden="true" className={`mx-auto size-10 ${StatusPalette.error}`} />
      <h1 className="text-4xl font-bold leading-tight text-text">{title}</h1>
      {paragraphs.map((paragraph, index) => (
        <p key={index} className="whitespace-pre-line wrap-anywhere text-lg leading-7 text-muted-foreground">
          {paragraph}
        </p>
      ))}
      {deviceId && <p className="wrap-anywhere text-lg leading-7 text-muted-foreground">
        {t('deviceConnect.failureSerial', { serial: deviceId })}
      </p>}
      {actions && <div className="flex flex-wrap justify-center gap-3">{actions}</div>}
    </section>
  );
}

import { cn } from '@/utils';
import { getDeviceSnapshot } from '@/utils/deviceSnapshot';
import { useTranslation } from 'react-i18next';

interface DeviceCardPreviewProps {
  online: boolean;
  deviceId?: string;
  className?: string;
}

function PreviewPlaceholder({ online }: { online: boolean }) {
  const { t } = useTranslation('common');
  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center gap-2">
      <svg
        width="32"
        height="32"
        viewBox="0 0 32 32"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="opacity-20 text-[var(--text-secondary)]"
      >
        <rect
          x="2"
          y="4"
          width="28"
          height="18"
          rx="2"
          stroke="currentColor"
          strokeWidth="1.5"
        />
        <path
          d="M10 28h12M16 22v6"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
      </svg>
      <span className="text-[10px] text-[var(--text-secondary)] opacity-40 select-none">
        {t(online ? 'deviceCard.previewUnavailable' : 'deviceCard.status.offline')}
      </span>
    </div>
  );
}

export default function DeviceCardPreview({
  online,
  deviceId,
  className,
}: DeviceCardPreviewProps) {
  const { t } = useTranslation('common');
  const snapshot = deviceId ? getDeviceSnapshot(deviceId) : null;

  return (
    <div
      className={cn(
        'relative w-full h-full overflow-hidden rounded-[2px] bg-[var(--bg-button-color)]',
        className
      )}
    >
      {online && snapshot ? (
        <img
          src={snapshot}
          alt={t('deviceCard.lastSnapshot')}
          title={t('deviceCard.lastSnapshot')}
          className="absolute inset-0 w-full h-full object-contain opacity-60"
          draggable={false}
        />
      ) : (
        <PreviewPlaceholder online={online} />
      )}
    </div>
  );
}

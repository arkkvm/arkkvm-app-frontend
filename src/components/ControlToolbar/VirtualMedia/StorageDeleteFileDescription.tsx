import { useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

export default function StorageDeleteFileDescription({ filename }: { filename: string }) {
  const { t } = useTranslation('virtualMedia');
  const measureRef = useRef<HTMLSpanElement>(null);
  const [displayName, setDisplayName] = useState(filename);

  useLayoutEffect(() => {
    const measure = measureRef.current;
    if (!measure) return;

    const update = () => {
      if (!measure.clientWidth) return;
      const maxHeight = Number.parseFloat(getComputedStyle(measure).lineHeight) * 3;
      const fits = (text: string) => {
        measure.textContent = text;
        return measure.scrollHeight <= maxHeight + 1;
      };
      if (fits(filename)) {
        setDisplayName(filename);
        return;
      }

      const characters = Array.from(filename);
      const shorten = (count: number) => {
        const head = Math.ceil(count / 2);
        const tail = Math.floor(count / 2);
        return `${characters.slice(0, head).join('')}...${tail ? characters.slice(-tail).join('') : ''}`;
      };
      let low = 0;
      let high = characters.length - 1;
      while (low < high) {
        const middle = Math.ceil((low + high) / 2);
        if (fits(shorten(middle))) low = middle;
        else high = middle - 1;
      }
      setDisplayName(shorten(low));
    };

    update();
    const observer = new ResizeObserver(update);
    observer.observe(measure);
    return () => observer.disconnect();
  }, [filename]);

  return (
    <span className="block min-w-0 space-y-2">
      <span className="block">{t('storageDialog.deleteFilePrompt')}</span>
      <span className="relative block min-w-0 leading-5 wrap-anywhere whitespace-pre-wrap" title={filename}>
        <span className="sr-only">{filename}</span>
        <span aria-hidden="true" className="line-clamp-3">{displayName}</span>
        <span ref={measureRef} aria-hidden="true" className="pointer-events-none invisible absolute inset-x-0 top-0" />
      </span>
      <span className="block">{t('storageDialog.deleteFileWarning')}</span>
    </span>
  );
}

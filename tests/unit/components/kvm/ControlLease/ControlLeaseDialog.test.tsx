// @no-export
import React from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import { ControlLeaseDialog } from '@/components/kvm/ControlLease/ControlLeaseDialog';

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

describe('ControlLeaseDialog focus', () => {
  it.each(['agent', 'request'] as const)('moves KVM focus into the %s dialog without taking control', async kind => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    const host = document.createElement('div');
    const kvm = document.createElement('div');
    kvm.tabIndex = 0;
    host.append(kvm);
    document.body.append(host);
    const mount = document.createElement('div');
    host.append(mount);
    const root = createRoot(mount);
    const onAction = vi.fn();
    const onViewOnly = vi.fn();
    kvm.focus();
    expect(document.activeElement).toBe(kvm);
    try {
      await React.act(async () => root.render(<ControlLeaseDialog
        prompt={kind === 'agent' ? { kind } : { kind, requestId: 'request-1' }}
        busy={false} error={null} onAction={onAction} onViewOnly={onViewOnly}
      />));
      const focused = document.activeElement as HTMLElement;
      expect(focused.textContent).toBe(kind === 'agent' ? 'controlLease.activeTitle' : 'controlLease.requestTitle');
      expect(focused.tagName).toBe('H2');
      expect(focused.tabIndex).toBe(-1);
      expect(focused.closest('[role="alertdialog"]')).not.toBeNull();
      expect(focused.closest('[aria-hidden="true"]')).toBeNull();
      expect(onAction).not.toHaveBeenCalled();
      const button = document.querySelector('[role="alertdialog"] button') as HTMLButtonElement;
      await React.act(async () => button.focus());
      expect(document.activeElement).toBe(button);
      await React.act(async () => button.click());
      if (kind === 'request') expect(onAction).toHaveBeenCalledWith('denyControl');
      else expect(onViewOnly).toHaveBeenCalledOnce();
      // The controlled dialog waits for its owner to process the async operation.
      expect(document.querySelector('[role="alertdialog"]')).not.toBeNull();
    } finally {
      await React.act(async () => root.unmount());
      host.remove();
    }
  });
});

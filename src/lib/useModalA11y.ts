import { useEffect, useRef } from 'react';

/**
 * 모달 공통 접근성 처리.
 * 열릴 때 포커스를 모달 안으로 옮기고, Tab을 모달 안에 가두고,
 * Esc로 닫고(onClose가 있을 때만), 닫힐 때 직전에 포커스가 있던 곳으로 되돌린다.
 */
export function useModalA11y(isOpen: boolean, onClose?: () => void) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!isOpen) return;

    const container = containerRef.current;
    const previouslyFocused = document.activeElement as HTMLElement | null;

    const getFocusable = (): HTMLElement[] => {
      if (!container) return [];
      const nodes = container.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
      );
      const visible: HTMLElement[] = [];
      nodes.forEach((el) => {
        // 화면에 실제로 보이는 요소만 (숨겨진 입력란 등 제외)
        if (el.getClientRects().length > 0) visible.push(el);
      });
      return visible;
    };

    (getFocusable()[0] ?? container)?.focus();

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        const close = onCloseRef.current;
        if (close) {
          e.preventDefault();
          close();
        }
        return;
      }
      if (e.key !== 'Tab' || !container) return;

      const focusable = getFocusable();
      if (focusable.length === 0) {
        e.preventDefault();
        container.focus();
        return;
      }

      const firstEl = focusable[0];
      const lastEl = focusable[focusable.length - 1];
      const active = document.activeElement as HTMLElement | null;

      if (!active || !container.contains(active)) {
        e.preventDefault();
        (e.shiftKey ? lastEl : firstEl).focus();
      } else if (e.shiftKey && active === firstEl) {
        e.preventDefault();
        lastEl.focus();
      } else if (!e.shiftKey && active === lastEl) {
        e.preventDefault();
        firstEl.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      if (previouslyFocused && document.contains(previouslyFocused)) {
        previouslyFocused.focus();
      }
    };
  }, [isOpen]);

  return containerRef;
}

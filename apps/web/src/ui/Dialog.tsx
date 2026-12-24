import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { Overlay, useOverlay } from 'react-aria';
import { Button as AriaButton, Dialog as AriaDialog, Heading } from 'react-aria-components';
import { t } from '../text/ro';
import { Icon } from './Icons';
import { dismiss } from './motion';
import { dismissConfirmations } from './Toast';

export interface DialogProps {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  isDismissable?: boolean;
  size?: 'sm' | 'md' | 'lg';
}

export function Dialog(props: DialogProps) {
  return props.isOpen ? <DialogSurface {...props} /> : null;
}

// ModalOverlay writes viewport and scroll-lock styles inline. Overlay keeps
// React Aria's portal and focus scope while CSS handles layout and scrolling.
export function DialogSurface({
  onOpenChange,
  title,
  children,
  footer,
  isDismissable = true,
  size = 'md',
  sheet = false,
}: Omit<DialogProps, 'isOpen'> & { sheet?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  // An earlier confirmation must not cover the new dialog.
  useLayoutEffect(dismissConfirmations, []);
  useLayoutEffect(() => {
    const overlay = ref.current?.parentElement;
    if (!overlay) return;
    const background = Array.from(document.body.children).filter(
      (child) => !child.contains(overlay) && !child.hasAttribute('inert'),
    );
    for (const child of background) child.setAttribute('inert', '');
    return () => {
      for (const child of background) child.removeAttribute('inert');
    };
  }, []);
  const close = () => dismiss(() => onOpenChange(false));
  const { overlayProps, underlayProps } = useOverlay(
    { isOpen: true, isDismissable, isKeyboardDismissDisabled: !isDismissable, onClose: close },
    ref,
  );
  const overlayClass = sheet ? 'tf-modal-overlay tf-modal-overlay-sheet' : 'tf-modal-overlay';
  const modalClass = size === 'md' ? 'tf-modal' : `tf-modal tf-modal-${size}`;

  return (
    <Overlay shouldContainFocus restoreFocus>
      <div {...underlayProps} className={overlayClass}>
        <div {...overlayProps} ref={ref} className={sheet ? 'tf-sheet-modal' : modalClass}>
          <AriaDialog
            className="tf-dialog-surface"
            render={(props) => <section {...props} aria-modal="true" />}
          >
            {sheet ? <div className="tf-sheet-handle" aria-hidden="true" /> : null}
            <div className="tf-dialog-header">
              <Heading slot="title" className="tf-dialog-title">
                {title}
              </Heading>
              {isDismissable ? (
                <AriaButton
                  type="button"
                  className="tf-btn tf-btn-ghost tf-btn-sm"
                  aria-label={t.common.close}
                  onPress={close}
                >
                  <Icon name="x" className="tf-icon-sm" />
                </AriaButton>
              ) : null}
            </div>
            <div className="tf-dialog-body">{children}</div>
            {footer ? <div className="tf-dialog-footer">{footer}</div> : null}
          </AriaDialog>
        </div>
      </div>
    </Overlay>
  );
}

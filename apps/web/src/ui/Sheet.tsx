import type { ReactNode } from 'react';
import {
  Button as AriaButton,
  Dialog as AriaDialog,
  Heading,
  Modal,
  ModalOverlay,
} from 'react-aria-components';
import { useMediaQuery } from '../shell/useMediaQuery';
import { t } from '../text/ro';
import { Icon } from './Icons';

export interface SheetProps {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  isDismissable?: boolean;
}

export function Sheet({
  isOpen,
  onOpenChange,
  title,
  children,
  footer,
  isDismissable = true,
}: SheetProps) {
  const isDesktop = useMediaQuery('(min-width: 1024px)');
  const overlayClass = isDesktop
    ? 'dc-modal-overlay'
    : 'dc-modal-overlay dc-modal-overlay-sheet';
  const modalClass = isDesktop ? 'dc-modal' : 'dc-sheet-modal';

  return (
    <ModalOverlay
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      isDismissable={isDismissable}
      isKeyboardDismissDisabled={!isDismissable}
      className={overlayClass}
    >
      <Modal className={modalClass}>
        <AriaDialog className="dc-dialog-surface">
          {({ close }) => (
            <>
              <div className="dc-dialog-header">
                <Heading slot="title" className="dc-dialog-title">
                  {title}
                </Heading>
                {isDismissable ? (
                  <AriaButton
                    type="button"
                    className="dc-btn dc-btn-ghost dc-btn-sm"
                    aria-label={t.common.close}
                    onPress={close}
                  >
                    <Icon name="x" className="dc-icon-sm" />
                  </AriaButton>
                ) : null}
              </div>
              <div className="dc-dialog-body">{children}</div>
              {footer ? <div className="dc-dialog-footer">{footer}</div> : null}
            </>
          )}
        </AriaDialog>
      </Modal>
    </ModalOverlay>
  );
}

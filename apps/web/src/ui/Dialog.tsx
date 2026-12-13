import type { ReactNode } from 'react';
import {
  Button as AriaButton,
  Dialog as AriaDialog,
  Heading,
  Modal,
  ModalOverlay,
} from 'react-aria-components';
import { t } from '../text/ro';
import { Icon } from './Icons';

export interface DialogProps {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  isDismissable?: boolean;
  size?: 'sm' | 'md' | 'lg';
}

export function Dialog({
  isOpen,
  onOpenChange,
  title,
  children,
  footer,
  isDismissable = true,
  size = 'md',
}: DialogProps) {
  const modalClass = size === 'md' ? 'dc-modal' : `dc-modal dc-modal-${size}`;

  return (
    <ModalOverlay
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      isDismissable={isDismissable}
      isKeyboardDismissDisabled={!isDismissable}
      className="dc-modal-overlay"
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

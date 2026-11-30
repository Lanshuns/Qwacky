import { MdWarning, MdInfo } from 'react-icons/md';
import { ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { useDialog } from '../hooks/useDialog';
import {
  DialogOverlay,
  Dialog,
  DialogHeader,
  DialogTitle,
  DialogMessage,
  DialogButtonContainer,
  DialogButton
} from '../styles/ui.styles';

interface ConfirmDialogProps {
  title: string;
  message: string | ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  onConfirm: () => void | Promise<void>;
  onCancel?: () => void;
  isOpen: boolean;
  singleButton?: boolean;
  variant?: 'warning' | 'info';
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  onConfirm,
  onCancel,
  isOpen,
  singleButton = false,
  variant = 'warning'
}) => {
  const [busy, setBusy] = useState(false);
  const mountedRef = useRef(true);
  const { containerRef, titleId } = useDialog({ isOpen, onClose: busy ? undefined : onCancel });

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  useEffect(() => {
    if (!isOpen) setBusy(false);
  }, [isOpen]);

  const handleConfirm = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    try {
      await onConfirm();
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  }, [busy, onConfirm]);

  if (!isOpen) return null;

  const Icon = variant === 'info' ? MdInfo : MdWarning;

  return (
    <DialogOverlay onClick={(e) => {
      if (e.target === e.currentTarget && onCancel && !busy) {
        onCancel();
      }
    }}>
      <Dialog ref={containerRef} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1}>
        <DialogHeader>
          <Icon size={24} aria-hidden="true" />
          <DialogTitle id={titleId}>{title}</DialogTitle>
        </DialogHeader>
        <DialogMessage>{message}</DialogMessage>
        <DialogButtonContainer singleButton={singleButton}>
          {!singleButton && onCancel && (
            <DialogButton
              onClick={onCancel}
              variant="primary"
              disabled={busy}
            >
              {cancelLabel}
            </DialogButton>
          )}
          <DialogButton
            onClick={handleConfirm}
            singleButton={singleButton}
            disabled={busy}
            aria-busy={busy}
          >
            {confirmLabel}
          </DialogButton>
        </DialogButtonContainer>
      </Dialog>
    </DialogOverlay>
  );
};

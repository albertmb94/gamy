import { useEffect } from 'react';
import { Button } from './button';
import { ModalOverlay } from './ModalOverlay';
import { useModalLock } from '../../utils/useModalLock';

export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description?: string;
  confirmText?: string;
  cancelText?: string;
  destructive?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmText = 'Confirmar',
  cancelText = 'Cancelar',
  destructive = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  useModalLock(open);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onCancel]);

  if (!open) return null;

  return (
    <ModalOverlay onClick={onCancel} top>
      <div role="alertdialog" aria-modal="true" aria-label={title} className="modal-panel p-6" onClick={(e) => e.stopPropagation()}>
        <h2 className="heading mb-2">{title}</h2>
        {description && (
          <p className="text-base text-muted-foreground mb-5">{description}</p>
        )}
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="outline" onClick={onCancel}>
            {cancelText}
          </Button>
          <Button
            variant={destructive ? 'destructive' : 'default'}
            onClick={onConfirm}
          >
            {confirmText}
          </Button>
        </div>
      </div>
    </ModalOverlay>
  );
}
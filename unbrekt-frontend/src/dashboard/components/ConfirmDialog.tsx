import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle } from 'lucide-react';
import { Button } from '../../shared/ui/Button';

interface ConfirmDialogProps {
  isOpen: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  confirmVariant?: 'danger' | 'primary' | 'secondary';
  icon?: React.ReactNode;
  iconBg?: string;
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/** Accessible confirmation modal for destructive or critical operations. */
export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  isOpen,
  title,
  message,
  confirmLabel = 'Delete',
  cancelLabel = 'Cancel',
  confirmVariant = 'danger',
  icon,
  iconBg = 'bg-[#FDE7E2]',
  loading = false,
  onConfirm,
  onCancel
}) => {
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !loading) {
        onCancel();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, loading, onCancel]);

  if (!isOpen) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-[#0D0D0C]/50 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget && !loading) onCancel();
      }}
    >
      <div className="bg-white border border-[#DCD8CB] rounded-2xl max-w-md w-full max-h-[90vh] overflow-y-auto p-6 shadow-2xl space-y-4 animate-in fade-in zoom-in-95 duration-150 my-auto">
        <div className="flex items-center gap-3 min-w-0">
          <div className={`p-2 rounded-xl ${iconBg} shrink-0`}>
            {icon || <AlertTriangle className="w-5 h-5 text-[#D8341B]" />}
          </div>
          <h2 className="text-base font-bold font-sans uppercase tracking-tight text-[#0D0D0C] min-w-0">
            {title}
          </h2>
        </div>

        <p className="text-xs sm:text-sm text-[#6B675C] leading-relaxed">
          {message}
        </p>

        <div className="pt-2 flex items-center justify-end gap-3">
          <Button
            variant="outline"
            disabled={loading}
            onClick={onCancel}
            className="text-xs py-2 px-4 whitespace-nowrap"
          >
            {cancelLabel}
          </Button>
          <Button
            variant={confirmVariant}
            loading={loading}
            onClick={onConfirm}
            className="text-xs py-2 px-4 whitespace-nowrap"
          >
            {confirmLabel}
          </Button>
        </div>
      </div>
    </div>,
    document.body
  );
};

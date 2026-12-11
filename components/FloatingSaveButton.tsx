'use client';

import React, { useState } from 'react';
import { Loader2, Save } from 'lucide-react';

interface FloatingSaveButtonProps {
  visible: boolean;
  isSaving: boolean;
  hasUnsavedChanges: boolean;
  onSave: () => void;
}

type JellyPhase = 'a' | 'b';

export default function FloatingSaveButton({
  visible,
  isSaving,
  hasUnsavedChanges,
  onSave,
}: FloatingSaveButtonProps) {
  const [jellyPhase, setJellyPhase] = useState<JellyPhase | undefined>(undefined);

  if (!visible) return null;

  const triggerJelly = () => {
    setJellyPhase((prev) => (prev === 'a' ? 'b' : 'a'));
  };

  return (
    <div className="no-print fixed bottom-24 right-4 lg:bottom-6 lg:right-6 z-40">
      <button
        type="button"
        data-floating-save="true"
        data-jelly-phase={jellyPhase}
        disabled={isSaving}
        onPointerEnter={(event) => {
          if (event.pointerType !== 'touch') {
            triggerJelly();
          }
        }}
        onPointerDown={triggerJelly}
        onClick={onSave}
        title="Simpan data permanen ke folder aplikasi dan sinkronkan dengan SIMRS Khanza"
        aria-label="Simpan data permanen dan sinkronkan ke SIMRS Khanza"
        className="btn-blue-3d btn-jelly inline-flex items-center gap-2.5 rounded-full px-5 py-3 text-xs sm:text-sm font-bold tracking-wide text-white cursor-pointer select-none disabled:opacity-75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#02499C] focus-visible:ring-offset-2"
      >
        {isSaving ? (
          <Loader2 className="h-4 w-4 animate-spin text-white shrink-0" aria-hidden="true" />
        ) : (
          <Save className="h-4 w-4 text-[#FDB0DC] shrink-0" aria-hidden="true" />
        )}
        <span>{isSaving ? 'MENYIMPAN...' : 'SIMPAN DATA'}</span>
        {hasUnsavedChanges && !isSaving && (
          <span
            title="Ada perubahan terbaru yang siap disinkronkan"
            className="h-2 w-2 rounded-full bg-[#FDB0DC] shrink-0"
            aria-hidden="true"
          />
        )}
      </button>
    </div>
  );
}

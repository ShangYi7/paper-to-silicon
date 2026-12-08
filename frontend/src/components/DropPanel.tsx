import { t, message } from '../i18n';
// 上傳 sketch：拖放、點選、貼上，手機上可以直接拍照
import { useCallback, useEffect, useRef, useState } from 'react';
import { IconUpload } from './Icons';

interface Props {
  onFile: (file: File) => void;
  disabled?: boolean;
}

const MAX_BYTES = 15 * 1024 * 1024;

export function DropPanel({ onFile, disabled }: Props) {
  const [over, setOver] = useState(false);
  const [err, setErr] = useState<string>();
  const input = useRef<HTMLInputElement>(null);

  const accept = useCallback(
    (f: File | undefined | null) => {
      if (!f) return;
      if (!f.type.startsWith('image/')) {
        setErr(`${f.name} isn't an image. Use a JPG, PNG or HEIC photo of the sketch.`);
        return;
      }
      if (f.size > MAX_BYTES) {
        setErr(`${f.name} is ${(f.size / 1024 / 1024).toFixed(0)} MB. Use a photo under 15 MB.`);
        return;
      }
      setErr(undefined);
      onFile(f);
    },
    [onFile],
  );

  // 支援 Ctrl+V 貼上截圖
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const item = [...(e.clipboardData?.items ?? [])].find((i) => i.type.startsWith('image/'));
      if (item) accept(item.getAsFile());
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [accept]);

  return (
    <div className="drop-panel">
      <div
        className={`drop-slot${over ? ' over' : ''}`}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          accept(e.dataTransfer.files[0]);
        }}
      >
        <span className="drop-icon" aria-hidden="true">
          <IconUpload size={20} />
        </span>
        <p className="drop-title">{t('Drop a photo of a state machine')}</p>
        <p className="drop-sub">
          {t('Circles for states, arrows labelled with conditions, outputs written inside each state. Paste from the clipboard works too.')}
        </p>
        <button className="btn primary" onClick={() => input.current?.click()} disabled={disabled}>
          {t('Choose photo')}{' '}
        </button>
        <input
          ref={input}
          type="file"
          accept="image/*"
          capture="environment"
          disabled={disabled}
          onChange={(e) => accept(e.target.files?.[0])}
          className="visually-hidden"
          tabIndex={-1}
        />
      </div>
      {err && (
        <p className="field-error" role="alert">
          {message(err)}
        </p>
      )}
    </div>
  );
}

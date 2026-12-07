// 上傳 sketch：拖放 / 點選 / 貼上，或直接用內建範例
import { useCallback, useEffect, useRef, useState } from 'react';
import { EXAMPLES, type ExampleId } from '../examples';

interface Props {
  onFile: (file: File) => void;
  onExample: (id: ExampleId) => void;
  disabled?: boolean;
}

export function Uploader({ onFile, onExample, disabled }: Props) {
  const [over, setOver] = useState(false);
  const [err, setErr] = useState<string>();
  const input = useRef<HTMLInputElement>(null);

  const accept = useCallback(
    (f: File | undefined | null) => {
      if (!f) return;
      if (!f.type.startsWith('image/')) {
        setErr(`“${f.name}” isn't an image. Use a JPG, PNG or HEIC photo of your sketch.`);
        return;
      }
      setErr(undefined);
      onFile(f);
    },
    [onFile],
  );

  // 支援直接 Ctrl+V 貼上截圖
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const item = [...(e.clipboardData?.items ?? [])].find((i) => i.type.startsWith('image/'));
      if (item) accept(item.getAsFile());
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [accept]);

  return (
    <div className="uploader">
      <label
        className={`dropzone${over ? ' over' : ''}`}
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
        <input
          ref={input}
          type="file"
          accept="image/*"
          capture="environment"
          disabled={disabled}
          onChange={(e) => accept(e.target.files?.[0])}
          className="visually-hidden"
        />
        <span className="tape tape-l" aria-hidden />
        <span className="tape tape-r" aria-hidden />
        <svg className="drop-sketch" viewBox="0 0 220 120" aria-hidden>
          <circle cx="50" cy="60" r="26" />
          <circle cx="170" cy="60" r="26" />
          <path d="M78 50 Q110 30 142 50" />
          <path d="M136 44 l7 6 l-9 3" />
          <path d="M142 72 Q110 92 78 72" />
          <path d="M84 78 l-7 -6 l9 -3" />
        </svg>
        <span className="drop-title">Drop a photo of your state machine</span>
        <span className="drop-sub">Or click to choose one. Pasting an image works too, and on a phone you can take the photo right here.</span>
      </label>
      {err && <p className="error-line">{err}</p>}

      <div className="examples">
        <p className="hand examples-note">no sketch handy? try one of mine</p>
        <div className="example-list">
          {(Object.keys(EXAMPLES) as ExampleId[]).map((id) => {
            const ex = EXAMPLES[id];
            return (
              <button key={id} className="example" onClick={() => onExample(id)} disabled={disabled}>
                <img src={ex.image} alt="" loading="lazy" />
                <span className="example-title">{ex.title}</span>
                <span className="example-blurb">{ex.blurb}</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

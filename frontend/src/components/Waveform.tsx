import { t, message, useLocale } from '../i18n';
// WaveDrom 波形：GET /api/runs/{id}/vcd 回傳的 WaveJSON
// WaveDrom 產生的是 onml 樹（JSON 陣列），這裡直接轉成 React 元素，不用 innerHTML。
// 它內建的 <style> 換成下面的 WAVE_CSS：顏色改用主題變數（不用 invert filter）。
// 注意：<use> 複製出來的圖形吃不到 ".wave .s1" 這種帶祖先的選擇器，所以 class 規則必須不帶祖先。
import { createElement, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
// wavedrom 是 CommonJS，沒有型別
// @ts-expect-error no types shipped
import wavedrom from 'wavedrom';
import type { WaveJson } from '../types';
import { IconFit } from './Icons';

type Onml = [string, Record<string, unknown>?, ...unknown[]] | string;

const WAVE_CSS = [
  // taste-skill-ignore: 波形上是訊號名稱與值（程式碼）
  '.WaveDrom text{fill:var(--text);font-family:var(--mono);font-size:11px}', // taste-skill-ignore
  '.s1,.s3,.s4{fill:none;stroke:var(--text);stroke-width:1;stroke-linecap:round}',
  '.s3{stroke-dasharray:1 3}',
  '.s2{fill:none;stroke:var(--faint);stroke-width:.5}',
  '.s5,.s7{fill:var(--sheet);stroke:none}',
  '.s6{fill:var(--text);stroke:none}',
  '.s8,.s9,.s10,.s11,.s12,.s13,.s14{fill:var(--data-soft);stroke:none}',
  '.s15{fill:var(--data);stroke:none}',
  '.s16{fill:none;stroke:var(--data);stroke-width:1}',
  '.WaveDrom .muted{fill:var(--faint)}',
  '.WaveDrom .info{fill:var(--data)}',
].join('');

const RENAME: Record<string, string> = {
  class: 'className',
  'xlink:href': 'xlinkHref',
  'xml:space': 'xmlSpace',
  'xmlns:xlink': 'xmlnsXlink',
};

/** "a:b;c-d:e" → { a: 'b', cD: 'e' } */
function styleObject(s: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of s.split(';')) {
    const i = part.indexOf(':');
    if (i < 0) continue;
    const k = part
      .slice(0, i)
      .trim()
      .replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
    let v = part.slice(i + 1).trim();
    // WaveDrom 的白色底板改成跟著主題的 sheet 色
    if (k === 'fill' && /^(white|#fff|#ffffff)$/i.test(v)) v = 'var(--sheet)';
    if (k) out[k] = v;
  }
  return out;
}

function toReact(node: unknown, key: number): ReactNode {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (!Array.isArray(node) || typeof node[0] !== 'string') return null;
  const [tag, maybeAttrs, ...rest] = node as [string, unknown, ...unknown[]];
  if (tag === 'style') return createElement('style', { key }, WAVE_CSS);
  const hasAttrs = maybeAttrs !== null && typeof maybeAttrs === 'object' && !Array.isArray(maybeAttrs);
  const children = hasAttrs ? rest : [maybeAttrs, ...rest];
  const props: Record<string, unknown> = { key };
  if (hasAttrs) {
    for (const [k, v] of Object.entries(maybeAttrs as Record<string, unknown>)) {
      if (k === 'id' && tag === 'svg') continue;
      if (k === 'style' && typeof v === 'string') props.style = styleObject(v);
      else props[RENAME[k] ?? k.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase())] = v;
    }
  }
  return createElement(tag, props, ...children.filter((c) => c !== undefined).map((c, i) => toReact(c, i)));
}

function cycleCount(wave: WaveJson): number {
  let n = 0;
  for (const s of wave.signal) {
    if (s && typeof s === 'object' && 'wave' in s && typeof (s as { wave: unknown }).wave === 'string')
      n = Math.max(n, (s as { wave: string }).wave.length);
  }
  return n;
}

interface Props {
  wave?: WaveJson;
  error?: string;
  onRetry?: () => void;
}

export function Waveform({ wave, error, onRetry }: Props) {
  const locale = useLocale();
  const [fit, setFit] = useState(false);
  const [overflow, setOverflow] = useState(false);
  const frame = useRef<HTMLDivElement>(null);

  const drawn = useMemo(() => {
    if (!wave) return undefined;
    try {
      const cfg = { hscale: 2, ...((wave.config as object) ?? {}) };
      // NOTE: 只翻譯已知的波形標題，訊號名稱、資料值與原始 WaveJSON 均保留。
      const header = wave.head;
      const localized =
        header && typeof header === 'object' && 'text' in header && typeof header.text === 'string'
          ? { ...wave, head: { ...header, text: message(header.text, locale) } }
          : wave;
      const tree = wavedrom.renderAny(0, { ...localized, config: cfg }, wavedrom.waveSkin) as Onml;
      return { svg: toReact(tree, 0), cycles: cycleCount(wave), err: undefined };
    } catch (e) {
      return { svg: null, cycles: 0, err: `Could not draw the waveform: ${e instanceof Error ? e.message : String(e)}` };
    }
  }, [wave, locale]);

  // 量測是否需要橫向捲動，決定要不要顯示「滑動看全部」提示
  useEffect(() => {
    const el = frame.current;
    if (!el) return;
    const check = () => setOverflow(el.scrollWidth > el.clientWidth + 2);
    check();
    const ro = new ResizeObserver(check);
    ro.observe(el);
    return () => ro.disconnect();
  }, [drawn, fit]);

  if (error)
    return (
      <div className="block-msg" role="alert">
        <p>{t('Could not load the waveform. Please retry.')}</p>
        {onRetry && (
          <button className="btn" onClick={onRetry}>
            {t('Retry')}{' '}
          </button>
        )}
      </div>
    );
  if (!drawn) return <div className="skel skel-wave" aria-label={t('Loading waveform')} />;
  if (drawn.err) return <p className="block-msg">{t('Could not draw the waveform.')}</p>;

  return (
    <div className="wave-wrap">
      <div className="wave-tools">
        <span className="wave-hint" aria-live="polite">
          {overflow && !fit ? (
            <>
              <span className="kbd-only">{t('Scroll sideways to see all {0} cycles', [drawn.cycles])}</span>
              <span className="touch-only">{t('Swipe to see all {0} cycles', [drawn.cycles])}</span>
            </>
          ) : (
            t('{0} cycles', [drawn.cycles])
          )}
        </span>
        {/* 波形本來就放得下時，「Fit to width」按了不會有變化，不顯示 */}
        {(overflow || fit) && (
          <button className={`btn small${fit ? ' on' : ''}`} aria-pressed={fit} onClick={() => setFit((f) => !f)}>
            <IconFit size={14} />
            {t('Fit to width')}{' '}
          </button>
        )}
      </div>
      <div
        ref={frame}
        className={`wave${fit ? ' fit' : ''}${overflow && !fit ? ' scrolls' : ''}`}
        tabIndex={overflow && !fit ? 0 : -1}
        aria-label={t('Testbench waveform')}
      >
        {drawn.svg}
      </div>
    </div>
  );
}

// WaveDrom 波形：GET /api/runs/{id}/vcd 回傳的 WaveJSON
import { useEffect, useState } from 'react';
// wavedrom 是 CommonJS，沒有型別
// @ts-expect-error no types shipped
import wavedrom from 'wavedrom';
import type { WaveJson } from '../types';

let uid = 0;

export function Waveform({ wave }: { wave?: WaveJson; error?: string }) {
  const [svg, setSvg] = useState('');
  const [err, setErr] = useState<string>();

  useEffect(() => {
    if (!wave) return;
    try {
      // 預設 hscale 2，讓 state 名稱放得下
      const cfg = { hscale: 2, ...((wave.config as object) ?? {}) };
      const tree = wavedrom.renderAny(uid++, { ...wave, config: cfg }, wavedrom.waveSkin);
      setSvg(wavedrom.onml.stringify(tree));
      setErr(undefined);
    } catch (e) {
      setErr(`Could not draw the waveform: ${e instanceof Error ? e.message : String(e)}`);
    }
  }, [wave]);

  if (err) return <p className="muted pad">{err}</p>;
  if (!wave) return <p className="muted pad">Loading waveform…</p>;
  return <div className="wave" dangerouslySetInnerHTML={{ __html: svg }} />;
}

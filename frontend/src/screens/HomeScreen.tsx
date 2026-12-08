import { t, message } from '../i18n';
// 首頁（New run）：上傳照片，或從範例開跑。範例列直接顯示「照片 → 讀出來的狀態圖」，讓結果一眼可見。
import { EXAMPLES, sourceOf, type ExampleId } from '../examples';
import { DropPanel } from '../components/DropPanel';
import { StateDiagram } from '../components/StateDiagram';
import { IconPlay } from '../components/Icons';

interface Props {
  mode: 'live' | 'mock';
  onFile: (file: File) => void;
  onExample: (id: ExampleId) => void;
}

const STEPS = [
  { title: 'Read sketch', body: 'A vision model turns the photo into states, transitions and outputs.', tool: 'qwen2.5vl:7b' },
  { title: 'Write Verilog', body: 'A code model writes design.v and a self-checking testbench, tb.v.', tool: 'qwen2.5-coder:7b' },
  {
    title: 'Simulate and repair',
    body: 'If the testbench fails, the exact error goes back to the model. Up to four attempts.',
    tool: 'Icarus Verilog',
    plain: true,
  },
  {
    title: 'Play on the board',
    body: 'Press buttons and watch the LEDs and the seven-segment digits follow your design.',
    tool: 'Virtual board',
    plain: true,
  },
] as const;

export function HomeScreen({ mode, onFile, onExample }: Props) {
  return (
    <div className="screen home">
      <header className="page-head">
        <div>
          <h1>{t('New run')}</h1>
          <p className="page-sub">
            {t('Photograph a hand-drawn state machine. Local models turn it into Verilog and repair it until the testbench passes.')}
          </p>
        </div>
      </header>

      <div className="home-grid">
        <section className="panel span-6" aria-labelledby="upload-h">
          <h2 id="upload-h" className="panel-title">
            {t('Your sketch')}{' '}
          </h2>
          {mode === 'mock' ? (
            <div className="drop-panel">
              <div className="drop-slot demo">
                <p className="drop-title">{t('Uploads need the live backend')}</p>
                <p className="drop-sub">
                  {t('This demo replays recorded and sample runs. To use your own photo,')}{' '}
                  <a href="https://github.com/ShangYi7/paper-to-silicon#readme">{t('run the full version with local models')}</a>.
                </p>
              </div>
            </div>
          ) : (
            <DropPanel onFile={onFile} />
          )}
        </section>

        <section className="panel span-6" aria-labelledby="ex-h">
          <h2 id="ex-h" className="panel-title">
            {t('Example sketches')}{' '}
          </h2>
          <ul className="example-list">
            {(Object.keys(EXAMPLES) as ExampleId[]).map((id) => {
              const ex = EXAMPLES[id];
              return (
                <li key={id} className="example">
                  <img
                    src={ex.image}
                    alt={t('Hand-drawn sketch: {0}', [message(ex.title)])}
                    className="example-photo"
                    width={168}
                    height={126}
                  />
                  <div className="example-diagram" aria-hidden="true">
                    <StateDiagram spec={ex.spec} compact />
                  </div>
                  <div className="example-text">
                    <p className="example-title">
                      {message(ex.title)}{' '}
                      <span className={`pill source-pill${sourceOf(ex).scripted ? ' scripted' : ''}`}>{message(sourceOf(ex).label)}</span>
                    </p>
                    <p className="example-blurb">{message(ex.blurb)}</p>
                    <button className="btn" onClick={() => onExample(id)}>
                      <IconPlay size={12} />
                      {t('Run example')}{' '}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      </div>

      <section className="steps" aria-labelledby="steps-h">
        <h2 id="steps-h" className="panel-title">
          {t('What happens in a run')}{' '}
        </h2>
        <ol className="steps-row">
          {STEPS.map((s, i) => (
            <li key={s.title}>
              <span className="step-no num">{i + 1}</span>
              <p className="step-title">{t(s.title)}</p>
              <p className="step-body">{t(s.body)}</p>
              <p className={'plain' in s ? 'step-tool plain' : 'step-tool'}>{message(s.tool)}</p>
            </li>
          ))}
        </ol>
        <p className="fineprint">
          {t(
            'Works for synchronous Moore and Mealy machines and small counters that fit on four buttons, eight LEDs and two digits. The models run on your machine through Ollama.',
          )}
        </p>
      </section>
    </div>
  );
}

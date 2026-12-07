# Design review: frontend round 2

Sources: `design-taste-frontend` (app-screen run, `references/app-screens.md`, house rules, inspector and lint), `impeccable` (Operate mode, craft floor, operate depth) and `humanizer` for UI copy.

**Reading of the brief.** Paper → Silicon is a tool you work in, so it follows the app-screen run, not the landing-page run. The upload screen is the tool's home and the run screen is the detail page of one run. The taste skill dealt the **framed-sheet** style (seed 1452521612, kind `devtools`, screens `home,detail`). I took its direction as fixed, so impeccable's concept-seed roll did not run. Impeccable supplies the craft floor, the Operate rules and the detector pass.

**Face.** The frame is tinted from the green of engineering computation paper, and the one data hue is solder-mask green.
**Signature element.** The virtual dev board, drawn as a real interface fragment (`data-ui`) with its own materials.
**The run screen's question.** "Did the circuit pass its testbench, and what did the model have to fix?"
**The home screen's question.** "Which sketch do I turn into a circuit?"

Before: inspector 5 FAIL / 3 WARN, lint 4 FAIL / 13 WARN (`.taste-skill/before/`, `docs/screenshots/before/`).

## Gap analysis

| Rule (source) | What the UI does now | What changes |
| --- | --- | --- |
| App screens have no hero header; h1 is 18-32px, a noun (taste app §4.3, §9.1) | 62px four-line marketing headline "Draw a state machine. Get a working circuit." | h1 "New run" (home) and the design's module name (run) at 22px. The one-line explanation becomes the 14-16px subline. |
| Headlines two lines or fewer (taste house rule; inspector FAIL) | Headline wraps to 4 lines at 1440 and 390 | Fixed by the short noun titles |
| One typeface, a second with one job (taste §9.1, house rule) | Archivo + Caveat + JetBrains Mono | IBM Plex Sans for everything, IBM Plex Mono only in code blocks, logs and IDs. Caveat goes. The handwriting now lives only in the sketch photo, where it is real. |
| No monospace outside code (taste house rule; lint WARN) | Mono on the elapsed timer, spec chips, attempt headlines | Mono only in `<pre>` code, compiler logs and Verilog identifiers inside the spec table |
| Shell names the product and scope (taste §3.2) | Thin top bar with wordmark and a "Demo data" chip | Framed-sheet shell: a 228px sidebar and 48px top bar on one green-grey tint, the work on a white sheet inset 8px with a 16px radius. Sidebar: mark and name, data source switch (Demo data / Live backend), "New run", the two examples, this session's runs with pass/fail pills, backend health at the foot |
| Nav items are other screens, never anchors (taste §3.2) | No nav | Sidebar items open the home screen, start an example, or reopen a finished run of this session |
| The main job is one click away (taste §2.2) | "New sketch" only | Home: "Choose photo" is the near-black primary and each example row has "Run example". Run: "Download design.v" next to "New run". Board: buttons respond on first press |
| One finding under the title (taste §2.2) | Section summary "Fixed its own bugs in 3 attempts" sits two screens down | The run title's subline states the finding from the data, e.g. "Passed on attempt 2. The model changed one line: YELLOW now returns to RED." It is built from the diff, not typed in |
| Colour on data, not chrome; one data hue (taste §1, §9.2; inspector `no-data-hue`) | Copper accent on chrome (rail, traces, tape, links); no hue on the waveform | Chrome is neutral. Solder-mask green goes on the main data element: the passing attempt, the active state in the diagram, the active pipeline stage. Red only on a failing attempt |
| Banned palette: terracotta / rust accent (inspector FAIL) | Copper #a95c22 / #e3a15f as the UI accent | Copper survives only inside the board (`data-ui`), where it is the copper of a PCB |
| No gradients, glows, glass (taste §13; lint FAIL ×3; impeccable refuse list) | Graph-paper gradient background, scanline gradient, sticky bar with backdrop blur, LED glow outside a fragment | Flat green-grey frame, opaque sticky surfaces. LED glow and the board's materials stay inside the `data-ui` board fragment, where they show physical light |
| No shadows at rest (taste §9.4; inspector FAIL heavy-shadow) | Soft shadows on every sheet, photo, dropzone and the run bar | Borders at about 1.2:1 or a tone step. Shadows only on the phone menu sheet |
| Border whisper, 1.1-1.3:1 (inspector WARN heavy-borders) | 1.5px ink rules under every section head; 2px dashed dropzone | 1px #e3e8e3 card edges, row rules one step lighter, a 1px dashed box only for the empty drop slot |
| No coloured border-left over 1px (impeccable refuse list) | 3px red/green left edge on attempt cards | Removed. A pass/fail pill and a small status icon carry the state |
| No emoji or Unicode glyphs as icons (taste lint FAIL; impeccable refuse) | "✓" and "✗" characters in timeline nodes | Drawn SVG icons, one 1.5px stroke set |
| No decorative tilt, tape, or scenes (impeccable "real illustration or none") | Rotated dropzone and photo, tape strips, hand-drawn SVG doodle in the dropzone | Removed. The sketch photo is shown square and large; the empty slot is plain |
| Two sizes do the work; a fixed rem scale, no clamp (taste §9.1, impeccable operate) | Nine sizes, clamp() headline | 12 / 14 / 16 / 22 / 28, fixed |
| Tabular figures on everything that updates (taste §9.1, §7.4) | Proportional digits in the elapsed timer and cycle counter | `tabular-nums` on timers, cycles, durations, check counts |
| KPIs are type, not tiles (taste §5) | No KPIs | One divided strip on the run screen: result, attempts used of 4, testbench checks, model time. Each value comes from the events |
| Charts: one hue, no chrome, honest scale (taste §6) | WaveDrom default skin, inverted with a CSS filter in dark mode | WaveDrom kept; its skin recoloured by CSS to ink and the data hue, no invert filter |
| Phone: no sideways page scroll; a wide table scrolls inside its own frame (taste §12, task item 3) | Waveform pushes the panel wider than the screen | The waveform scrolls inside its own panel with a visible scrollbar, a "Swipe for all N cycles" hint on narrow widths, and a "Fit to width" toggle |
| Phone: navigation folds to a 48px bar (taste §12) | No navigation | The frame disappears below 900px: a 48px top bar with the menu button, the title and one action, and the sidebar opens as a full-screen sheet |
| Every block has loading, empty, error states (taste §11, impeccable states) | Spinning "Reading the sketch…" text and a scanline animation | Loading: the final layout with flat grey bars at real sizes. Error: inside the failing block with Retry. Empty session list: one sentence |
| States on every control (impeccable operate) | Hover on some buttons, no disabled or loading styles | Hover, focus-visible, active, disabled and busy on every button, tab and board control |
| Browser surfaces themed (impeccable craft floor) | Default selection, scrollbars and caret | Selection, scrollbars, focus ring and caret take the palette |
| Motion conveys state, 150-250ms, no page-load choreography (impeccable operate; taste §2.8) | Pad pulse, a spinning dashed node, a 1.8s scanline | Motion only where state changes: the active pipeline stage carries a moving 2px line; a new attempt card slides 12px up as it arrives; in its diff the removed line is struck through and the added line lands. Board buttons depress. Everything drops travel under reduced motion |
| Diagrams: no crossing edges (task item 3) | Fixed circular order; the 4-state detector draws two crossing diagonals | Circular layout whose state order is chosen to minimise chord crossings (exhaustive up to 8 states, reset state fixed first), curved arcs, opposite pairs bowed apart, self-loops pointing out from the centre, labels placed away from other labels |
| Board feels instant (task item 3) | Each press waits ~1 s for an iverilog run | Every press is shown at once from an in-browser model of the spec, presses within 200 ms go out as one request, responses are cached by stimulus, and the request horizon runs 256 cycles ahead. When the backend answers, the cycles it confirms are marked; a disagreement is shown, not hidden. The backend proposal is in docs/SPEC.md |
| Detailed board (task item 2) | Flat green rectangle, simple LEDs and buttons | A drawn PCB: solder mask over copper pours, silkscreen, mounting holes, a QFP chip with leads, a crystal, header pins, a power LED. Seven-segment digits with real bevelled segments and DP. 5 mm LEDs with a lens and a glow that follows the value. Tactile switches with a cap that travels |
| Copy in the product's language, no AI tells (humanizer; impeccable copy) | "sent this error back to the model…", "no sketch handy? try one of mine", slogans, middle-dot strings | Plain labels: "Error sent to the model for attempt 3", "Example sketches", "Passed on attempt 2". No dashes, no triads, no staging |
| Words of the trade (taste §14) | "Pipeline progress", "Board hint" | "Read sketch", "Write Verilog", "Simulate", "Repair", "Ready"; "Testbench checks"; "Stimulus sent" |
| Credits and honest sample data (taste §2.5, §2.8) | The 101 example is hand-written without saying so | Example rows say "Recorded run" (traffic light) or "Sample run" (101 detector) |

## Result

Measured on 2026-12-08 against the dev server, demo data.

| Check | Before | After |
| --- | --- | --- |
| `inspect.mjs --app`, home | 5 FAIL / 3 WARN | 0 FAIL / 0 WARN |
| `inspect.mjs --app`, run screen (traffic light, finished) | not measured | 0 FAIL / 1 WARN |
| `lint.mjs --app frontend/src` | 4 FAIL / 13 WARN | 0 FAIL / 0 WARN |
| `impeccable detect --json` (styles, App, screens, components) | not run | no findings |
| Unit tests (`npm test`) | none | 14 pass |
| Page-level sideways scroll at 390px | yes (waveform) | none (scrollWidth 390) |

Reports and renders: `.taste-skill/after/` and `.taste-skill/after-run/` (git-ignored). Screenshots:
`docs/screenshots/`, with `00-before-after-home.png` and `00-before-after-run.png` side by side.

**What I changed after looking at the renders.** Three rounds of screenshots. Round 1: the WaveDrom
skin lost its colours because `<use>` copies don't match ancestor-scoped selectors, so the waveform
drew black blocks; its own `<style>` now carries theme variables. The menu button showed on desktop.
The state diagram sat in a viewBox with a lot of empty space; it is now cropped to its content. The
finding line printed Verilog in body type; the old and new line are now set as code, struck through and
highlighted. Round 2: dark mode kept WaveDrom's white backing rect; on a phone the board's buttons were
about 26px wide, so a row of 56px touch buttons now sits under the board. Round 3: SVG labels under
11px and code lines touching the phone edge (both inspector FAILs); labels went to 11px and code wraps on
phones. A live run also showed the sidebar reporting "Backend not reachable" while the backend was busy
loading a model; health is now re-checked every 20 s.

**What still falls short, and why I left it.**
- `rainbow-chart` WARN on the run screen: the inspector counts hues in every SVG, and the board is a
  `data-ui` fragment whose red LEDs, gold pads and green solder mask are its physical materials. The
  diagram and the waveform use the one data green.
- The home screen is calm on purpose (app-screen rules: no hero header). The striking frames for the
  video are on the run screen: the attempt sliding in, the struck-through line and the new one landing,
  the pipeline line moving, and the board lighting up.
- No live-backend board screenshot this round. Both models were pulled, but a live traffic-light run
  stopped after 219 s when the backend rejected the vision spec (`14-live-backend-vision-rejected.png`),
  and a live 101-detector run was still reading the sketch after 10 minutes (`15-live-backend-reading.png`).
  The round-1 live board shot is in `before/11-live-backend-board.png`.
- The board's copper traces are decorative and do not follow a real netlist.
- Concept-seed (impeccable) did not run, because the taste skill's dealt framed-sheet style already fixed
  the direction. PRODUCT.md was inferred from SPEC and the brief, since a worker can't run the interview.
  The finish review was done in this thread, not by a separate reviewer agent, because this task forbids
  subagents. That makes it a self-review, not an independent one.

# Devpost submission text

Copy each block into the matching Devpost field. The order follows `docs/SUBMISSION.md`. Lines starting with `TODO` are for the owner to fill in before submitting.

## Project name

Paper → Silicon

## Tagline

Photograph a hand-drawn state machine, check what the AI read, and get Verilog you can try on a virtual board. Runs on local models.

## Links

- Live demo (replays recorded runs, no GPU needed): https://shangyi7.github.io/paper-to-silicon/
- Code: https://github.com/ShangYi7/paper-to-silicon
- Video: https://youtu.be/uy0nHVM-JHM

## Inspiration (who it's for and the problem)

Digital-logic students draw state machines on paper all the time. To turn one into hardware, you write the Verilog and a testbench by hand, fight the compiler, and need an FPGA board on the desk to try it. I wanted to go from a notebook page to something you can press buttons on, without a board and without paying for an API.

## What it does

You upload a photo of a hand-drawn synchronous state machine. A local vision model reads it into a structured spec. Before any code is written, the run pauses and shows the spec as an editable diagram next to your photo: click an arrow to flip it, click a label to change its condition, add or remove arrows. When it looks right, a local code model writes the Verilog, Icarus Verilog simulates it against a testbench built from the spec, and failures go back to the model to fix, up to 4 attempts. The result runs on a virtual dev board in the browser (8 LEDs, two seven-segment digits, 4 buttons, reset) with a waveform view.

Every attempt stays on screen with its code, its diff from the previous attempt, and the real compiler and simulator output.

## How we built it (AI integration)

Two open-weight models run locally through Ollama on an RTX 3060 Ti with 8 GB of VRAM:

- Qwen3-VL 8B Instruct reads the photo. It first transcribes the drawing in plain text, then writes the spec as JSON. Rule-based fixes clean up common slips, and an invalid spec gets one retry with the exact validation error.
- Qwen2.5-Coder 7B writes `design.v` and does every repair. Each repair prompt gets the failing lines, a rule-based hint and the previous code. If the model returns identical code, it is asked again at a higher temperature.

Everything else is deterministic on purpose. The testbench is generated from the spec by a golden model that walks every transition, every hold case and 24 random steps. If the model wrote its own test, a failure could mean either the design or the test was wrong. The board wrapper is a template. Only one model sits in VRAM at a time, and a full run takes about 45 to 70 seconds.

Representative input and output, from a real recording (`shared/fixtures/real_repair/`). The input is the combo-lock spec: 5 states (LOCKED, K1, K2, OPEN, ALARM), a 2-bit `key` input, outputs `unlock` and `err`. On attempt 1 the code model put 5 states in a 2-bit register, so OPEN and ALARM shared a code and the lock opened instead of raising the alarm. The simulator reported:

```
FAIL step 3: in state K2 with inputs key=2'b10 expected next state ALARM (unlock=1'b0, err=1'b1), got unlock=1, err=0
FAIL 13 of 58 checks mismatched
```

On attempt 2 the model changed two lines, widening the state register to 3 bits, and passed all 58 checks. This recording starts from the correct spec, so it shows the code and repair steps, not sketch reading.

A vision example: on the traffic-light sketch, the model read the states, outputs and labels correctly but followed all three arrows backwards. Three arrow flips on the confirm screen fix it.

Stack: Python, FastAPI, Pydantic and sse-starlette on the backend; React 18, Vite, TypeScript and WaveDrom on the frontend; Icarus Verilog for simulation; GitHub Pages for the demo build.

## Challenges we ran into

Reading arrows. A 7 to 8B vision model reads states and output values well (12 of 12 sketches) but often gets arrow direction wrong or puts a label on the wrong arrow. Four prompt versions got Qwen2.5-VL 7B to 2 of 12 fully correct reads, and switching to Qwen3-VL 8B raised that to 5 of 12. That was still not enough, so I added the confirm step and let a person fix what the model misread.

An 8 GB GPU. Two processes using the GPU at once made Ollama swap models on almost every request, and one run took 219 seconds. A cross-process GPU lock fixed it. A run waiting for confirmation releases the GPU.

Running AI-written code. The backend compiles and simulates Verilog the model wrote, so it rejects includes, defines and system tasks that touch host files or run commands before anything is written to disk. It is a deny list, not a sandbox, so the backend is for localhost only.

## Accomplishments that we're proud of

On 12 test sketches:

- Self-repair lifts the simulation pass rate from 11/12 (92%) to 12/12 (100%).
- Without the confirm step, 5/12 designs are correct end to end (easy 3/4, medium 2/5, hard 0/3). The same pipeline with Qwen2.5-VL 7B gets 2/12.
- After correcting the spec on the confirm screen, 12/12 are correct end to end. It takes 32 edits in total, 2.7 per sketch on average, and 5 sketches need none. These edit counts are computed as the minimum needed, not measured with people.
- With the correct spec given directly, the code model passes 33/36 runs on its own and 36/36 with repair.

## How we tested it (testing and limitations)

- A self-test checks that, for all 12 ground-truth specs, reference RTL passes the generated testbench and broken RTL is caught. It found a real off-by-one-clock bug in the testbench.
- The eval runs every sketch in four modes (with or without repair, from the vision spec or the ground-truth spec) so reading errors and coding errors are counted separately. A second script computes the confirm-step numbers.
- 34 backend unit tests cover the confirm flow (pause, resume, timeout, cancel, restart recovery) and the security rules. Frontend unit tests cover the diagram layout, board model, spec editing and URL flags. The demo and the live confirm flow, including a backend restart in the middle of confirming, were driven in Chrome with Playwright.
- A separate stress test used 6 AI-generated hand-drawn-style photos made with Gemini Nano Banana 3, with pen strokes, shadows and tilted framing. They are not phone photos of real paper. One local run with `qwen3-vl:8b-instruct`, `qwen2.5-coder:7b` and Icarus Verilog: 4/6 specs matched the ground truth, and 6/6 designs passed simulation against the spec the model read, all on the first attempt with no self-repair. The auto-generated ground-truth testbench passed 5/6. A directed test on the combo lock (inputs `a,a,b,a` gave `unlock=1`, expected 0) showed one of those passes was wrong, so 4/6 are correct end to end. Average time was 39.59 s per image (reading 31.19 s, build 8.40 s). The messiest image, a tilted notebook page with shadows and doodles, was read correctly and passed all 31 ground-truth checks. Report: [`eval/results/handdrawn_style_eval.md`](../eval/results/handdrawn_style_eval.md).

Limitations:

- A pass means the code matches the spec, not the drawing. If a misread arrow is not fixed on the confirm screen, the code and the test agree and are both wrong.
- Every remaining failure without the confirm step was a reading error. Example: on the 101 sequence detector, the model put a label on the wrong arrow and invented an arrow, so the design passed its own test but lit its output after "0,1" instead of "1,0,1".
- All eval images are synthetic: 12 matplotlib sketches and 6 AI-generated hand-drawn-style photos. Real phone photos of paper sketches have not been evaluated end to end.
- The auto-generated ground-truth testbench only compares outputs. On the combo lock the model misread one label, `a` as `b`, and the testbench missed it because the wrong state and the right state both output 0 on that cycle. A directed test caught it.
- Only synchronous Moore machines and small counters, at most 10 input bits.
- In the live demo, the combo lock is a real recording. The traffic light and 101 detector are hand-written samples, and each screen says which kind it is. Live mode needs a local GPU.

## What we learned

The model that writes code was not the bottleneck. With the correct spec it passes every run once repair is on. The vision model reading arrows was the bottleneck, and showing its reading to the user before building did more for correctness than any prompt change I tried.

## What's next for Paper → Silicon

- Evaluate real phone photos, not only synthetic sketches.
- Measure how many edits real users make on the confirm screen, against the computed minimum.
- Mealy machines.

## Built with

ollama, qwen3-vl, qwen2.5-coder, icarus-verilog, verilog, python, fastapi, pydantic, react, vite, typescript, wavedrom, github-pages

## Pre-existing work vs. work done during the event

AI OpenBuild ran from 2026-11-05 to 2026-12-10. The repo's first commit is from 2026-12-07, and all code and docs in it were written during the event: the pipeline and repair loop, prompts, spec schema and auto-fix rules, the confirm step, the testbench and board wrapper generators, the security rules, the eval harness and its 12 sketches, the web UI with the virtual board, and the demo deployment.

Pre-existing and used as-is: Ollama, the Qwen model weights, Icarus Verilog, React, Vite, WaveDrom, FastAPI and other open-source libraries, and the IBM Plex fonts. The 6 hand-drawn-style stress-test photos were generated with Gemini Nano Banana 3. No external datasets.

AI assistance: built with Claude Code and Codex agents orchestrated in Orca, for planning, backend, frontend, design review, testing, deployment and video.

## Team

Shang Yi Hsieh, solo. Every role, working with the AI agents above.

## Submission checks before pressing Submit

- [x] Repo is public: https://github.com/ShangYi7/paper-to-silicon (opened without signing in on 2026-12-08)
- [x] Demo opens without signing in: https://shangyi7.github.io/paper-to-silicon/ and `?example=combo_lock`
- [x] License: MIT
- [x] No API keys in the repo. The project uses no paid API; `backend/.env` is git-ignored and `.env.example` only has localhost settings.
- [x] Screenshots are from the real prototype (`docs/screenshots/`)
- [x] Video URL: https://youtu.be/uy0nHVM-JHM (YouTube oEmbed returned it without signing in on 2026-12-10)
- [ ] TODO: upload 3 to 5 screenshots to the Devpost gallery. Suggested: `16-confirm-misread.png`, `17-confirm-flipped.png`, `03-repairing.png`, `05-done-full.png`, `06-board.png`
- [x] The video (https://youtu.be/uy0nHVM-JHM) doubles as the backup for the live demo, since live mode needs local models

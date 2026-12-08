# Copilot Task 2: Production-Grade Long-Form Dictation & Voice-to-Structured-Data Engine

**Target Repos:** `Legal-Leaf-Market/ship-it-with-ai` (Guided Project Brief / Voice Intake, building on PR #10, PR #12, PR #16) and reusable module for `CrossroadsWeddingCo`  
**Primary Runtime Constraint:** Must run rock-solid on **ChromeOS / Chromebook**, desktop Chrome, and mobile Safari/Chrome without losing audio on 5–15 minute continuous dictation sessions.

---

## 1. Why Naive Browser Dictation Fails (And What We Are Fixing)
Standard `webkitSpeechRecognition` implementations break in three predictable ways during real founder/CPA discovery:
1. **The 60-Second Silent Cutoff:** Chrome/ChromeOS drops `SpeechRecognition` on brief pauses or network blips, losing mid-sentence thoughts.
2. **Overwrite & Cursor Clobbering:** Interim transcripts overwrite manual edits if the user types while speaking.
3. **Domain Homophone Corruption:** Financial, engineering, and repo terms get mangled (e.g., `#321` becomes `"3/21"`, `ChaosGrid` becomes `"chaos grid"`, `IBOR` becomes `"eye bore"`, `BookWing` becomes `"book wing"`).

---

## 2. Target Architecture: Dual-Rail Hybrid Capture

### Rail A — Instant Live Captioning (Low-Latency UX)
- Use `SpeechRecognition` / `webkitSpeechRecognition` with `continuous = true`, `interimResults = true`, `maxAlternatives = 3`.
- **Auto-Restart Watchdog:** Track `isUserActive` state separately from `recognition.onend`. If `onend` fires while `isUserActive === true` (Chrome timeout or silence), automatically restart with exponential backoff (`150ms -> 300ms -> 600ms`) and emit a non-blocking status pill (`Reconnecting mic...`)—never silently stop recording.
- **Non-Destructive Cursor Insertion:** Maintain `committedText` + `interimSpan`. Insert committed chunks at the user's current `selectionStart`/`selectionEnd` or append cleanly without clobbering manual keyboard edits.

### Rail B — Lossless Audio Backup & High-Accuracy Batch Transcription
- Simultaneously run `MediaRecorder` on the same `MediaStream`:
  - Codec priority: `audio/webm;codecs=opus` -> `audio/webm` -> `audio/mp4` (iOS Safari fallback).
  - Slice chunks every **10 seconds** (`mediaRecorder.start(10000)`) and persist blobs immediately to **IndexedDB** (`dictation_sessions` store) keyed by `sessionId` + `chunkIndex`.
  - Why IndexedDB: If the Chromebook sleeps, tabs crash, or Wi-Fi drops, zero audio is lost. On reload, prompt `"Recover unsaved 4m 12s voice session?"`.
- On **Finish & Polish** (or for segments where Rail A confidence < threshold), send the audio blob (or chunked segments) to the server/Netlify function for high-accuracy transcription (Whisper / Gemini Audio) with a **custom domain vocabulary prompt**:
  - Vocabulary list: `Ship It With AI, ChaosGrid, BookWing, #321, KnowLedger, Addepar, IBOR, ABOR, Sage Intacct, QuickBooks Online, QBO, Xero, Neon Postgres, RLS, MCP, BPM, Bill Rouse, Ryan Kerry, Columbus Indiana`.

---

## 3. Audio UX, VAD & Controls
1. **Live Volume / Waveform Meter:** Connect `MediaStream` to `AudioContext` -> `AnalyserNode` (`fftSize = 256`) driving a lightweight `<canvas>` or CSS bar meter so the user immediately sees if the wrong Chromebook mic is selected.
2. **Input Device Picker:** Enumerate `navigator.mediaDevices.enumerateDevices()` (`audioinput`) and persist preferred `deviceId` in `localStorage`.
3. **Explicit State Machine:** `idle` -> `requesting_permission` -> `recording` -> `paused` -> `processing` -> `ready` -> `error` (with actionable recovery for `NotAllowedError` / `NotFoundError`).
4. **Keyboard Shortcuts:** `Ctrl+Shift+M` (or `Cmd+Shift+M`) to toggle mic; `Space` hold-to-talk option in compact mode.

---

## 4. Post-Dictation Structuring Pipeline (Raw Ramble -> Actionable Output)
After capture, run a deterministic cleanup + structured extraction pass:
1. **Deterministic Regex/Dictionary Pass (Zero Latency):**
   - Normalize `"issue 3/21"` / `"hashtag 321"` / `"3/21"` (when in GitHub/Copilot context) -> `#321`
   - Normalize `"chaos grid"` -> `ChaosGrid`, `"book wing"` -> `BookWing`, `"ship it with a i"` -> `Ship It With AI`
   - Strip filler loops (`"um"`, `"uh"`, `"you know"`) only in **Clean Mode**, while keeping **Raw Verbatim** in a toggleable tab so nothing is ever lost.
2. **Structured Extraction Modes (Selectable):**
   - **Project Brief Mode** (for `ship-it-with-ai`): Outputs `{ problemStatement, currentTools, entitiesCount, painPoints[], desiredOutcome, urgency, followUpQuestions[] }`.
   - **Accounting Discovery Mode** (PR #12): Outputs `{ entities[], chartOfAccountsGaps[], bankAndBrokerageFeeds[], closeBottlenecks[], estimatedMonthlyHours }`.
   - **#321 / Copilot Task Mode**: Outputs crisp, em-dash-free action bullets ready to paste into GitHub.

---

## 5. Implementation Checklist & Tests for Copilot
- [ ] Build `src/lib/dictation/` (or `public/assets/dictation.js` if vanilla static) with clean `DictationEngine` class, IndexedDB persistence, and `AnalyserNode` meter.
- [ ] Wire into the Guided Project Brief (`/free-prototype/` or `/brief/`) and Accounting Discovery intake without breaking existing form submission.
- [ ] Add unit/integration tests mocking `SpeechRecognition` timeouts, `MediaRecorder` chunking, IndexedDB crash recovery, and domain homophone normalization.
- [ ] Verify 10-minute simulated session memory footprint (<50MB), 390px mobile layout, and `node scripts/check-site.mjs` pass.

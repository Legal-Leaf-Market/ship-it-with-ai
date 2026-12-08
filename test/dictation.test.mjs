import assert from 'node:assert/strict';
import test from 'node:test';
import {
  cleanTranscript,
  DictationEngine,
  formatDuration,
  normalizeDomainTerms,
  recoverAudio,
} from '../public/assets/dictation-engine.mjs';
import {
  isValidStructuredOutput,
  normalizeMode,
  structurePrompt,
} from '../netlify/functions/dictation.mjs';
import { buildDictationPayload } from '../public/assets/dictation-ui.mjs';

test('AI payloads encode withdrawn consent as false', () => {
  assert.deepEqual(buildDictationPayload({ action: 'transcribe' }, false, 'token'), {
    action: 'transcribe',
    consent: false,
    turnstileToken: 'token',
  });
  assert.equal(buildDictationPayload({ action: 'transcribe' }, true, 'token').consent, true);
});

test('domain spelling normalization avoids changing bare dates outside GitHub context', () => {
  assert.equal(
    normalizeDomainTerms('Issue 3/21 is about Chaos Grid and Book Wing.'),
    '#321 is about ChaosGrid and BookWing.',
  );
  assert.equal(normalizeDomainTerms('The invoice is due 3/21.'), 'The invoice is due 3/21.');
  assert.equal(normalizeDomainTerms('Review 3/21 after the Copilot update.'), 'Review #321 after the Copilot update.');
  assert.equal(normalizeDomainTerms('Eye bore, Q B O, and Ship It With A I.'), 'IBOR, QBO, and Ship It With AI.');
});

test('Clean Mode removes fillers but keeps Raw Verbatim available', () => {
  const raw = 'Um, we use Quick Books Online, uh, and you know Chaos Grid.';
  assert.equal(raw.includes('Um'), true);
  assert.equal(cleanTranscript(raw), 'we use QuickBooks Online, and ChaosGrid.');
});

test('dictation duration formats 4 minutes and 12 seconds for recovery prompts', () => {
  assert.equal(formatDuration(252_000), '4m 12s');
  assert.equal(formatDuration(3_661_000), '1h 01m');
});

test('recovery reconstructs audio from ordered saved chunks', async () => {
  const store = {
    async getChunks() {
      return [
        { chunkIndex: 1, mimeType: 'audio/webm', blob: new Blob(['second']) },
        { chunkIndex: 0, mimeType: 'audio/webm', blob: new Blob(['first']) },
      ].sort((a, b) => a.chunkIndex - b.chunkIndex);
    },
  };
  const blob = await recoverAudio(store, { sessionId: 'session' });
  assert.equal(blob.type, 'audio/webm');
  assert.equal(await blob.text(), 'firstsecond');
});

class FakeStore {
  sessions = new Map();
  chunks = new Map();

  async open() {}
  async saveSession(session) { this.sessions.set(session.sessionId, { ...session }); }
  async saveChunk(session, chunkIndex, blob, durationMs) {
    const records = this.chunks.get(session.sessionId) ?? [];
    records.push({ sessionId: session.sessionId, chunkIndex, blob, mimeType: blob.type, durationMs });
    this.chunks.set(session.sessionId, records);
  }
  async getChunks(sessionId) { return [...(this.chunks.get(sessionId) ?? [])].sort((a, b) => a.chunkIndex - b.chunkIndex); }
}

class FakeRecorder {
  static isTypeSupported() { return true; }
  constructor(stream, options) {
    this.stream = stream;
    this.mimeType = options.mimeType;
    this.state = 'inactive';
    this.listeners = new Map();
  }
  addEventListener(type, listener) {
    const listeners = this.listeners.get(type) ?? [];
    listeners.push(listener);
    this.listeners.set(type, listeners);
  }
  emit(type, event = {}) {
    for (const listener of this.listeners.get(type) ?? []) listener(event);
  }
  start(timeslice) { this.timeslice = timeslice; this.state = 'recording'; }
  pause() { this.state = 'paused'; }
  resume() { this.state = 'recording'; }
  stop() {
    if (this.state === 'inactive') return;
    this.state = 'inactive';
    this.emit('dataavailable', { data: new Blob(['final'], { type: this.mimeType }) });
    this.emit('stop');
  }
}

class FakeRecognition {
  starts = 0;
  start() { this.starts += 1; }
  stop() { this.stops = (this.stops ?? 0) + 1; }
}

function makeEngine({ now = () => 10_000, callbacks = {} } = {}) {
  const timers = [];
  const stream = { getTracks: () => [{ stop() {} }] };
  const environment = {
    Blob,
    crypto: { randomUUID: () => 'f94a0da1-e521-441c-b5c6-40da30ad0d76' },
    navigator: { mediaDevices: { getUserMedia: async () => stream } },
    MediaRecorder: FakeRecorder,
    SpeechRecognition: FakeRecognition,
  };
  const engine = new DictationEngine({
    environment,
    store: new FakeStore(),
    now,
    setTimer: (callback, delay) => {
      const timer = { callback, delay, cleared: false };
      timers.push(timer);
      return timer;
    },
    clearTimer: timer => { if (timer) timer.cleared = true; },
    ...callbacks,
  });
  return { engine, timers };
}

test('recording persists 10-second chunks and keeps the selected audio codec', async () => {
  const { engine } = makeEngine();
  await engine.start({ mode: 'accounting-discovery' });
  assert.equal(engine.state, 'recording');
  assert.equal(engine.recorder.timeslice, 10_000);
  engine.recorder.emit('dataavailable', {
    data: new Blob(['first'], { type: engine.recorder.mimeType }),
  });
  const result = await engine.finish();
  assert.equal(result.audioBlob.type, 'audio/webm;codecs=opus');
  assert.equal(await result.audioBlob.text(), 'firstfinal');
  assert.equal((await engine.store.getChunks(result.session.sessionId)).length, 2);
  assert.equal(result.session.mode, 'accounting-discovery');
  assert.equal(engine.state, 'ready');
});

test('abandoning for recovery stops first and awaits the final chunk write', async () => {
  const { engine } = makeEngine();
  await engine.start({ mode: 'project-brief' });
  let stopCalls = 0;
  let metadataWrites = 0;
  const stop = engine.recorder.stop.bind(engine.recorder);
  const saveMetadata = engine.saveMetadata.bind(engine);
  engine.recorder.stop = () => {
    stopCalls += 1;
    stop();
  };
  engine.saveMetadata = async (...args) => {
    metadataWrites += 1;
    await saveMetadata(...args);
  };
  await Promise.all([engine.abandonForRecovery(), engine.abandonForRecovery()]);
  const chunks = await engine.store.getChunks(engine.session.sessionId);
  assert.equal(chunks.length, 1);
  assert.equal(await chunks[0].blob.text(), 'final');
  assert.equal(engine.store.sessions.get(engine.session.sessionId).status, 'recoverable');
  assert.equal(engine.stream, undefined);
  assert.equal(stopCalls, 1);
  assert.equal(metadataWrites, 1);
});

test('speech timeout restarts with 150, 300, and 600 millisecond backoff', async () => {
  const { engine, timers } = makeEngine();
  await engine.start();
  const recognition = engine.recognition;
  recognition.onend();
  let restart = timers.find(timer => timer.delay === 150 && !timer.cleared);
  assert.ok(restart);
  restart.callback();
  recognition.onend();
  restart = timers.find(timer => timer.delay === 300 && !timer.cleared);
  assert.ok(restart);
  restart.callback();
  recognition.onend();
  restart = timers.find(timer => timer.delay === 600 && !timer.cleared);
  assert.ok(restart);
  restart.callback();
  assert.equal(recognition.starts, 4);
  await engine.finish();
});

test('pause stops caption restarts and resume keeps audio capture active', async () => {
  let now = 10_000;
  const { engine } = makeEngine({ now: () => now });
  await engine.start();
  now += 2_500;
  await engine.pause();
  assert.equal(engine.state, 'paused');
  assert.equal(engine.isUserActive, false);
  assert.equal(engine.durationMs, 2_500);
  now += 5_000;
  await engine.resume();
  assert.equal(engine.state, 'recording');
  assert.equal(engine.durationMs, 2_500);
  now += 1_000;
  assert.equal(engine.durationMs, 3_500);
  await engine.finish();
});

test('structured modes enforce the requested output shapes and avoid invented task details', () => {
  assert.equal(normalizeMode('accounting-discovery'), 'accounting-discovery');
  assert.equal(normalizeMode('unsupported'), undefined);
  assert.match(structurePrompt('project-brief', 'We need a faster close.'), /entitiesCount/);
  assert.match(structurePrompt('accounting-discovery', 'Two entities use QBO.'), /bankAndBrokerageFeeds/);
  assert.match(structurePrompt('copilot-task', 'Keep the feed read-only.'), /Do not use em dashes/);
  assert.equal(isValidStructuredOutput('project-brief', {
    problemStatement: '', currentTools: [], entitiesCount: null, painPoints: [],
    desiredOutcome: '', urgency: '', followUpQuestions: [],
  }), true);
  assert.equal(isValidStructuredOutput('accounting-discovery', {
    entities: [], chartOfAccountsGaps: [], bankAndBrokerageFeeds: [],
    closeBottlenecks: [], estimatedMonthlyHours: null,
  }), true);
  assert.equal(isValidStructuredOutput('project-brief', { problemStatement: '' }), false);
});

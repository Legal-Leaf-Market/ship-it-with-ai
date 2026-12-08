export const MAX_DICTATION_DURATION_MS = 15 * 60 * 1000;
export const MAX_AUDIO_BYTES = 7_000_000;

export const DOMAIN_VOCABULARY = [
  'Ship It With AI', 'ChaosGrid', 'BookWing', '#321', 'KnowLedger',
  'Addepar', 'IBOR', 'ABOR', 'Sage Intacct', 'QuickBooks Online', 'QBO',
  'Xero', 'Neon Postgres', 'RLS', 'MCP', 'BPM', 'Bill Rouse', 'Ryan Kerry',
  'Columbus Indiana',
];

const SESSION_STORE = 'dictation_sessions';
const DB_NAME = 'shipit-dictation';
const DB_VERSION = 1;
const MIME_TYPES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'];
const REPLACEMENTS = [
  [/\bship\s+it\s+with\s+a\s+i\b/gi, 'Ship It With AI'],
  [/\bchaos\s*grid\b/gi, 'ChaosGrid'],
  [/\bbook\s*wing\b/gi, 'BookWing'],
  [/\bknow\s*ledger\b/gi, 'KnowLedger'],
  [/\bquick\s*books(?:\s+online)?\b/gi, match => /online/i.test(match) ? 'QuickBooks Online' : 'QuickBooks'],
  [/\bq\s*b\s*o\b/gi, 'QBO'],
  [/\bsage\s+in\s*tact\b/gi, 'Sage Intacct'],
  [/\beye\s*bor(?:e)?\b/gi, 'IBOR'],
  [/\ba\s*bor\b/gi, 'ABOR'],
  [/\bneon\s+post\s*gres\b/gi, 'Neon Postgres'],
  [/\bbill\s+rouse\b/gi, 'Bill Rouse'],
  [/\bryan\s+kerry\b/gi, 'Ryan Kerry'],
  [/\bcolumbus\s+indiana\b/gi, 'Columbus Indiana'],
];

export function normalizeDomainTerms(text, { githubContext = false } = {}) {
  let result = String(text ?? '');
  for (const [pattern, replacement] of REPLACEMENTS) result = result.replace(pattern, replacement);
  result = result.replace(/\b(?:issue|pull request|PR|hashtag|number sign)\s*(?:3\/21|321)\b/gi, '#321');
  if (githubContext || /\b(?:github|copilot|pull request|issue|repo(?:sitory)?)\b/i.test(result)) {
    result = result.replace(/\b3\/21\b/g, '#321');
  }
  return result;
}

export function cleanTranscript(text, { githubContext = false } = {}) {
  return normalizeDomainTerms(text, { githubContext })
    .replace(/\b(?:um+|uh+)\b[,.]?\s*/gi, '')
    .replace(/\byou know\b[,.]?\s*/gi, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\s+([,.!?;:])/g, '$1')
    .replace(/([.!?])\s*([.!?])+/g, '$1')
    .trim();
}

export function formatDuration(milliseconds) {
  const totalSeconds = Math.max(0, Math.floor(milliseconds / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return hours
    ? `${hours}h ${String(minutes).padStart(2, '0')}m`
    : `${minutes}m ${String(seconds).padStart(2, '0')}s`;
}

export function createSessionId(cryptoObject = globalThis.crypto) {
  if (typeof cryptoObject?.randomUUID === 'function') return cryptoObject.randomUUID();
  const bytes = new Uint8Array(16);
  if (!cryptoObject?.getRandomValues) throw new Error('Secure session IDs are unavailable in this browser.');
  cryptoObject.getRandomValues(bytes);
  return [...bytes].map(value => value.toString(16).padStart(2, '0')).join('');
}

export class IndexedDbDictationStore {
  constructor(indexedDB = globalThis.indexedDB, keyRange = globalThis.IDBKeyRange) {
    if (!indexedDB) throw new Error('This browser does not support local audio recovery.');
    this.indexedDB = indexedDB;
    this.keyRange = keyRange;
    this.database = undefined;
  }

  open() {
    if (this.database) return Promise.resolve(this.database);
    return new Promise((resolve, reject) => {
      const request = this.indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const database = request.result;
        if (!database.objectStoreNames.contains(SESSION_STORE)) {
          const store = database.createObjectStore(SESSION_STORE, { keyPath: ['sessionId', 'chunkIndex'] });
          store.createIndex('sessionId', 'sessionId', { unique: false });
        }
      };
      request.onerror = () => reject(request.error ?? new Error('Could not open local dictation storage.'));
      request.onsuccess = () => {
        this.database = request.result;
        this.database.onversionchange = () => {
          this.database.close();
          this.database = undefined;
        };
        resolve(this.database);
      };
    });
  }

  async put(record) {
    const database = await this.open();
    return new Promise((resolve, reject) => {
      const transaction = database.transaction(SESSION_STORE, 'readwrite');
      transaction.objectStore(SESSION_STORE).put(record);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error ?? new Error('Could not save an audio chunk locally.'));
      transaction.onabort = () => reject(transaction.error ?? new Error('Local audio storage was interrupted.'));
    });
  }

  async saveSession(session) {
    await this.put({ ...session, chunkIndex: -1 });
  }

  async saveChunk(session, chunkIndex, blob, durationMs) {
    const database = await this.open();
    return new Promise((resolve, reject) => {
      const transaction = database.transaction(SESSION_STORE, 'readwrite');
      const store = transaction.objectStore(SESSION_STORE);
      store.put({
        sessionId: session.sessionId,
        chunkIndex,
        blob,
        mimeType: blob.type || session.mimeType,
        savedAt: Date.now(),
      });
      store.put({ ...session, durationMs, updatedAt: Date.now(), chunkIndex: -1 });
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error ?? new Error('Could not save an audio chunk locally.'));
      transaction.onabort = () => reject(transaction.error ?? new Error('Local audio storage was interrupted.'));
    });
  }

  async listRecoverable() {
    const database = await this.open();
    return new Promise((resolve, reject) => {
      const request = database.transaction(SESSION_STORE).objectStore(SESSION_STORE).getAll();
      request.onsuccess = () => resolve(request.result.filter(record =>
        record.chunkIndex === -1 && record.durationMs > 0 && record.status !== 'submitted',
      ));
      request.onerror = () => reject(request.error ?? new Error('Could not check for saved dictation.'));
    });
  }

  async getChunks(sessionId) {
    const database = await this.open();
    return new Promise((resolve, reject) => {
      const request = database.transaction(SESSION_STORE)
        .objectStore(SESSION_STORE).index('sessionId').getAll(sessionId);
      request.onsuccess = () => resolve(request.result
        .filter(record => record.chunkIndex >= 0)
        .sort((a, b) => a.chunkIndex - b.chunkIndex));
      request.onerror = () => reject(request.error ?? new Error('Could not recover saved audio.'));
    });
  }

  async deleteSession(sessionId) {
    const database = await this.open();
    return new Promise((resolve, reject) => {
      const transaction = database.transaction(SESSION_STORE, 'readwrite');
      const store = transaction.objectStore(SESSION_STORE);
      const request = store.index('sessionId').openKeyCursor(sessionId);
      request.onsuccess = () => {
        const cursor = request.result;
        if (cursor) {
          store.delete(cursor.primaryKey);
          cursor.continue();
        }
      };
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error ?? new Error('Could not remove saved dictation.'));
      transaction.onabort = () => reject(transaction.error ?? new Error('Could not remove saved dictation.'));
    });
  }

  async close() {
    const database = await this.open();
    database.close();
    this.database = undefined;
  }
}

export class DictationEngine {
  constructor({
    environment = globalThis,
    store = new IndexedDbDictationStore(environment.indexedDB, environment.IDBKeyRange),
    onState = () => {},
    onStatus = () => {},
    onFinalTranscript = () => {},
    onInterimTranscript = () => {},
    onStream = () => {},
    now = () => Date.now(),
    setTimer = setTimeout,
    clearTimer = clearTimeout,
  } = {}) {
    this.environment = environment;
    this.store = store;
    this.callbacks = { onState, onStatus, onFinalTranscript, onInterimTranscript, onStream };
    this.now = now;
    this.setTimer = (callback, delay) => setTimer(callback, delay);
    this.clearTimeoutFn = timer => clearTimer(timer);
    this.state = 'idle';
    this.stream = undefined;
    this.recorder = undefined;
    this.recognition = undefined;
    this.session = undefined;
    this.chunkIndex = 0;
    this.pendingWrites = Promise.resolve();
    this.recoveryPromise = undefined;
    this.writeError = undefined;
    this.failureHandling = false;
    this.rawTranscript = '';
    this.isUserActive = false;
    this.restartAttempt = 0;
    this.restartTimer = undefined;
    this.activeSince = undefined;
    this.accumulatedDuration = 0;
    this.durationTimer = undefined;
  }

  transition(state, detail = '') {
    this.state = state;
    this.callbacks.onState(state, detail);
  }

  get durationMs() {
    return this.accumulatedDuration + (this.activeSince ? this.now() - this.activeSince : 0);
  }

  async start({ deviceId = '', mode = 'accounting' } = {}) {
    if (!['idle', 'error'].includes(this.state)) return;
    this.transition('requesting_permission');
    this.writeError = undefined;
    this.failureHandling = false;
    this.rawTranscript = '';
    this.chunkIndex = 0;
    this.recoveryPromise = undefined;
    this.accumulatedDuration = 0;
    this.session = {
      sessionId: createSessionId(this.environment.crypto),
      chunkIndex: -1,
      startedAt: this.now(),
      updatedAt: this.now(),
      durationMs: 0,
      status: 'recording',
      mode,
      rawTranscript: '',
    };

    try {
      await this.store.open();
      const audio = deviceId ? { deviceId: { exact: deviceId } } : true;
      this.stream = await this.environment.navigator.mediaDevices.getUserMedia({ audio, video: false });
      this.callbacks.onStream(this.stream);
      const MediaRecorderClass = this.environment.MediaRecorder;
      if (!MediaRecorderClass) throw new Error('Audio backup is not available in this browser. Attach an audio file instead.');
      this.recorder = this.createRecorder(MediaRecorderClass);
      this.recorder.addEventListener('dataavailable', event => this.handleChunk(event.data));
      this.recorder.addEventListener('error', event => {
        this.writeError = event.error ?? new Error('The audio recorder stopped unexpectedly.');
        this.callbacks.onStatus('Audio recording failed. Saved audio remains available for recovery.');
        this.failRecording(this.writeError);
      });

      await this.store.saveSession(this.session);
      this.recorder.start(10_000);
      this.activeSince = this.now();
      this.isUserActive = true;
      this.startRecognition();
      this.armMaxDurationTimer();
      this.transition('recording');
    } catch (error) {
      this.isUserActive = false;
      this.clearTimer();
      this.stopTracks();
      this.transition('error', error.message);
      throw error;
    }
  }

  createRecorder(MediaRecorderClass) {
    const supported = MIME_TYPES.filter(type => MediaRecorderClass.isTypeSupported?.(type));
    const candidates = [...supported, undefined];
    let lastError;
    for (const mimeType of candidates) {
      try {
        return new MediaRecorderClass(this.stream, {
          audioBitsPerSecond: 32_000,
          ...(mimeType ? { mimeType } : {}),
        });
      } catch (error) {
        lastError = error;
      }
    }
    throw lastError ?? new Error('No supported audio recording format is available.');
  }

  handleChunk(blob) {
    if (!blob?.size || !this.session || this.writeError) return;
    const index = this.chunkIndex++;
    const durationMs = this.durationMs;
    this.pendingWrites = this.pendingWrites.then(async () => {
      await this.store.saveChunk(this.session, index, blob, durationMs);
    }).catch(error => {
      this.writeError = error;
      this.callbacks.onStatus(`Local audio backup failed: ${error.message}`);
      this.setTimer(() => this.failRecording(error), 0);
    });
  }

  failRecording(error) {
    if (this.failureHandling) return;
    this.failureHandling = true;
    this.isUserActive = false;
    this.stopRecognition();
    this.clearTimer();
    this.stopRecording().then(() => {
      this.transition('error', `Local audio backup failed: ${error.message}`);
    }).catch(stopError => {
      this.transition('error', `Recording stopped after a backup failure: ${stopError.message}`);
    });
  }

  async pause() {
    if (this.state !== 'recording') return;
    this.isUserActive = false;
    this.stopRecognition();
    if (this.recorder?.state === 'recording') this.recorder.pause();
    this.accumulatedDuration = this.durationMs;
    this.activeSince = undefined;
    this.clearTimer();
    this.transition('paused');
    await this.saveMetadata('paused');
  }

  async resume() {
    if (this.state !== 'paused') return;
    if (this.recorder?.state !== 'paused') throw new Error('The audio recording cannot be resumed. Finish and keep the saved audio.');
    this.recorder.resume();
    this.activeSince = this.now();
    this.isUserActive = true;
    this.startRecognition();
    this.armMaxDurationTimer();
    this.transition('recording');
    await this.saveMetadata('recording');
  }

  async finish() {
    if (!['recording', 'paused'].includes(this.state)) return undefined;
    this.transition('processing');
    this.isUserActive = false;
    this.stopRecognition();
    this.clearTimer();
    const audioBlob = await this.stopRecording();
    if (this.writeError) {
      this.transition('error', this.writeError.message);
      throw this.writeError;
    }
    const durationMs = this.durationMs;
    await this.saveMetadata('ready', durationMs);
    this.transition('ready');
    return { audioBlob, durationMs, rawTranscript: this.rawTranscript, session: { ...this.session } };
  }

  async stopRecording() {
    if (!this.recorder || this.recorder.state === 'inactive') {
      await this.pendingWrites;
      return this.loadAudioBlob();
    }
    const recorder = this.recorder;
    const stopped = new Promise(resolve => recorder.addEventListener('stop', resolve, { once: true }));
    recorder.stop();
    await stopped;
    await this.pendingWrites;
    const duration = this.durationMs;
    this.accumulatedDuration = duration;
    this.activeSince = undefined;
    this.stopTracks();
    return this.loadAudioBlob();
  }

  armMaxDurationTimer() {
    this.clearTimer();
    const remaining = Math.max(0, MAX_DICTATION_DURATION_MS - this.accumulatedDuration);
    this.durationTimer = this.setTimer(() => {
      this.callbacks.onStatus('The 15-minute recording limit was reached.');
      this.finish().catch(error => this.callbacks.onStatus(error.message));
    }, remaining);
  }

  async loadAudioBlob() {
    const chunks = await this.store.getChunks(this.session.sessionId);
    const blobs = chunks.map(chunk => chunk.blob);
    const mimeType = this.recorder?.mimeType || chunks[0]?.mimeType || 'audio/webm';
    return new this.environment.Blob(blobs, { type: mimeType });
  }

  acceptFinalTranscript(text) {
    const clean = String(text ?? '').trim();
    if (!clean) return;
    this.rawTranscript = `${this.rawTranscript}${this.rawTranscript ? ' ' : ''}${clean}`;
    if (this.session) this.session.rawTranscript = this.rawTranscript;
    this.callbacks.onFinalTranscript(clean);
  }

  startRecognition() {
    const Recognition = this.environment.SpeechRecognition || this.environment.webkitSpeechRecognition;
    if (!Recognition) {
      this.callbacks.onStatus('Live captions are not available here. Audio backup is recording.');
      return;
    }
    if (!this.recognition) {
      this.recognition = new Recognition();
      this.recognition.continuous = true;
      this.recognition.interimResults = true;
      this.recognition.maxAlternatives = 3;
      this.recognition.onresult = event => {
        let interim = '';
        for (let index = event.resultIndex ?? 0; index < event.results.length; index += 1) {
          const result = event.results[index];
          const text = result[0]?.transcript ?? '';
          if (result.isFinal) this.acceptFinalTranscript(text);
          else interim += text;
        }
        this.callbacks.onInterimTranscript(interim.trim());
      };
      this.recognition.onerror = event => {
        if (['not-allowed', 'service-not-allowed'].includes(event.error)) {
          this.isUserActive = false;
          this.clearRecognitionRestart();
          this.callbacks.onStatus('Live captions need microphone permission. Audio backup can continue.');
        } else {
          this.callbacks.onStatus(`Live captions paused (${event.error || 'recognition error'}). Audio backup continues.`);
        }
      };
      this.recognition.onend = () => {
        if (this.isUserActive) this.scheduleRecognitionRestart();
      };
    }
    try {
      this.recognition.start();
    } catch (error) {
      if (error.name === 'InvalidStateError') this.scheduleRecognitionRestart();
      else this.callbacks.onStatus(`Live captions could not start: ${error.message}`);
    }
  }

  scheduleRecognitionRestart() {
    if (!this.isUserActive || this.restartTimer) return;
    const delays = [150, 300, 600];
    const delay = delays[Math.min(this.restartAttempt, delays.length - 1)];
    this.restartAttempt += 1;
    this.callbacks.onStatus('Reconnecting mic...');
    this.restartTimer = this.setTimer(() => {
      this.restartTimer = undefined;
      if (this.isUserActive) this.startRecognition();
    }, delay);
  }

  stopRecognition() {
    this.clearRecognitionRestart();
    if (!this.recognition) return;
    this.recognition.onend = null;
    try {
      this.recognition.stop();
    } catch (error) {
      if (error.name !== 'InvalidStateError') throw error;
    }
    this.recognition.onend = () => {
      if (this.isUserActive) this.scheduleRecognitionRestart();
    };
  }

  clearRecognitionRestart() {
    if (this.restartTimer) this.clearTimeoutFn(this.restartTimer);
    this.restartTimer = undefined;
  }

  clearTimer() {
    if (this.durationTimer) this.clearTimeoutFn(this.durationTimer);
    this.durationTimer = undefined;
  }

  async saveMetadata(status, durationMs = this.durationMs) {
    if (!this.session) return;
    this.session.status = status;
    this.session.rawTranscript = this.rawTranscript;
    this.session.durationMs = durationMs;
    this.session.updatedAt = this.now();
    await this.store.saveSession(this.session);
  }

  async abandonForRecovery() {
    if (this.recoveryPromise) return this.recoveryPromise;
    this.recoveryPromise = (async () => {
      this.isUserActive = false;
      this.stopRecognition();
      this.clearTimer();
      if (!this.session) return;
      const duration = this.durationMs;
      this.accumulatedDuration = duration;
      this.activeSince = undefined;
      try {
        if (this.recorder?.state !== 'inactive') {
          const recorder = this.recorder;
          const stopped = new Promise(resolve => recorder.addEventListener('stop', resolve, { once: true }));
          recorder.stop();
          await stopped;
        }
        await this.pendingWrites;
        await this.saveMetadata('recoverable', duration);
      } finally {
        this.stopTracks();
      }
    })();
    return this.recoveryPromise;
  }

  stopTracks() {
    this.stream?.getTracks().forEach(track => track.stop());
    this.stream = undefined;
  }
}

export async function recoverAudio(store, session, environment = globalThis) {
  const chunks = await store.getChunks(session.sessionId);
  if (!chunks.length) throw new Error('No saved audio chunks were found for that session.');
  const mimeType = chunks[0].mimeType || 'audio/webm';
  return new environment.Blob(chunks.map(chunk => chunk.blob), { type: mimeType });
}

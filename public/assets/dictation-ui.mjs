import {
  cleanTranscript,
  DictationEngine,
  formatDuration,
  IndexedDbDictationStore,
  MAX_AUDIO_BYTES,
  normalizeDomainTerms,
  recoverAudio,
} from './dictation-engine.mjs';

const AUDIO_INPUT_ID = 'accounting-dictation-audio';
const SUBMITTED_SESSIONS_KEY = 'shipit-dictation-submitted';
const SUBMISSION_PENDING_KEY = 'shipit-dictation-submission-pending';
const MAX_TRANSCRIPTION_BYTES = 4_000_000;
let focusedRoot;
let turnstileConfigPromise;
let turnstileScriptPromise;
const turnstileWaiters = new Map();

function find(root, selector) {
  return root.querySelector(selector);
}

function insertAtSelection(field, text) {
  const start = field.selectionStart ?? field.value.length;
  const end = field.selectionEnd ?? start;
  const before = field.value.slice(0, start);
  const after = field.value.slice(end);
  const leadingSpace = before && !/\s$/.test(before) ? ' ' : '';
  const trailingSpace = after && !/^\s/.test(after) ? ' ' : '';
  const insertion = `${leadingSpace}${text.trim()}${trailingSpace}`;
  const maximum = Number(field.maxLength);
  if (maximum > -1 && field.value.length - (end - start) + insertion.length > maximum) {
    throw new Error('The notes field is full. Shorten it before inserting more dictation.');
  }
  field.dataset.dictationChanging = 'true';
  field.setRangeText(insertion, start, end, 'end');
  field.dispatchEvent(new Event('input', { bubbles: true }));
  field.dataset.dictationChanging = 'false';
  return { start, end: start + insertion.length };
}

function base64FromBlob(blob) {
  return blob.arrayBuffer().then(buffer => {
    const bytes = new Uint8Array(buffer);
    let binary = '';
    const step = 0x8000;
    for (let offset = 0; offset < bytes.length; offset += step) {
      binary += String.fromCharCode(...bytes.subarray(offset, offset + step));
    }
    return btoa(binary);
  });
}

function formatName(mimeType, mode) {
  const extension = mimeType.includes('mp4') ? 'm4a' : 'webm';
  return `voice-${mode}-${new Date().toISOString().slice(0, 10)}.${extension}`;
}

function mediaError(error) {
  if (error?.name === 'NotAllowedError' || error?.name === 'SecurityError') {
    return 'Microphone access was blocked. Allow microphone access in browser settings, then try again.';
  }
  if (error?.name === 'NotFoundError' || error?.name === 'OverconstrainedError') {
    return 'That microphone is unavailable. Choose another input device and try again.';
  }
  if (error?.name === 'NotReadableError') {
    return 'The microphone is busy in another app. Close that app and try again.';
  }
  return error?.message || 'Microphone access failed. Attach an audio file instead.';
}

function updateMarkers(markers, oldValue, newValue) {
  let prefix = 0;
  while (prefix < oldValue.length && prefix < newValue.length && oldValue[prefix] === newValue[prefix]) prefix += 1;
  let suffix = 0;
  while (
    suffix < oldValue.length - prefix &&
    suffix < newValue.length - prefix &&
    oldValue[oldValue.length - suffix - 1] === newValue[newValue.length - suffix - 1]
  ) suffix += 1;
  const changedEnd = oldValue.length - suffix;
  const delta = newValue.length - oldValue.length;
  for (const marker of markers) {
    if (changedEnd <= marker.start) {
      marker.start += delta;
      marker.end += delta;
    } else if (prefix < marker.end && changedEnd > marker.start) {
      marker.modified = true;
    }
  }
}

function contiguousLiveRange(markers) {
  if (!markers.length || markers.some(marker => marker.modified)) return undefined;
  const ordered = [...markers].sort((a, b) => a.start - b.start);
  for (let index = 1; index < ordered.length; index += 1) {
    if (ordered[index - 1].end !== ordered[index].start) return undefined;
  }
  return { start: ordered[0].start, end: ordered.at(-1).end };
}

async function loadTurnstile() {
  if (globalThis.turnstile) return;
  if (!turnstileScriptPromise) {
    turnstileScriptPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      script.async = true;
      script.defer = true;
      script.onload = resolve;
      script.onerror = () => reject(new Error('The verification service could not load.'));
      document.head.append(script);
    });
  }
  await turnstileScriptPromise;
}

async function getTurnstileToken(endpoint, root) {
  if (!turnstileConfigPromise) {
    turnstileConfigPromise = fetch(endpoint, { credentials: 'same-origin' })
      .then(async response => {
        let config;
        try {
          config = await response.json();
        } catch {
          throw new Error('The high-accuracy transcription service is unavailable.');
        }
        if (!response.ok || !config.enabled || !config.siteKey) {
          throw new Error('High-accuracy transcription is not configured.');
        }
        return config;
      })
      .catch(error => {
        turnstileConfigPromise = null;
        throw error;
      });
  }
  const { siteKey } = await turnstileConfigPromise;
  await loadTurnstile();
  const container = find(root, '[data-turnstile]');
  if (!container) throw new Error('The verification control is missing.');
  let widgetId = root.dataset.turnstileWidget;
  if (!widgetId) {
    widgetId = globalThis.turnstile.render(container, {
      sitekey: siteKey,
      execution: 'execute',
      appearance: 'interaction-only',
      callback: token => {
        const waiter = turnstileWaiters.get(widgetId);
        if (waiter) {
          turnstileWaiters.delete(widgetId);
          waiter.resolve(token);
        }
      },
      'error-callback': code => {
        const waiter = turnstileWaiters.get(widgetId);
        if (waiter) {
          turnstileWaiters.delete(widgetId);
          waiter.reject(new Error(`Verification failed (${code}). Try again.`));
        }
      },
      'expired-callback': () => {
        const waiter = turnstileWaiters.get(widgetId);
        if (waiter) {
          turnstileWaiters.delete(widgetId);
          waiter.reject(new Error('Verification expired. Try again.'));
        }
      },
    });
    root.dataset.turnstileWidget = widgetId;
  } else {
    globalThis.turnstile.reset(widgetId);
  }
  const tokenPromise = new Promise((resolve, reject) => {
    turnstileWaiters.set(widgetId, { resolve, reject });
    setTimeout(() => {
      if (!turnstileWaiters.has(widgetId)) return;
      turnstileWaiters.delete(widgetId);
      reject(new Error('Verification timed out. Try again.'));
    }, 60_000);
  });
  globalThis.turnstile.execute(widgetId);
  return tokenPromise;
}

export function getDictationConsent(root) {
  if (!root) return false;
  const consent = root.dataset?.consent
    ? document.querySelector(root.dataset.consent)
    : root.querySelector?.('[data-dictation-consent]');
  if (!consent?.checked) return false;
  if (root.dataset?.formConsent) {
    const linkedConsent = document.querySelector(root.dataset.formConsent);
    if (linkedConsent && !linkedConsent.checked) return false;
  }
  return true;
}

export function buildDictationPayload(payload, consent, turnstileToken) {
  return { ...payload, consent: consent === true, turnstileToken };
}

async function requestJson(endpoint, payload, root) {
  const turnstileToken = await getTurnstileToken(endpoint, root);
  const consent = getDictationConsent(root);
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(buildDictationPayload(payload, consent, turnstileToken)),
    credentials: 'same-origin',
  });
  let body;
  try {
    body = await response.json();
  } catch (error) {
    throw new Error(`The transcription service returned an unreadable response (${response.status}).`);
  }
  if (!response.ok) throw new Error(body.error || `Transcription failed (${response.status}).`);
  return body;
}

export async function transcribeChunks(store, sessionId, endpoint, root, onProgress = () => {}) {
  const chunks = await store.getChunks(sessionId);
  if (!chunks.length) throw new Error('No saved audio chunks are available to transcribe.');
  const mimeType = (chunks[0].mimeType || 'audio/webm').split(';', 1)[0];
  const blob = new Blob(chunks.map(chunk => chunk.blob), { type: mimeType });
  if (blob.size > MAX_TRANSCRIPTION_BYTES) {
    throw new Error('This recording is too large for one safe transcription request. The audio is still saved and attached; use the live transcript or a shorter recording.');
  }
  const audio = await base64FromBlob(blob);
  const result = await requestJson(endpoint, { action: 'transcribe', audio, mimeType }, root);
  if (typeof result.transcript !== 'string' || !result.transcript.trim()) {
    throw new Error('The transcription service returned no transcript.');
  }
  onProgress(1, 1);
  return result.transcript.trim();
}

async function structureTranscript(endpoint, transcript, mode, root) {
  const result = await requestJson(endpoint, { action: 'structure', transcript, mode }, root);
  if (typeof result.output !== 'string' || !result.output.trim()) {
    throw new Error('The structuring service returned no usable output.');
  }
  return result.output;
}

function setupMeter(canvas, stream, environment) {
  const AudioContext = environment.AudioContext || environment.webkitAudioContext;
  if (!canvas || !AudioContext) return () => {};
  const context = new AudioContext();
  const analyser = context.createAnalyser();
  analyser.fftSize = 256;
  context.createMediaStreamSource(stream).connect(analyser);
  const values = new Uint8Array(analyser.frequencyBinCount);
  const canvasContext = canvas.getContext('2d');
  if (!canvasContext) {
    context.close();
    return () => {};
  }
  let frame;
  let stopped = false;
  const draw = () => {
    if (stopped) return;
    analyser.getByteTimeDomainData(values);
    let sum = 0;
    for (const value of values) {
      const sample = (value - 128) / 128;
      sum += sample * sample;
    }
    const level = Math.min(1, Math.sqrt(sum / values.length) * 4);
    const width = canvas.clientWidth || 320;
    const height = canvas.clientHeight || 36;
    const ratio = environment.devicePixelRatio || 1;
    if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
    }
    canvasContext.setTransform(ratio, 0, 0, ratio, 0, 0);
    canvasContext.clearRect(0, 0, width, height);
    canvasContext.fillStyle = '#786451';
    canvasContext.fillRect(0, height - 4, width, 4);
    canvasContext.fillStyle = '#eb6838';
    canvasContext.fillRect(0, height - 4, width * level, 4);
    frame = environment.requestAnimationFrame(draw);
  };
  draw();
  return () => {
    stopped = true;
    if (frame) environment.cancelAnimationFrame(frame);
    context.close();
  };
}

function saveSubmittedSession(sessionId) {
  if (!sessionId) return;
  try {
    const current = JSON.parse(localStorage.getItem(SUBMITTED_SESSIONS_KEY) || '[]');
    if (!current.includes(sessionId)) current.push(sessionId);
    localStorage.setItem(SUBMITTED_SESSIONS_KEY, JSON.stringify(current));
  } catch (error) {
    throw new Error('The request could not record which local audio to clean up after submission.');
  }
}

async function setAudioInput(fileInput, blob, mode) {
  if (!globalThis.DataTransfer || !globalThis.File) {
    throw new Error('This browser cannot attach a recorded clip to the form. Download it or attach an existing audio file.');
  }
  if (fileInput.files.length) {
    throw new Error('A dictation recording is already attached. Remove it before attaching another recording.');
  }
  const file = new File([blob], formatName(blob.type || 'audio/webm', mode), { type: blob.type || 'audio/webm' });
  const form = fileInput.form;
  const existingSize = [...form.querySelectorAll('input[type="file"]')]
    .filter(input => input !== fileInput)
    .flatMap(input => [...input.files])
    .reduce((total, item) => total + item.size, 0);
  if (existingSize + file.size > MAX_AUDIO_BYTES) {
    throw new Error('The recording plus your other files exceeds the 7 MB total. Shorten the recording or remove a file.');
  }
  const transfer = new DataTransfer();
  transfer.items.add(file);
  fileInput.files = transfer.files;
  fileInput.dispatchEvent(new Event('change', { bubbles: true }));
  return file;
}

export function initDictation(root, environment = globalThis) {
  const target = document.querySelector(root.dataset.target);
  const consent = root.dataset.consent
    ? document.querySelector(root.dataset.consent)
    : find(root, '[data-dictation-consent]');
  const linkedConsent = root.dataset.formConsent ? document.querySelector(root.dataset.formConsent) : undefined;
  const fileInput = document.querySelector(root.dataset.audioInput || `#${AUDIO_INPUT_ID}`);
  const status = find(root, '[data-dictation-status]');
  const startButton = find(root, '[data-dictation-start]');
  const pauseButton = find(root, '[data-dictation-pause]');
  const finishButton = find(root, '[data-dictation-finish]');
  const resumeButton = find(root, '[data-dictation-resume]');
  const discardButton = find(root, '[data-dictation-discard]');
  const downloadButton = find(root, '[data-dictation-download]');
  const durationLabel = find(root, '[data-dictation-duration]');
  const devicePicker = find(root, '[data-dictation-device]');
  const meter = find(root, '[data-dictation-meter]');
  const preview = find(root, '[data-dictation-preview]');
  const transcript = find(root, '[data-dictation-transcript]');
  const polishedOutput = find(root, '[data-dictation-structured]');
  const applyButton = find(root, '[data-dictation-apply]');
  const structureButton = find(root, '[data-dictation-structure]');
  const modePicker = find(root, '[data-dictation-mode]');
  const recovery = root.dataset.recoveryTarget
    ? document.querySelector(root.dataset.recoveryTarget)
    : find(root, '[data-dictation-recovery]');
  const endpoint = root.dataset.transcriptionEndpoint || '/.netlify/functions/dictation';
  const markers = [];
  let previousValue = target?.value ?? '';
  let rawOutput = '';
  let cleanOutput = '';
  let selectedOutput = '';
  let batchTranscript = '';
  let previewUrl = '';
  let stopMeter = () => {};
  let activeFile;
  let attachedSessionIds = new Set();
  let audioAttached = false;
  let spacePressed = false;
  let pauseAfterPermission = false;
  let syncingConsent = false;
  let engine;
  let store;

  if (!target || !consent || !fileInput || !status || !startButton) return undefined;

  const showStatus = text => { status.textContent = text; };
  const updateTranscriptOutput = () => {
    rawOutput = batchTranscript || engine?.rawTranscript || '';
    cleanOutput = cleanTranscript(rawOutput);
    selectedOutput = cleanOutput;
    transcript.value = cleanOutput;
  };

  target.addEventListener('input', () => {
    if (target.dataset.dictationChanging === 'true') {
      previousValue = target.value;
      return;
    }
    updateMarkers(markers, previousValue, target.value);
    previousValue = target.value;
  });

  const engineCallbacks = {
    onState(state, detail) {
      root.dataset.state = state;
      const recording = state === 'recording';
      const paused = state === 'paused';
      startButton.hidden = recording || paused || state === 'requesting_permission' || state === 'processing' || state === 'ready';
      pauseButton.hidden = !recording;
      finishButton.hidden = !recording && !paused;
      resumeButton.hidden = !paused;
      discardButton.hidden = !['ready', 'error'].includes(state);
      if (state === 'requesting_permission') showStatus('Requesting microphone permission…');
      if (state === 'recording') showStatus('Recording. Audio is saved locally in 10-second chunks.');
      if (state === 'paused') showStatus('Recording paused. Saved audio is still on this device.');
      if (state === 'processing') showStatus('Saving your audio…');
      if (state === 'ready') showStatus(detail || 'Audio is saved. Review it before attaching it to your inquiry.');
      if (state === 'error') showStatus(detail || 'Recording stopped. Your saved audio may be recoverable.');
      if (['paused', 'ready', 'error'].includes(state)) pauseAfterPermission = false;
      if (state === 'recording' && pauseAfterPermission && !spacePressed) {
        pauseAfterPermission = false;
        engine.pause().catch(error => showStatus(error.message));
      }
      if (['ready', 'error', 'idle'].includes(state)) stopMeter();
    },
    onStatus: showStatus,
    onFinalTranscript(text) {
      try {
        const insertion = insertAtSelection(target, normalizeDomainTerms(text, {
          githubContext: root.dataset.context === 'copilot' || modePicker?.value === 'copilot-task',
        }));
        markers.push({ ...insertion, modified: false });
        previousValue = target.value;
        updateTranscriptOutput();
      } catch (error) {
        showStatus(error.message);
      }
    },
    onInterimTranscript(text) {
      const interim = find(root, '[data-dictation-interim]');
      if (interim) interim.textContent = text ? `Hearing: ${text}` : '';
    },
    onStream(stream) {
      stopMeter();
      stopMeter = setupMeter(meter, stream, environment);
      refreshDevices();
    },
  };

  engine = new DictationEngine({
    environment,
    store: undefined,
    ...engineCallbacks,
  });
  store = engine.store;

  async function refreshDevices() {
    if (!devicePicker || !environment.navigator.mediaDevices?.enumerateDevices) return;
    const devices = await environment.navigator.mediaDevices.enumerateDevices();
    const audioDevices = devices.filter(device => device.kind === 'audioinput');
    const preferred = localStorage.getItem('shipit-preferred-mic') || '';
    const previous = devicePicker.value || preferred;
    devicePicker.replaceChildren(new Option('Default microphone', ''));
    for (const [index, device] of audioDevices.entries()) {
      const option = new Option(device.label || `Microphone ${index + 1}`, device.deviceId);
      devicePicker.add(option);
    }
    devicePicker.value = audioDevices.some(device => device.deviceId === previous) ? previous : '';
  }

  devicePicker?.addEventListener('change', () => {
    localStorage.setItem('shipit-preferred-mic', devicePicker.value);
  });

  startButton.addEventListener('click', async () => {
    if (!consent.checked) {
      showStatus('Please agree to send the recording before using the microphone.');
      consent.focus();
      return;
    }
    if (linkedConsent) mirrorConsent(consent, linkedConsent);
    try {
      await engine.start({ deviceId: devicePicker?.value || '', mode: root.dataset.mode || modePicker?.value });
    } catch (error) {
      showStatus(mediaError(error));
    }
  });

  pauseButton?.addEventListener('click', () => engine.pause().catch(error => showStatus(error.message)));
  resumeButton?.addEventListener('click', () => engine.resume().catch(error => showStatus(error.message)));

  async function polishAudio(sessionId) {
    if (!sessionId) throw new Error('This recording is not available for transcription.');
    return transcribeChunks(store, sessionId, endpoint, root, () => {
      showStatus('Audio polishing finished.');
    });
  }

  finishButton?.addEventListener('click', async () => {
    finishButton.disabled = true;
    try {
      const result = await engine.finish();
      if (!result) return;
      if (!result.audioBlob.size) {
        showStatus('No audio was captured. Try again or attach an existing audio file.');
        return;
      }
      if (result.audioBlob.size > MAX_AUDIO_BYTES) {
        showStatus('This recording is over the 7 MB form limit. It is still saved locally and can be downloaded or recovered; record a shorter clip to attach it.');
      } else {
        try {
          activeFile = await setAudioInput(fileInput, result.audioBlob, modePicker?.value || root.dataset.mode);
          attachedSessionIds.add(result.session.sessionId);
          audioAttached = true;
        } catch (error) {
          showStatus(`${error.message} The saved recording is still available to download.`);
        }
      }
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      const previewBlob = activeFile || result.audioBlob;
      previewUrl = URL.createObjectURL(previewBlob);
      preview.src = previewUrl;
      preview.hidden = false;
      downloadButton.hidden = false;
      downloadButton.onclick = () => {
        const link = document.createElement('a');
        link.href = previewUrl;
        link.download = formatName(previewBlob.type || 'audio/webm', modePicker?.value || root.dataset.mode);
        link.click();
      };
      updateTranscriptOutput();
      if (result.audioBlob.size) {
        try {
          batchTranscript = await polishAudio(result.session.sessionId);
          updateTranscriptOutput();
          showStatus(`${audioAttached ? 'Audio attached.' : 'Audio is saved locally but not attached.'} Raw and clean transcripts are ready to review.`);
        } catch (error) {
          if (error.partialTranscript) {
            batchTranscript = error.partialTranscript;
            updateTranscriptOutput();
          }
          showStatus(`${audioAttached ? 'Audio is attached.' : 'Audio is saved locally but not attached.'} High-accuracy polishing failed: ${error.message} Your live transcript and saved audio are still available.`);
        }
      }
    } catch (error) {
      showStatus(error.message);
    } finally {
      finishButton.disabled = false;
    }
  });

  find(root, '[data-transcript-view="raw"]')?.addEventListener('click', () => {
    selectedOutput = rawOutput;
    transcript.value = rawOutput;
  });
  find(root, '[data-transcript-view="clean"]')?.addEventListener('click', () => {
    selectedOutput = cleanOutput;
    transcript.value = cleanOutput;
  });

  applyButton?.addEventListener('click', () => {
    if (!selectedOutput.trim()) {
      showStatus('There is no transcript to insert yet.');
      return;
    }
    try {
      const range = contiguousLiveRange(markers);
      if (range) {
        const replacement = selectedOutput.trim();
        const nextValue = `${target.value.slice(0, range.start)}${replacement}${target.value.slice(range.end)}`;
        if (target.maxLength > -1 && nextValue.length > target.maxLength) {
          throw new Error('The polished transcript is longer than the notes field allows.');
        }
        markers.splice(0, markers.length);
        target.dataset.dictationChanging = 'true';
        target.setRangeText(replacement, range.start, range.end, 'end');
        target.dispatchEvent(new Event('input', { bubbles: true }));
        target.dataset.dictationChanging = 'false';
        previousValue = target.value;
        showStatus('Polished transcript replaced the unchanged live dictation. Your other notes were kept.');
        return;
      }
      const insertion = insertAtSelection(target, selectedOutput);
      markers.push({ ...insertion, modified: false });
      previousValue = target.value;
      showStatus('Transcript inserted at your cursor. Existing notes were not overwritten.');
    } catch (error) {
      showStatus(error.message);
    }
  });

  structureButton?.addEventListener('click', async () => {
    const source = cleanOutput || rawOutput;
    if (!source.trim()) {
      showStatus('Record or transcribe audio before structuring it.');
      return;
    }
    structureButton.disabled = true;
    try {
      polishedOutput.value = await structureTranscript(endpoint, source, modePicker.value, root);
      showStatus('Structured output is ready to review.');
    } catch (error) {
      showStatus(`Structured extraction failed: ${error.message} The raw and clean transcript remain available.`);
    } finally {
      structureButton.disabled = false;
    }
  });

  find(root, '[data-dictation-insert-structured]')?.addEventListener('click', () => {
    if (!polishedOutput.value.trim()) return;
    try {
      const insertion = insertAtSelection(target, polishedOutput.value);
      markers.push({ ...insertion, modified: false });
      previousValue = target.value;
    } catch (error) {
      showStatus(error.message);
    }
  });

  discardButton?.addEventListener('click', async () => {
    const sessionId = engine.session?.sessionId;
    try {
      if (sessionId) await store.deleteSession(sessionId);
    } catch (error) {
      showStatus(`Could not remove the saved recording: ${error.message}`);
      return;
    }
    if (fileInput.files.length && activeFile && fileInput.files[0] === activeFile) fileInput.value = '';
    if (sessionId) attachedSessionIds.delete(sessionId);
    activeFile = undefined;
    audioAttached = false;
    preview.hidden = true;
    preview.removeAttribute('src');
    downloadButton.hidden = true;
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = '';
    batchTranscript = '';
    rawOutput = cleanOutput = selectedOutput = '';
    transcript.value = '';
    markers.splice(0, markers.length);
    stopMeter();
    engine = new DictationEngine({ environment, store, ...engineCallbacks });
    root.dataset.state = 'idle';
    startButton.hidden = false;
    discardButton.hidden = true;
    showStatus('Saved recording removed.');
  });

  document.addEventListener('focusin', event => {
    if (root.contains(event.target)) focusedRoot = root;
  });
  document.addEventListener('keydown', event => {
    if (
      event.code === 'Space' &&
      !event.repeat &&
      focusedRoot === root &&
      root.getClientRects().length &&
      !(event.target instanceof Element && event.target.matches('input, textarea, select, button, [contenteditable="true"]'))
    ) {
      event.preventDefault();
      spacePressed = true;
      if (engine.state === 'paused') {
        pauseAfterPermission = true;
        engine.resume().catch(error => showStatus(error.message));
      } else if (['idle', 'error'].includes(engine.state)) {
        pauseAfterPermission = true;
        startButton.click();
      }
      return;
    }
    if (!event.shiftKey || !(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'm') return;
    if (focusedRoot !== root || !root.getClientRects().length) return;
    event.preventDefault();
    if (engine.state === 'recording') engine.pause().catch(error => showStatus(error.message));
    else if (engine.state === 'paused') engine.resume().catch(error => showStatus(error.message));
    else if (engine.state === 'idle' || engine.state === 'error') startButton.click();
  });
  document.addEventListener('keyup', event => {
    if (event.code !== 'Space' || !spacePressed) return;
    event.preventDefault();
    spacePressed = false;
    if (engine.state === 'recording') {
      pauseAfterPermission = false;
      engine.pause().catch(error => showStatus(error.message));
    } else if (['requesting_permission', 'paused'].includes(engine.state)) {
      pauseAfterPermission = true;
    } else {
      pauseAfterPermission = false;
    }
  });
  window.addEventListener('blur', () => {
    if (!spacePressed) return;
    spacePressed = false;
    if (engine.state === 'recording') {
      pauseAfterPermission = false;
      engine.pause().catch(error => showStatus(error.message));
    } else if (['requesting_permission', 'paused'].includes(engine.state)) {
      pauseAfterPermission = true;
    }
  });

  const form = fileInput.form;
  form?.addEventListener('submit', event => {
    if (['recording', 'paused', 'processing', 'requesting_permission'].includes(engine.state)) {
      event.preventDefault();
      showStatus('Finish the recording and review its audio before sending your inquiry.');
      return;
    }
    if (linkedConsent?.checked && !consent.checked) mirrorConsent(linkedConsent, consent);
    const hasAudioAttachment = [...form.querySelectorAll('input[type="file"][accept^="audio/"]')]
      .some(input => input.files.length > 0);
    if (hasAudioAttachment && !consent.checked) {
      event.preventDefault();
      showStatus('Please agree to send the recording, or remove the audio attachment.');
      consent.focus();
      return;
    }
  });
  form?.addEventListener('submit', event => {
    if (event.defaultPrevented) return;
    for (const sessionId of attachedSessionIds) saveSubmittedSession(sessionId);
    try {
      sessionStorage.setItem(SUBMISSION_PENDING_KEY, '1');
    } catch (error) {
      throw new Error('The request could not record a safe local audio cleanup marker.');
    }
  });

  function mirrorConsent(source, destination) {
    if (!destination || syncingConsent) return;
    syncingConsent = true;
    destination.checked = source.checked;
    destination.dispatchEvent(new Event('change', { bubbles: true }));
    syncingConsent = false;
  }

  if (linkedConsent) {
    consent.addEventListener('change', () => mirrorConsent(consent, linkedConsent));
    linkedConsent.addEventListener('change', () => mirrorConsent(linkedConsent, consent));
  }

  async function showRecoverableSessions() {
    try {
      const sessions = (await store.listRecoverable())
        .filter(session => root.dataset.mode === 'project-brief'
          ? session.mode === 'project-brief'
          : session.mode !== 'project-brief');
      if (!sessions.length || !recovery) return;
      recovery.hidden = false;
      const list = find(recovery, '[data-recovery-list]');
      list.replaceChildren();
      for (const session of sessions) {
        const item = document.createElement('li');
        const label = document.createElement('p');
        label.textContent = `Recover unsaved ${formatDuration(session.durationMs)} voice session?`;
        const recoverButton = document.createElement('button');
        recoverButton.type = 'button';
        recoverButton.textContent = 'Recover session';
        recoverButton.addEventListener('click', async () => {
          try {
            const blob = await recoverAudio(store, session, environment);
            activeFile = await setAudioInput(fileInput, blob, session.mode);
            audioAttached = true;
            previewUrl = URL.createObjectURL(activeFile);
            preview.src = previewUrl;
            preview.hidden = false;
            if (session.rawTranscript) {
              const inserted = insertAtSelection(target, normalizeDomainTerms(session.rawTranscript));
              markers.push({ ...inserted, modified: false });
              previousValue = target.value;
              engine.rawTranscript = session.rawTranscript;
            }
            engine.session = session;
            attachedSessionIds.add(session.sessionId);
            downloadButton.hidden = false;
            downloadButton.onclick = () => {
              const link = document.createElement('a');
              link.href = previewUrl;
              link.download = formatName(blob.type || 'audio/webm', session.mode);
              link.click();
            };
            item.remove();
            const message = 'Recovered audio is attached to this inquiry. Continue your project brief, then review it before sending.';
            const recoveryStatus = find(recovery, '[data-recovery-status]');
            if (recoveryStatus) recoveryStatus.textContent = message;
            recovery.hidden = false;
            showStatus(message);
          } catch (error) {
            const message = `Recovery failed: ${error.message}`;
            const recoveryStatus = find(recovery, '[data-recovery-status]');
            if (recoveryStatus) recoveryStatus.textContent = message;
            showStatus(message);
          }
        });
        const discard = document.createElement('button');
        discard.type = 'button';
        discard.textContent = 'Discard saved session';
        discard.addEventListener('click', async () => {
          try {
            await store.deleteSession(session.sessionId);
            item.remove();
            if (!list.children.length && !find(recovery, '[data-recovery-status]')?.textContent) {
              recovery.hidden = true;
            }
          } catch (error) {
            const message = `Could not discard the saved session: ${error.message}`;
            const recoveryStatus = find(recovery, '[data-recovery-status]');
            if (recoveryStatus) recoveryStatus.textContent = message;
            showStatus(message);
          }
        });
        item.append(label, recoverButton, discard);
        list.append(item);
      }
    } catch (error) {
      showStatus(`Saved-session recovery is unavailable: ${error.message}`);
    }
  }

  refreshDevices().catch(error => showStatus(`Could not list microphone inputs: ${error.message}`));
  showRecoverableSessions();
  const durationTimer = setInterval(() => {
    if (durationLabel) durationLabel.textContent = `${formatDuration(engine.durationMs)} recorded`;
  }, 1000);
  const abandonForPageExit = () => {
    if (['recording', 'paused'].includes(engine.state)) void engine.abandonForRecovery();
  };
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') abandonForPageExit();
  });
  document.addEventListener('pagehide', () => {
    abandonForPageExit();
    stopMeter();
    clearInterval(durationTimer);
    if (previewUrl) URL.revokeObjectURL(previewUrl);
  }, { once: true });

  return engine;
}

export async function clearSubmittedDictationSessions() {
  if (!sessionStorage.getItem(SUBMISSION_PENDING_KEY)) return;
  if (!document.referrer) return;
  try {
    if (new URL(document.referrer).origin !== document.location.origin) return;
  } catch (error) {
    return;
  }
  const rawIds = localStorage.getItem(SUBMITTED_SESSIONS_KEY);
  if (!rawIds) return;
  let ids;
  try {
    ids = JSON.parse(rawIds);
  } catch (error) {
    localStorage.removeItem(SUBMITTED_SESSIONS_KEY);
    throw new Error('Could not read the completed recording list.');
  }
  if (!Array.isArray(ids) || ids.some(id => typeof id !== 'string' || !/^[0-9a-f-]{32,36}$/i.test(id))) {
    localStorage.removeItem(SUBMITTED_SESSIONS_KEY);
    throw new Error('The completed recording list is invalid.');
  }
  const store = new IndexedDbDictationStore();
  for (const id of ids) await store.deleteSession(id);
  localStorage.removeItem(SUBMITTED_SESSIONS_KEY);
  sessionStorage.removeItem(SUBMISSION_PENDING_KEY);
  await store.close();
}

export function initDictationPage() {
  const roots = document.querySelectorAll('[data-dictation-root]');
  return [...roots].map(root => initDictation(root)).filter(Boolean);
}

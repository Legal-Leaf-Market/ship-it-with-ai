const Recognition = window.SpeechRecognition ?? window.webkitSpeechRecognition;
let active;

for (const controls of document.querySelectorAll('[data-dictation]')) {
  if (!Recognition) continue;

  const field = document.getElementById(controls.dataset.dictation);
  const button = controls.querySelector('button');
  const status = controls.querySelector('[role="status"]');

  button.addEventListener('click', () => {
    if (active?.button === button) {
      active.stop();
      return;
    }
    if (active) {
      status.textContent = 'Finish the other dictation before starting here.';
      return;
    }

    const speech = new Recognition();
    const original = field.value;
    const separator = original && !/\s$/.test(original) ? '\n\n' : '';
    const available = field.maxLength < 0 ? Infinity : field.maxLength - original.length - separator.length;
    if (available <= 0) {
      status.textContent = 'Shorten the text before adding more.';
      return;
    }

    let finalText = '';
    let message = '';
    const stop = () => {
      if (button.disabled) return;
      button.disabled = true;
      status.textContent = 'Finishing dictation…';
      try { speech.stop(); } catch { speech.abort(); }
    };
    const finish = () => {
      field.value = finalText ? original + separator + finalText : original;
      field.readOnly = false;
      button.disabled = false;
      button.textContent = 'Start dictation';
      status.textContent = message || (finalText
        ? 'Review or edit the text. Start dictation again to add more.'
        : 'No speech was captured. Try again or type in the box.');
      active = undefined;
    };

    speech.lang = document.documentElement.lang || 'en-US';
    speech.continuous = true;
    speech.interimResults = true;
    speech.onresult = event => {
      const results = Array.from(event.results);
      const join = list => list.map(result => result[0].transcript.trim()).filter(Boolean).join(' ');
      finalText = join(results.filter(result => result.isFinal)).slice(0, available);
      field.value = original + separator + join(results).slice(0, available);
      if (finalText.length >= available) {
        message = 'This field is full. Review the text before continuing.';
        stop();
      }
    };
    speech.onerror = event => {
      message = event.error === 'not-allowed' || event.error === 'service-not-allowed'
        ? 'Microphone access is unavailable. You can type in the box.'
        : 'Dictation stopped. Review the captured text or try again.';
      status.textContent = message;
    };
    speech.onend = finish;

    try {
      speech.start();
      active = { button, stop };
      field.readOnly = true;
      button.textContent = 'Stop dictation';
      status.textContent = 'Listening…';
    } catch {
      message = 'Dictation could not start. You can type in the box.';
      finish();
    }
  });

  const form = field.form;
  form.addEventListener('submit', event => {
    if (active?.button !== button) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    active.stop();
  }, true);
  form.querySelector('#brief-back')?.addEventListener('click', () => {
    if (active?.button === button) active.stop();
  }, true);
  controls.hidden = false;
}
window.addEventListener('pagehide', () => active?.stop());

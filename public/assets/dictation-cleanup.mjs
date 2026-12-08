import { clearSubmittedDictationSessions } from './dictation-ui.mjs';

const status = document.querySelector('[data-dictation-cleanup-status]');
clearSubmittedDictationSessions().catch(error => {
  if (!status) return;
  status.hidden = false;
  status.textContent = `The request was sent, but local audio cleanup failed: ${error.message}`;
});

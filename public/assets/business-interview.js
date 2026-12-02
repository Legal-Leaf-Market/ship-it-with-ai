const questions = {
 operations: ["What does your business sell, and who buys it?", "Walk me through a normal day from opening to closing.", "What makes a job or order different in your industry?", "What would a new employee need to learn first?"],
 sales: ["How does a lead become an order, contract or invoice?", "When do customers pay deposits, balances or installments?", "What happens with refunds, discounts, cancellations or unpaid invoices?", "How do you know which customers or services are profitable?"],
 costs: ["How do you buy supplies, inventory or equipment?", "How do you pay employees, contractors or commissions?", "How do you track the cost of an individual job?", "What expenses are paid in advance or reimbursed later?"],
 books: ["How do transactions get into your accounting system today?", "Who categorizes transactions and reconciles the bank?", "Which reports do you rely on, and which numbers do you distrust?", "What happens at month-end and when your accountant needs records?"],
 controls: ["Who can request, approve and pay for purchases?", "What mistakes happen repeatedly, and how do you fix them?", "What documentation do you need to keep?", "What happens when an order, payment or record changes after approval?"],
 systems: ["Which software, spreadsheets and paper forms do you use?", "Where do you retype information or reconcile two systems?", "Which task takes the most time each week?", "What tools or processes must stay in place?"],
 goals: ["If you could fix one task tomorrow, what would it be?", "What should a good solution look like for your staff and customers?", "What would success look like in time saved or fewer mistakes?", "What would you want me to understand that I haven't asked?"]
};
const el = id => document.getElementById(id);
const topic = el("discovery-topic");

const consent = el("discovery-consent");
const file = el("discovery-audio");
const status = el("discovery-status");
const start = el("discovery-start"), stop = el("discovery-stop"), attach = el("discovery-attach"), remove = el("discovery-remove"), preview = el("discovery-preview");
function renderQuestions() {
 const list = document.createElement("ul");
 for (const question of questions[topic.value]) {
  const li = document.createElement("li");
  li.textContent = question;
  list.append(li);
 }
 el("discovery-questions").replaceChildren(list);
}
topic.addEventListener("change", renderQuestions);
renderQuestions();
function checkConsent() {
 file.setCustomValidity(file.files.length && !consent.checked ? "Please agree to send the audio, or remove the file." : "");
}
file.addEventListener("change", checkConsent);
consent.addEventListener("change", checkConsent);
let recorder, stream, clip, url, timeout;
let capturing = false;
function release() {
 clearTimeout(timeout);
 stream?.getTracks().forEach(track => track.stop());
 stream = undefined;
 capturing = false;
 start.disabled = false;
 stop.hidden = true;
}
function clearClip() {
 clip = undefined;
 if (url) URL.revokeObjectURL(url);
 url = undefined;
 preview.removeAttribute("src");
 preview.hidden = attach.hidden = remove.hidden = true;
}
function stopCapture() {
 if (recorder?.state === "recording") recorder.stop();
}
if (navigator.mediaDevices?.getUserMedia && globalThis.MediaRecorder && globalThis.DataTransfer) {
 el("discovery-audio-controls").hidden = false;
 start.addEventListener("click", async () => {
  if (!consent.checked) { status.textContent = "Please check the recording consent box first."; consent.focus(); return; }
  if (capturing) return;
  capturing = true; start.disabled = true;
  try {
   stream = await navigator.mediaDevices.getUserMedia({audio:true, video:false});
   const recordedTopic = topic.value;
   recorder = new MediaRecorder(stream, {audioBitsPerSecond: 32000});
   const chunks = [];
   let failed = false;
   recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
   recorder.onerror = () => { failed = true; stopCapture(); release(); status.textContent = "Recording failed. Try again or attach a file."; };
   recorder.onstop = () => {
    const type = recorder.mimeType.split(";")[0] || chunks[0]?.type.split(";")[0] || "audio/webm";
    release();
    if (failed || !chunks.length) return;
    clearClip();
    const extension = type.includes("mp4") ? "m4a" : type.includes("ogg") ? "ogg" : "webm";
    clip = new File(chunks, "business-discovery-"+recordedTopic+"."+extension, {type});
    url = URL.createObjectURL(clip); preview.src = url;
    preview.hidden = attach.hidden = remove.hidden = false;
    status.textContent = "Preview your answer. Choose Attach answer to send it with your inquiry.";
   };
   recorder.start();
   stop.hidden = false;
   status.textContent = "Recording. Speak freely. Recording stops after five minutes; you can also stop sooner.";
   timeout = setTimeout(stopCapture, 300000);
  } catch { release(); status.textContent = "Microphone unavailable. Write notes or attach an audio file instead."; }
 });
 stop.addEventListener("click", stopCapture);
 attach.addEventListener("click", () => {
  if (!clip || !consent.checked) return;
  const transfer = new DataTransfer(); transfer.items.add(clip); file.files = transfer.files;
  file.dispatchEvent(new Event("change", {bubbles:true}));
  attach.hidden = true; status.textContent = "Answer attached to your inquiry. The attachment size limit still applies.";
 });
 remove.addEventListener("click", () => { clearClip(); file.value = ""; file.dispatchEvent(new Event("change", {bubbles:true})); status.textContent = "Answer removed."; });
 window.addEventListener("pagehide", () => { stopCapture(); release(); });
}
file.closest("form").addEventListener("submit", event => {
 checkConsent();
 if (capturing) { event.preventDefault(); status.textContent = "Stop and review your recording before submitting."; return; }
 if (!file.checkValidity()) { event.preventDefault(); file.reportValidity(); }
});

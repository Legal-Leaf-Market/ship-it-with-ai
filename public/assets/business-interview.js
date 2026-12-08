import { initDictationPage } from './dictation-ui.mjs';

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
const consent = el("discovery-consent");
const file = el("discovery-audio");
const form = file.form;

function checkConsent() {
  file.setCustomValidity(file.files.length && !consent.checked
    ? "Please agree to send the audio, or remove the file."
    : "");
}

file.addEventListener("change", checkConsent);
consent.addEventListener("change", checkConsent);
form.addEventListener("submit", event => {
  checkConsent();
  if (!file.checkValidity()) {
    event.preventDefault();
    file.reportValidity();
  }
});

initDictationPage();

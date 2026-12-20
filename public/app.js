import { listen, speak, voicesFor } from './voice.js';

const $ = (id) => document.getElementById(id);
const form = $('agent-form');
let data;
let agent;        // the agent open in the editor
let unsaved = false;
let call = null;  // the call happening now

// ---------- Helpers ----------

// Text is always added as text, never as HTML, so nothing a caller says can run as code.
function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((c) => c != null));
  return node;
}

async function api(method, path, body) {
  let response;
  try {
    response = await fetch(`/api/${path}`, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: method === 'GET' || method === 'DELETE' ? undefined : JSON.stringify(body ?? {})
    });
  } catch {
    throw new Error('The app is not running. Open the start file again, then reload this page.');
  }
  const result = await response.json();
  if (!response.ok) throw new Error(result.error);
  return result;
}

let noticeTimer;
function notify(message, bad = false) {
  clearTimeout(noticeTimer);
  Object.assign($('notice'), { textContent: message, hidden: false, className: bad ? 'bad' : '' });
  noticeTimer = setTimeout(() => { $('notice').hidden = true; }, bad ? 9000 : 4000);
}

// Runs a button's work, blocks double clicks and shows any error.
async function run(button, work) {
  button.disabled = true;
  try { return await work(); } catch (error) { notify(error.message, true); } finally { button.disabled = false; }
}

const when = (iso) => new Date(iso).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
const clock = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
const turnNode = (who, text, extra = '') => el('div', { className: `turn ${who} ${extra}` },
  el('b', { textContent: who === 'agent' ? 'Agent' : 'Caller' }), text);

function tableOf(headings, rows) {
  return el('table', {},
    el('thead', {}, el('tr', {}, ...headings.map((h) => el('th', { textContent: h })))),
    el('tbody', {}, ...rows));
}

// ---------- Pages ----------

const PAGES = ['agents', 'customers', 'calls', 'leads', 'settings'];
function showPage() {
  const page = PAGES.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'agents';
  for (const name of PAGES) {
    $(name).hidden = name !== page;
    const tab = document.querySelector(`nav [data-page=${name}]`);
    if (name === page) tab.setAttribute('aria-current', 'page'); else tab.removeAttribute('aria-current');
  }
}
document.querySelector('nav').onclick = (event) => {
  if (event.target.dataset.page) location.hash = event.target.dataset.page;
};
window.addEventListener('hashchange', showPage);
window.addEventListener('beforeunload', (event) => { if (unsaved || call) event.preventDefault(); });

// ---------- Agent editor ----------

function drawAgentPicker() {
  $('agent-pick').replaceChildren(...data.agents.map((a) => new Option(`${a.name}, ${a.business}`, a.id)));
  if (!agent.id) $('agent-pick').append(new Option('New agent', ''));
  $('agent-pick').value = agent.id ?? '';
  $('agent-delete').hidden = !agent.id || data.agents.length < 2;
}

function drawVoices() {
  const language = form.language.value;
  const voices = voicesFor(language);
  const chosen = form.voice.value || agent.voice;
  form.voice.replaceChildren(new Option('Best available', ''), ...voices.map((v) => new Option(v.name, v.name)));
  form.voice.value = voices.some((v) => v.name === chosen) ? chosen : '';
  $('voice-hint').textContent = voices.length ? ''
    : `This browser has no ${data.languages[language]} voice. Microsoft Edge has the most Indian voices.`;
}

function addField(field = { name: '', question: '' }) {
  const row = el('div', { className: 'field' },
    el('input', { value: field.name, placeholder: 'Name, such as City', ariaLabel: 'Detail name', maxLength: 40 }),
    el('input', { value: field.question, placeholder: 'What to look for in the call', ariaLabel: 'What to look for', maxLength: 300 }),
    el('button', { type: 'button', className: 'plain danger', textContent: 'Remove', onclick: () => { row.remove(); changed(); } }));
  $('fields').append(row);
  return row;
}

function drawSign() {
  $('sign-business').textContent = form.business.value || 'Your business';
  $('sign-agent').textContent = `${form.name.value || 'Your agent'} answers`;
}

function openAgent(next) {
  agent = next;
  for (const key of ['name', 'business', 'language', 'welcome', 'prompt']) form[key].value = agent[key];
  form.voice.value = '';
  drawVoices();
  $('fields').replaceChildren();
  agent.fields.forEach(addField);
  unsaved = false;
  $('agent-state').textContent = '';
  drawAgentPicker();
  drawSign();
}

function changed() {
  unsaved = true;
  $('agent-state').textContent = 'Not saved yet';
  drawSign();
}

async function saveAgent() {
  const body = Object.fromEntries(['name', 'business', 'language', 'voice', 'welcome', 'prompt'].map((k) => [k, form[k].value]));
  body.fields = [...$('fields').children].map((row) => {
    const [name, question] = row.querySelectorAll('input');
    return { name: name.value, question: question.value };
  });
  const saved = agent.id ? await api('PUT', `agents/${agent.id}`, body) : await api('POST', 'agents', body);
  data.agents = agent.id ? data.agents.map((a) => (a.id === saved.id ? saved : a)) : [...data.agents, saved];
  agent = saved;
  unsaved = false;
  $('agent-state').textContent = 'Saved';
  drawAgentPicker();
}

const leaveOk = () => !unsaved || confirm('Leave without saving your changes to this agent?');

form.addEventListener('input', changed);
form.language.addEventListener('change', drawVoices);
form.onsubmit = (event) => { event.preventDefault(); run($('agent-save'), saveAgent); };
$('field-add').onclick = () => { addField().querySelector('input').focus(); changed(); };
$('agent-pick').onchange = () => {
  const next = data.agents.find((a) => a.id === $('agent-pick').value);
  if (next && leaveOk()) openAgent(next); else drawAgentPicker();
};
$('agent-new').onclick = () => {
  if (!leaveOk()) return;
  openAgent({
    name: '', business: '', language: 'en-IN', voice: '', fields: [],
    welcome: 'Namaste, thank you for calling. I am an AI assistant. How can I help you today?',
    prompt: `You are the AI phone assistant for [business name], which [what it does].

CALLER RECORD
Caller type: {{caller_type}}
First name: {{first_name}}

KNOWN CUSTOMER (caller type is KNOWN)
1. Use their first name and ask how you can help.

UNKNOWN CUSTOMER (caller type is UNKNOWN)
1. Ask for their name, then what they need.
2. If they are interested, ask if the team may call them back, and when.

COMPANY INFORMATION
- [services, prices, opening hours]

RULES
- Use only the information above. If you do not know, say so and offer a call back.
- Never ask for card numbers, OTPs, passwords or Aadhaar numbers.
- If asked, say clearly that you are an AI assistant.`
  });
  changed();
  form.name.focus();
};
$('agent-delete').onclick = () => run($('agent-delete'), async () => {
  if (!confirm(`Delete ${agent.name}? This cannot be undone.`)) return;
  await api('DELETE', `agents/${agent.id}`);
  data.agents = data.agents.filter((a) => a.id !== agent.id);
  openAgent(data.agents[0]);
  notify('Agent deleted.');
});
window.speechSynthesis?.addEventListener?.('voiceschanged', () => { if (agent) drawVoices(); });

// ---------- Test call ----------

function drawCallers() {
  $('caller-pick').replaceChildren(new Option('A new caller', ''),
    ...data.customers.map((c) => new Option(`${c.first_name || 'Customer'}, ${c.contact_number}`, c.contact_number)));
  $('caller-number').hidden = false;
}
$('caller-pick').onchange = () => { $('caller-number').hidden = Boolean($('caller-pick').value); };

function setState(state) {
  if (call) call.state = state;
  for (const lamp of $('lamps').children) {
    const on = lamp.dataset.state === state;
    lamp.classList.toggle('on', on);
    if (on) lamp.setAttribute('aria-current', 'step'); else lamp.removeAttribute('aria-current');
  }
  $('call-interrupt').hidden = state !== 'speaking';
}

function note(message = '', bad = false) {
  $('call-note').textContent = message;
  $('call-note').className = `hint ${bad ? 'bad' : ''}`;
}

function showTurn(node) {
  $('talk').querySelector('.partial')?.remove();
  if (node) $('talk').append(node);
  $('talk').scrollTop = $('talk').scrollHeight;
}

// Stops whatever is happening and returns a check that tells if this step is still the current one.
function nextStep() {
  const current = call;
  current.stopListening?.();
  current.speech?.stop();
  const step = ++current.step;
  return () => call === current && current.step === step;
}

async function say(text, ended) {
  const still = nextStep();
  showTurn(turnNode('agent', text));
  setState('speaking');
  call.speech = speak(text, call.agent.language, call.agent.voice);
  await call.speech.done;
  if (!still()) return;
  if (ended) endCall(); else hear();
}

function hear() {
  const still = nextStep();
  setState('listening');
  if (call.micOff) return;
  call.stopListening = listen(call.agent.language, {
    onPartial: (text) => { if (still()) showTurn(turnNode('caller', text, 'partial')); },
    onHeard: (text) => { if (still()) answer(text); },
    onProblem: (message) => { if (still()) { call.micOff = true; note(message, true); $('type-text').focus(); } }
  });
}

async function answer(text) {
  const still = nextStep();
  showTurn(turnNode('caller', text));
  setState('thinking');
  if (!call.micOff) note(call.label);
  try {
    const reply = await api('POST', `calls/${call.id}/message`, { text });
    if (still()) say(reply.text, reply.ended);
  } catch (error) {
    if (!still()) return;
    note(`${error.message} Then say it again.`, true);
    hear();
  }
}

$('call-start').onclick = () => run($('call-start'), async () => {
  if (unsaved || !agent.id) await saveAgent();
  if (!data.settings.hasKey) {
    location.hash = 'settings';
    throw new Error('Add your AI key first. It takes about two minutes.');
  }
  const phone = $('caller-pick').value || $('caller-phone').value;
  const started = await api('POST', 'calls', { agentId: agent.id, phone });
  call = { id: started.id, agent, step: 0, since: Date.now() };
  call.label = started.known ? `Known customer: ${started.name}` : 'Unknown customer: this number is not in the list';
  $('notice').hidden = true;
  $('talk').replaceChildren();
  note(call.label);
  callLayout(true);
  call.timer = setInterval(() => { $('call-time').textContent = clock(Math.floor((Date.now() - call.since) / 1000)); }, 500);
  say(started.welcome, false);
});

function callLayout(on) {
  for (const id of ['caller', 'call-start']) $(id).hidden = on;
  for (const id of ['type-form', 'call-end', 'call-time']) $(id).hidden = !on;
  $('call-time').textContent = '0:00';
  for (const field of form.querySelectorAll('button, select, input, textarea')) field.disabled = on;
}

async function endCall() {
  if (!call) return;
  nextStep();
  clearInterval(call.timer);
  const { id } = call;
  call = null;
  setState('');
  callLayout(false);
  $('call-start').disabled = true;
  note('Saving the call and writing the summary.');
  try {
    const result = await api('POST', `calls/${id}/end`);
    data.calls.unshift(result.call);
    if (result.lead) data.leads = (await api('GET', 'start')).leads;
    drawCalls();
    drawLeads();
    note(`${result.lead ? 'Saved as a new lead.' : 'Call saved.'} ${result.call.summary}`, Boolean(result.call.needsReview));
  } catch (error) {
    note(error.message, true);
  }
  $('call-start').disabled = false;
}
$('call-end').onclick = endCall;
$('call-interrupt').onclick = () => { if (call?.state === 'speaking') hear(); };
$('type-form').onsubmit = (event) => {
  event.preventDefault();
  const text = $('type-text').value.trim();
  if (!text || !call || call.state === 'thinking') return;
  $('type-text').value = '';
  answer(text);
};

// ---------- Customers, calls, leads ----------

function drawCustomers() {
  const columns = [...new Set(data.customers.flatMap(Object.keys))];
  $('customer-table').replaceChildren(tableOf(columns.map((c) => c.replaceAll('_', ' ').replace(/^./, (x) => x.toUpperCase())),
    data.customers.map((c) => el('tr', {}, ...columns.map((k) => el('td', { textContent: c[k] ?? '', className: k === 'contact_number' ? 'phone' : '' }))))));
  const names = ['caller_type', ...columns.filter((c) => c !== 'contact_number')];
  $('variables').replaceChildren(...names.flatMap((n) => [el('code', { textContent: `{{${n}}}` }), ' ']));
  drawCallers();
}
$('customer-file').onchange = async (event) => {
  const [file] = event.target.files;
  event.target.value = '';
  if (!file) return;
  try {
    const result = await api('POST', 'customers', { csv: await file.text() });
    data.customers = result.customers;
    drawCustomers();
    const skipped = result.skipped.length ? ` Skipped rows with a wrong number: ${result.skipped.join(', ')}.` : '';
    notify(`${result.customers.length} customers added.${skipped}`, Boolean(skipped));
  } catch (error) { notify(error.message, true); }
};

function drawCalls() {
  if (!data.calls.length) {
    $('call-list').replaceChildren(el('p', { className: 'empty', textContent: 'No calls yet. Open Agents and start a test call.' }));
    return;
  }
  $('call-list').replaceChildren(...data.calls.map((c) => {
    const facts = [['Phone', c.phone], ['Agent', c.agent], ['Reason', c.reason], ['Call back time', c.callBackTime], ...Object.entries(c.details)];
    return el('details', {},
      el('summary', {}, el('b', { textContent: c.name || 'Unknown name' }), `, ${c.customerType.toLowerCase()} customer, ${when(c.time)}, ${clock(c.seconds)}`,
        el('p', { textContent: c.summary })),
      el('dl', {}, ...facts.filter(([, v]) => v).flatMap(([k, v]) => [el('dt', { textContent: k }), el('dd', { textContent: v })])),
      el('div', { className: 'transcript' }, ...c.turns.map((t) => turnNode(t.who, t.text))));
  }));
}

function drawLeads() {
  if (!data.leads.length) {
    $('lead-table').replaceChildren(el('p', { className: 'empty', textContent: 'No leads yet. Start a test call as a new caller, ask for a service and agree to a call back.' }));
    return;
  }
  const extra = [...new Set(data.leads.flatMap((l) => Object.keys(l.details)))];
  $('lead-table').replaceChildren(tableOf(['Name', 'Phone', ...extra, 'Call back time', 'Called on', 'Status'], data.leads.map((lead) => {
    const status = el('select', { ariaLabel: `Status for ${lead.name || lead.phone}` }, ...data.leadStatuses.map((s) => new Option(s, s)));
    status.value = lead.status;
    status.onchange = () => run(status, async () => {
      try { lead.status = (await api('PUT', `leads/${lead.id}`, { status: status.value })).status; } finally { status.value = lead.status; }
    });
    return el('tr', {}, el('td', { textContent: lead.name || 'Not given' }), el('td', { textContent: lead.phone, className: 'phone' }),
      ...extra.map((k) => el('td', { textContent: lead.details[k] ?? '' })), el('td', { textContent: lead.callBackTime }),
      el('td', { textContent: when(lead.time), className: 'when' }), el('td', {}, status));
  })));
}

// ---------- Settings ----------

const settingsForm = $('settings-form');
const KEY_PAGES = { gemini: ['aistudio.google.com/apikey', 'https://aistudio.google.com/apikey'], groq: ['console.groq.com/keys', 'https://console.groq.com/keys'] };

function drawSettings() {
  settingsForm.provider.replaceChildren(...Object.entries(data.providers).map(([id, p]) => new Option(p.label, id)));
  settingsForm.provider.value = data.settings.provider;
  settingsForm.model.value = data.settings.model;
  drawKeyHelp();
}
function drawKeyHelp() {
  const id = settingsForm.provider.value;
  const saved = data.settings.hasKey && id === data.settings.provider;
  const [text, href] = KEY_PAGES[id];
  settingsForm.key.placeholder = saved ? 'A key is saved. Paste a new one to change it.' : 'Paste your key here';
  $('key-help').replaceChildren('Create a free key at ', el('a', { href, target: '_blank', rel: 'noopener', textContent: text }), '.');
}
settingsForm.provider.onchange = () => {
  settingsForm.model.value = data.providers[settingsForm.provider.value].model;
  drawKeyHelp();
};
settingsForm.onsubmit = (event) => {
  event.preventDefault();
  const button = settingsForm.querySelector('button');
  $('settings-state').textContent = 'Testing the key';
  run(button, async () => {
    try {
      data.settings = await api('PUT', 'settings', Object.fromEntries(new FormData(settingsForm)));
      settingsForm.key.value = '';
      drawKeyHelp();
      $('settings-state').textContent = 'The key works and is saved.';
    } catch (error) { $('settings-state').textContent = ''; throw error; }
  });
};

// ---------- Start ----------

try {
  data = await api('GET', 'start');
  form.language.replaceChildren(...Object.entries(data.languages).map(([id, label]) => new Option(label, id)));
  openAgent(data.agents[0]);
  drawCustomers();
  drawCalls();
  drawLeads();
  drawSettings();
  showPage();
} catch (error) { notify(error.message, true); }

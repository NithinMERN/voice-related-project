// Runs the whole app against a pretend AI service. Start with: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server.js';
import { customersFromCsv, normalisePhone } from '../lib/customers.js';

const listen = (server) => new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));

let aiStatus = 200;
let aiReply = () => 'OK';
const requests = [];
const ai = http.createServer(async (req, res) => {
  let text = '';
  for await (const chunk of req) text += chunk;
  const body = JSON.parse(text);
  requests.push({ body, auth: req.headers.authorization });
  res.writeHead(aiStatus, { 'Content-Type': 'application/json' });
  res.end(aiStatus === 200 ? JSON.stringify({ choices: [{ message: { content: aiReply(body) } }] }) : '{"error":"no"}');
});
const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'nithin-voice-'));
const app = createApp({ dataFolder: folder, llmUrl: `http://127.0.0.1:${await listen(ai)}/` });
const port = await listen(app);
const api = async (method, url, body) => {
  const response = await fetch(`http://127.0.0.1:${port}/api/${url}`, {
    method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body)
  });
  return { status: response.status, ...(await response.json()) };
};
test.after(() => { ai.close(); app.close(); fs.rmSync(folder, { recursive: true }); });

const reading = (lead) => () => `\`\`\`json\n${JSON.stringify({ summary: 'Wants a website.', customer_name: 'Kiran', reason: 'New website', call_back_time: '5 PM', lead, Service: 'Website', Need: '=1+1' })}\n\`\`\``;

test('phone numbers', () => {
  assert.equal(normalisePhone('98765 43210'), '+919876543210');
  assert.equal(normalisePhone('09876543210'), '+919876543210');
  assert.equal(normalisePhone('+91 98765-43210'), '+919876543210');
  assert.equal(normalisePhone('9.1E+11'), '');
  assert.equal(normalisePhone('123'), '');
});

test('customer file', () => {
  const { customers, skipped } = customersFromCsv('\uFEFFcontact_number,First Name\r\n+919876543210,"Rao, A ""Anu"""\r\nbad,X\r\n');
  assert.deepEqual(customers, [{ contact_number: '+919876543210', first_name: 'Rao, A "Anu"' }]);
  assert.deepEqual(skipped, [3]);
  assert.throws(() => customersFromCsv('name\nA'), /contact_number/);
});

test('a call needs a working key, and the key never goes back to the browser', async () => {
  const { agents } = await api('GET', 'start');
  const call = await api('POST', 'calls', { agentId: agents[0].id, phone: '+910000009999' });
  assert.match(call.error, /AI key/);
  aiStatus = 401;
  assert.match((await api('PUT', 'settings', { provider: 'gemini', key: 'wrong' })).error, /not accepted/);
  aiStatus = 200;
  await api('PUT', 'settings', { provider: 'gemini', key: 'secret-key' });
  const start = await api('GET', 'start');
  assert.equal(start.settings.hasKey, true);
  assert.ok(!JSON.stringify(start).includes('secret-key'));
  assert.equal(requests.at(-1).auth, 'Bearer secret-key');
});

async function talk(phone, lead) {
  const { agents } = await api('GET', 'start');
  const call = await api('POST', 'calls', { agentId: agents[0].id, phone });
  aiReply = () => '**Sure**, goodbye. [END CALL]';
  const reply = await api('POST', `calls/${call.id}/message`, { text: 'Hello' });
  const system = requests.at(-1).body.messages[0].content;
  aiReply = reading(lead);
  return { call, reply, system, end: await api('POST', `calls/${call.id}/end`, {}) };
}

test('E1: a known customer is recognised and never becomes a lead', async () => {
  const { call, system, end } = await talk('+910000000001', 'Yes');
  assert.equal(call.known, true);
  assert.match(system, /First name: Harsha/);
  assert.equal(end.call.customerType, 'Known');
  assert.equal(end.lead, false);
});

test('E2: an unknown customer is logged without a lead', async () => {
  const { system, reply, end } = await talk('+910000009999', 'No');
  assert.match(system, /First name: \n/);
  assert.match(system, /Caller type: UNKNOWN/);
  assert.match(system, /professional, courteous, confident tone/);
  assert.match(system, /Speak in third person/);
  assert.ok(!system.includes('{{'));
  assert.deepEqual([reply.text, reply.ended], ['Sure, goodbye.', true]);
  assert.equal(end.lead, false);
});

test('E3: an interested new caller becomes a lead', async () => {
  const { call, end } = await talk('+910000009999', 'Yes');
  assert.equal(end.lead, true);
  const { leads } = await api('GET', 'start');
  assert.equal(leads.length, 1);
  assert.deepEqual([leads[0].name, leads[0].details.Service, leads[0].callBackTime], ['Kiran', 'Website', '5 PM']);
  assert.equal((await api('PUT', `leads/${call.id}`, { status: 'Called' })).status, 'Called');
  assert.equal((await api('POST', `calls/${call.id}/end`, {})).error, 'This call has ended.');
});

test('a call is kept when the AI cannot read it', async () => {
  const { agents } = await api('GET', 'start');
  const call = await api('POST', 'calls', { agentId: agents[0].id, phone: '+910000009999' });
  aiReply = () => 'Hi';
  await api('POST', `calls/${call.id}/message`, { text: 'Hello' });
  aiReply = () => 'not json';
  const end = await api('POST', `calls/${call.id}/end`, {});
  assert.equal(end.call.needsReview, true);
  assert.equal(end.call.turns.length, 3);
});

test('only this computer can use the app, and private files stay private', async () => {
  const status = (options) => new Promise((resolve) => http.get({ port, host: '127.0.0.1', ...options }, (r) => { r.resume(); resolve(r.statusCode); }));
  assert.equal(await status({ path: '/', headers: { Host: 'evil.example' } }), 403);
  assert.equal(await status({ path: '/..%2fdata%2fsettings.json' }), 404);
  assert.equal(await status({ path: '/../server.js' }), 404);
  assert.equal(await status({ path: '/' }), 200);
});

test('Nithin Business portfolio page and styles are served', async () => {
  const page = await fetch(`http://127.0.0.1:${port}/portfolio.html`);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /Nithin Business/);
  const styles = await fetch(`http://127.0.0.1:${port}/portfolio.css`);
  assert.equal(styles.status, 200);
  assert.match(styles.headers.get('content-type'), /text\/css/);
});

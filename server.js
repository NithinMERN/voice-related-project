// Nithin Voice: the web server. Start it with "node server.js".
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { exec } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createStore } from './lib/store.js';
import { customersFromCsv, normalisePhone } from './lib/customers.js';
import { PROVIDERS, LlmError, chat } from './lib/llm.js';
import { LANGUAGES, callerValues, fillVariables, nextReply, readCall, systemPrompt } from './lib/agent.js';
import { sampleAgent, sampleCustomers } from './lib/samples.js';
import { makeXlsx } from './lib/xlsx.js';

const root = path.dirname(fileURLToPath(import.meta.url));
const LEAD_STATUSES = ['New', 'Called', 'Won', 'Lost'];
const FILE_TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml' };

class UserError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

export function createApp({ dataFolder = path.join(root, 'data'), llmUrl = '' } = {}) {
  const store = createStore(dataFolder);
  const live = new Map(); // calls happening right now

  if (!store.read('agents')) store.write('agents', [{ id: randomUUID(), ...sampleAgent }]);
  if (!store.read('customers')) store.write('customers', sampleCustomers);

  const settings = () => ({ provider: 'gemini', model: PROVIDERS.gemini.model, key: '', ...store.read('settings', {}), url: llmUrl });
  const publicSettings = () => {
    const { provider, model, key } = settings();
    return { provider, model, hasKey: Boolean(key) }; // the key itself never goes to the browser
  };
  const find = (list, id, what) => {
    const item = list.find((x) => x.id === id);
    if (!item) throw new UserError(`${what} not found.`, 404);
    return item;
  };

  function checkAgent(body) {
    const text = (key, label, max, required = true) => {
      const value = String(body[key] ?? '').trim();
      if (required && !value) throw new UserError(`${label} is empty.`);
      if (value.length > max) throw new UserError(`${label} is too long.`);
      return value;
    };
    if (!LANGUAGES[body.language]) throw new UserError('Choose a language.');
    const fields = (Array.isArray(body.fields) ? body.fields : [])
      .map((f) => ({ name: String(f.name ?? '').trim().slice(0, 40), question: String(f.question ?? '').trim().slice(0, 300) }))
      .filter((f) => f.name);
    return {
      name: text('name', 'Agent name', 60),
      business: text('business', 'Business name', 80),
      welcome: text('welcome', 'Welcome message', 500),
      prompt: text('prompt', 'Instructions', 20000),
      voice: text('voice', 'Voice', 200, false),
      language: body.language,
      fields
    };
  }

  const routes = {
    'GET /api/start': () => ({
      agents: store.read('agents'),
      customers: store.read('customers'),
      calls: store.read('calls', []),
      leads: store.read('leads', []),
      settings: publicSettings(),
      languages: LANGUAGES,
      providers: Object.fromEntries(Object.entries(PROVIDERS).map(([id, p]) => [id, { label: p.label, model: p.model }])),
      leadStatuses: LEAD_STATUSES
    }),

    'POST /api/agents': ({ body }) => {
      const agent = { id: randomUUID(), ...checkAgent(body) };
      store.write('agents', [...store.read('agents'), agent]);
      return agent;
    },
    'PUT /api/agents/:id': ({ id, body }) => {
      const agents = store.read('agents');
      const agent = Object.assign(find(agents, id, 'Agent'), checkAgent(body));
      store.write('agents', agents);
      return agent;
    },
    'DELETE /api/agents/:id': ({ id }) => {
      const agents = store.read('agents');
      find(agents, id, 'Agent');
      if (agents.length === 1) throw new UserError('Keep at least one agent.');
      store.write('agents', agents.filter((a) => a.id !== id));
      return {};
    },

    'POST /api/customers': ({ body }) => {
      let result;
      try {
        result = customersFromCsv(String(body.csv ?? ''));
      } catch (error) {
        throw new UserError(error.message);
      }
      if (!result.customers.length) {
        throw new UserError('No customers were added. Check that contact_number has full numbers, such as +919876543210.');
      }
      store.write('customers', result.customers);
      return result;
    },

    'POST /api/calls': ({ body }) => {
      const agent = find(store.read('agents'), body.agentId, 'Agent');
      const phone = normalisePhone(body.phone);
      if (!phone) throw new UserError('Enter a full phone number, such as +919876543210.');
      if (!settings().key) throw new UserError('Add your AI key in Settings before you start a call.');
      const customer = store.read('customers').find((c) => c.contact_number === phone);
      const welcome = fillVariables(agent.welcome, callerValues(phone, customer));
      const call = {
        id: randomUUID(), agent, phone, customer, startedAt: Date.now(),
        system: systemPrompt(agent, phone, customer),
        turns: [{ who: 'agent', text: welcome }]
      };
      for (const [id, old] of live) if (Date.now() - old.startedAt > 3600e3) live.delete(id);
      live.set(call.id, call);
      return { id: call.id, welcome, known: Boolean(customer), name: customer?.first_name ?? '' };
    },

    'POST /api/calls/:id/message': async ({ id, body }) => {
      const call = live.get(id);
      if (!call) throw new UserError('This call has ended.', 404);
      const text = String(body.text ?? '').trim().slice(0, 2000);
      if (!text) throw new UserError('Nothing was said.');
      const turns = [...call.turns, { who: 'caller', text }];
      const reply = await nextReply(settings(), { ...call, turns });
      call.turns = [...turns, { who: 'agent', text: reply.text }];
      return reply;
    },

    'POST /api/calls/:id/end': async ({ id }) => {
      const call = live.get(id);
      if (!call) throw new UserError('This call has ended.', 404);
      live.delete(id);
      const record = {
        id, time: new Date(call.startedAt).toISOString(), agent: call.agent.name, phone: call.phone,
        customerType: call.customer ? 'Known' : 'New', name: call.customer?.first_name ?? '',
        seconds: Math.round((Date.now() - call.startedAt) / 1000),
        reason: '', summary: '', callBackTime: '', details: {}, turns: call.turns
      };
      let lead = false;
      if (!call.turns.some((t) => t.who === 'caller')) {
        record.summary = 'The caller did not say anything.';
      } else {
        try {
          const found = await readCall(settings(), call.agent, call);
          Object.assign(record, {
            summary: found.summary, reason: found.reason, callBackTime: found.callBackTime,
            details: found.details, name: record.name || found.name
          });
          lead = found.lead && !call.customer;
        } catch (error) {
          console.error('Could not read the call:', error.message);
          record.summary = 'The call was saved, but the AI could not write a summary. Read the transcript.';
          record.needsReview = true;
        }
      }
      store.write('calls', [record, ...store.read('calls', [])]);
      if (lead) {
        const { time, phone, name, callBackTime, details } = record;
        store.write('leads', [{ id, time, phone, name, callBackTime, details, status: 'New' }, ...store.read('leads', [])]);
      }
      return { call: record, lead };
    },

    'PUT /api/leads/:id': ({ id, body }) => {
      if (!LEAD_STATUSES.includes(body.status)) throw new UserError('Choose a status from the list.');
      const leads = store.read('leads', []);
      const lead = find(leads, id, 'Lead');
      lead.status = body.status;
      store.write('leads', leads);
      return lead;
    },

    'PUT /api/settings': async ({ body }) => {
      const provider = PROVIDERS[body.provider] ? body.provider : 'gemini';
      const current = settings();
      const typed = String(body.key ?? '').trim();
      const next = {
        provider,
        model: String(body.model ?? '').trim() || PROVIDERS[provider].model,
        key: typed || (provider === current.provider ? current.key : '')
      };
      // Try the key before saving it, so mistakes show up here and not during a call.
      await chat({ ...next, url: llmUrl }, [{ role: 'user', content: 'Reply with the word OK.' }], 200);
      store.write('settings', next);
      return publicSettings();
    }
  };

  const downloads = {
    '/download/leads.xlsx': () => {
      const leads = store.read('leads', []);
      const extra = [...new Set(leads.flatMap((l) => Object.keys(l.details)))];
      return makeXlsx('Leads', [
        ['Date and time', 'Name', 'Phone', ...extra, 'Call back time', 'Status'],
        ...leads.map((l) => [localTime(l.time), l.name, l.phone, ...extra.map((k) => l.details[k]), l.callBackTime, l.status])
      ]);
    },
    '/download/calls.xlsx': () => makeXlsx('Calls', [
      ['Date and time', 'Agent', 'Name', 'Phone', 'Customer type', 'Reason', 'Summary', 'Seconds', 'Transcript'],
      ...store.read('calls', []).map((c) => [localTime(c.time), c.agent, c.name, c.phone, c.customerType, c.reason, c.summary,
        c.seconds, c.turns.map((t) => `${t.who === 'agent' ? 'Agent' : 'Caller'}: ${t.text}`).join('\n')])
    ])
  };

  return http.createServer(async (req, res) => {
    const send = (status, body, type = 'application/json', extra = {}) => {
      res.writeHead(status, { 'Content-Type': `${type}; charset=utf-8`, 'Cache-Control': 'no-store', ...extra });
      res.end(body);
    };
    try {
      // Only this computer may use the app.
      const host = (req.headers.host ?? '').replace(/:\d+$/, '');
      if (host !== 'localhost' && host !== '127.0.0.1') return send(403, '{"error":"Open the app at localhost."}');
      const { pathname } = new URL(req.url, 'http://localhost');

      if (pathname.startsWith('/api/')) {
        const [, , group, id, action] = pathname.split('/');
        const key = `${req.method} /api/${group}${id ? '/:id' : ''}${action ? `/${action}` : ''}`;
        const handler = Object.hasOwn(routes, key) && routes[key];
        if (!handler) throw new UserError('Not found.', 404);
        const body = req.method === 'POST' || req.method === 'PUT' ? await readJson(req) : {};
        return send(200, JSON.stringify(await handler({ id, body })));
      }
      if (Object.hasOwn(downloads, pathname)) {
        return send(200, downloads[pathname](), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          { 'Content-Disposition': `attachment; filename="${path.basename(pathname)}"` });
      }
      const folder = path.join(root, 'public');
      const file = path.join(folder, pathname === '/' ? 'index.html' : decodeURIComponent(pathname));
      if (!file.startsWith(folder + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return send(404, 'Not found', 'text/plain');
      send(200, fs.readFileSync(file), FILE_TYPES[path.extname(file)] ?? 'application/octet-stream');
    } catch (error) {
      const expected = error instanceof UserError || error instanceof LlmError;
      if (!expected) console.error(error);
      send(error.status ?? (error instanceof LlmError ? 502 : 500),
        JSON.stringify({ error: expected ? error.message : 'Something went wrong. The terminal window shows the details.' }));
    }
  });
}

const localTime = (iso) => new Date(iso).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' });

async function readJson(req) {
  if (!(req.headers['content-type'] ?? '').startsWith('application/json')) throw new UserError('Send JSON.', 415);
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 2e6) throw new UserError('That file is too big. The limit is 2 MB.', 413);
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
  } catch {
    throw new UserError('The request was not valid JSON.');
  }
}

function start(port) {
  const server = createApp();
  server.on('error', (error) => {
    if (error.code === 'EADDRINUSE' && port < 3010) return start(port + 1);
    console.error(error.message);
    process.exit(1);
  });
  server.listen(port, '127.0.0.1', () => {
    const url = `http://localhost:${port}`;
    console.log(`\n  Nithin Voice is running at ${url}\n  Keep this window open. Press Ctrl + C to stop.\n`);
    if (process.platform === 'win32') exec(`start msedge ${url}`, (error) => { if (error) exec(`start ${url}`); });
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) start(3000);

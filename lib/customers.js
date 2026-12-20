// Reads the customer list (the CRM part of the project) from CSV text.

export function normalisePhone(value) {
  const text = String(value ?? '').trim();
  if (/e\+?\d/i.test(text)) return ''; // Excel turned the number into 9.1E+11
  const digits = text.replace(/\D/g, '');
  let phone = `+${digits}`;
  if (!text.startsWith('+')) {
    if (digits.length === 10) phone = `+91${digits}`;
    else if (digits.length === 11 && digits.startsWith('0')) phone = `+91${digits.slice(1)}`;
  }
  return /^\+\d{8,15}$/.test(phone) ? phone : '';
}

export function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  const source = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    if (quoted) {
      if (c === '"' && source[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else if (c !== '\r') cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim()));
}

export function customersFromCsv(text) {
  const [header, ...rows] = parseCsv(text);
  if (!header) throw new Error('The file is empty.');
  const columns = header.map((name) => name.trim().toLowerCase().replace(/\s+/g, '_'));
  if (!columns.includes('contact_number')) {
    throw new Error('The first row needs a column named contact_number.');
  }
  const skipped = [];
  const byPhone = new Map();
  rows.forEach((cells, index) => {
    const entry = {};
    columns.forEach((name, i) => { if (name) entry[name] = (cells[i] ?? '').trim(); });
    const phone = normalisePhone(entry.contact_number);
    if (!phone) skipped.push(index + 2);
    else byPhone.set(phone, { ...entry, contact_number: phone });
  });
  return { customers: [...byPhone.values()], skipped };
}

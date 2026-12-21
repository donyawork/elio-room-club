// Reads a DrKlinik export (CSV or Excel) and maps its columns to the API's row format.
// Column names are matched loosely, so small differences in the export do not break the import.
import { LIB } from '../config.js';

const fold = (s) => String(s ?? '').toLocaleLowerCase('tr').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ı/g, 'i').replace(/[^a-z0-9]+/g, ' ').trim();

export const KINDS = {
  payments: {
    label: 'Ödemeler (adisyon)',
    fields: {
      date: ['tarih', 'date', 'islem tarihi', 'adisyon tarihi', 'odeme tarihi'],
      phone: ['telefon', 'tel', 'gsm', 'cep', 'cep telefonu', 'phone', 'musteri telefonu'],
      service: ['hizmet', 'hizmet adi', 'islem', 'service', 'aciklama', 'urun hizmet'],
      amount: ['tutar', 'toplam', 'amount', 'fiyat', 'odenen', 'net tutar', 'toplam tutar'],
      ref: ['adisyon no', 'fis no', 'no', 'ref', 'adisyon'],
      kind: ['tur', 'islem turu', 'islem tipi', 'tip', 'type', 'hareket', 'hareket turu'],
    },
    required: ['date', 'phone', 'amount'],
  },
  appointments: {
    label: 'Randevular',
    fields: {
      date: ['tarih', 'randevu tarihi', 'date'], time: ['saat', 'time', 'baslangic', 'randevu saati'],
      phone: ['telefon', 'tel', 'gsm', 'cep', 'cep telefonu', 'phone'],
      service: ['hizmet', 'islem', 'service', 'hizmet adi'], staff: ['personel', 'uzman', 'calisan', 'staff'], status: ['durum', 'status'],
    },
    required: ['date', 'phone'],
  },
  customers: {
    label: 'Müşteri listesi',
    fields: {
      name: ['ad soyad', 'adi soyadi', 'musteri', 'musteri adi', 'isim', 'ad', 'name'],
      phone: ['telefon', 'tel', 'gsm', 'cep', 'cep telefonu', 'phone'],
      birthday: ['dogum tarihi', 'dogum gunu', 'birthday'],
    },
    required: ['name', 'phone'],
  },
};

// ---- parsing ----------------------------------------------------------------
function parseCsv(text) {
  const first = text.split(/\r?\n/, 1)[0];
  const delim = [';', '\t', ','].map((d) => [d, first.split(d).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c; continue; }
    if (c === '"') q = true;
    else if (c === delim) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((x) => String(x).trim() !== ''));
}

export async function readFile(file) {
  if (/\.(xlsx|xls)$/i.test(file.name)) {
    const XLSX = await import(LIB.xlsx);
    const wb = XLSX.read(await file.arrayBuffer(), { cellDates: true });
    const ws = wb.Sheets[wb.SheetNames[0]];
    return XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '' });
  }
  let text = await file.text();
  if (text.includes('�')) text = new TextDecoder('windows-1254').decode(await file.arrayBuffer()); // Turkish Excel CSV
  return parseCsv(text.replace(/^﻿/, ''));
}
export const readText = (text) => parseCsv(text.replace(/^﻿/, ''));

// ---- value normalisation ----------------------------------------------------
const pad = (n) => String(n).padStart(2, '0');
export function toISODate(v) {
  if (v instanceof Date && !isNaN(v)) return `${v.getFullYear()}-${pad(v.getMonth() + 1)}-${pad(v.getDate())}`;
  if (typeof v === 'number' && v > 20000 && v < 80000) { const d = new Date(Math.round((v - 25569) * 864e5)); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`; }
  const s = String(v ?? '').trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/); if (m) return `${m[1]}-${pad(m[2])}-${pad(m[3])}`;
  m = s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})/); if (m) return `${m[3]}-${pad(m[2])}-${pad(m[1])}`;
  return null;
}
export function toTime(v) {
  if (v instanceof Date && !isNaN(v)) return `${pad(v.getHours())}:${pad(v.getMinutes())}`;
  if (typeof v === 'number' && v >= 0 && v < 1) { const mins = Math.round(v * 1440); return `${pad(Math.floor(mins / 60))}:${pad(mins % 60)}`; }
  const m = String(v ?? '').match(/(\d{1,2})[:.](\d{2})/); return m ? `${pad(m[1])}:${m[2]}` : null;
}
export function toAmount(v) {
  if (typeof v === 'number') return v;
  let s = String(v ?? '').replace(/[^\d.,-]/g, '');
  if (!s) return null;
  const lc = s.lastIndexOf(','), ld = s.lastIndexOf('.');
  if (lc > -1 && ld > -1) s = lc > ld ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  else if (lc > -1) s = /,\d{1,2}$/.test(s) ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  else if (ld > -1 && /\.\d{3}$/.test(s) && (s.match(/\./g) || []).length >= 1 && !/\.\d{1,2}$/.test(s)) s = s.replace(/\./g, '');
  const n = Number(s); return Number.isFinite(n) ? n : null;
}
const statusOf = (v) => { const s = fold(v); if (!s) return 'booked'; if (/iptal|cancel/.test(s)) return 'cancelled'; if (/gelmedi|no show/.test(s)) return 'no_show'; if (/tamam|geldi|done|bitti/.test(s)) return 'done'; return 'booked'; };

// Detect which column holds which field; returns {map, header, missing}
export function mapColumns(kind, table) {
  const spec = KINDS[kind];
  const headerIdx = table.findIndex((r) => r.filter((c) => String(c).trim()).length >= spec.required.length);
  const header = (table[headerIdx] || []).map(fold);
  const map = {};
  for (const [field, names] of Object.entries(spec.fields)) {
    let i = header.findIndex((h) => names.includes(h));
    if (i < 0) i = header.findIndex((h) => names.some((n) => n.length > 3 && h.includes(n)));
    if (i >= 0 && !Object.values(map).includes(i)) map[field] = i;
  }
  return { map, headerIdx, header: table[headerIdx] || [], missing: spec.required.filter((f) => map[f] === undefined) };
}

export function toRows(kind, table, { map, headerIdx }) {
  const out = [];
  for (const r of table.slice(headerIdx + 1)) {
    const g = (f) => (map[f] === undefined ? '' : r[map[f]]);
    if (kind === 'payments') {
      // a refund (iade) row lowers the total: its amount is made negative
      let amount = toAmount(g('amount'));
      if (amount != null && /iade|refund/.test(fold(g('kind')) + ' ' + fold(g('service')))) amount = -Math.abs(amount);
      out.push({ date: toISODate(g('date')), phone: String(g('phone')), service: String(g('service') ?? '').trim(), amount, ref: String(g('ref') ?? '').trim() || undefined });
    }
    else if (kind === 'appointments') {
      const d = toISODate(g('date')), tm = toTime(g('time')) || toTime(g('date')) || '00:00';
      out.push({ datetime: d ? `${d}T${tm}` : null, phone: String(g('phone')), service: String(g('service') ?? '').trim(), staff: String(g('staff') ?? '').trim(), status: statusOf(g('status')) });
    } else out.push({ name: String(g('name') ?? '').trim(), phone: String(g('phone')), birthday: toISODate(g('birthday')) || undefined });
  }
  return out;
}

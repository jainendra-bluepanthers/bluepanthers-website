// Customer portal data (/customer/): a small, separate extract of the tracker rows.
//
// ALLOW-LIST. Every value the customer can see is built here, field by field. Nothing is copied
// from the team's data as a whole, and free text (notes, next actions, remarks, contacts, due
// dates, concerns) is never read. Certifications, capacities, prices and supplier types are picked
// out of their cells by pattern, so a remark typed into one of those cells does not get through.
// checkCustomer() runs before anything is written and stops the publish if a field is not listed.
//
// Two optional tracker columns give control by hand (both can be missing):
//   "Customer note"  one line written for the customer, shown as typed
//   "Customer view"  "Hide" keeps that row out of the customer portal
//
// The repository is public: keep this file generic (no names, prices or specs).

const CONTACT = /@|https?:|www\.|\+?\d[\d\s()-]{8,}\d/i;
const text = (v, n) => { const s = String(v ?? '').replace(/\s+/g, ' ').trim(); return !s || CONTACT.test(s) ? '' : s.slice(0, n); };
const pick = (s, list) => list.filter(([re]) => re.test(s)).map(([, name]) => name);
/** Drops the parts of a cell that say a certificate is missing, pending or still to be checked. */
const stated = s => String(s || '').split(/[;,]/).filter(x => !/\b(no|not|without|expired|pending|applied|ask|confirm|unknown)\b/i.test(x)).join('; ');

// ---------------------------------------------------------------- picked fields
const CERTS = [
  [/fssc\s*22000/i, 'FSSC 22000'], [/\bbrc/i, 'BRCGS'], [/iso\s*22000/i, 'ISO 22000'], [/haccp/i, 'HACCP'],
  [/who[\s-]*gmp/i, 'WHO GMP'], [/nsf\s*c?gmp/i, 'NSF cGMP'], [/(?<!who[\s-]*)(?<!nsf\s*c?)\bgmp\b/i, 'GMP'],
  [/fssai/i, 'FSSAI'], [/us\s*fda[^;,]*regist/i, 'US FDA registered'], [/us\s*fda[^;,]*inspect/i, 'US FDA inspected'],
  [/kosher/i, 'Kosher'], [/halal/i, 'Halal'], [/usda|\bnop\b/i, 'USDA Organic'], [/npop/i, 'NPOP Organic'], [/eu organic/i, 'EU Organic'],
  [/non-?gmo/i, 'Non-GMO'],
];
const TYPES = [
  [/farmer producer/i, 'Farmer producer company'], [/manufacturer/i, 'Manufacturer'], [/processor/i, 'Processor'],
  [/export/i, 'Exporter'], [/import/i, 'Importer'], [/trader|wholesal/i, 'Trader'], [/bag maker/i, 'Bag maker'], [/suppl/i, 'Supplier'],
];
/** "Dryer 800 kg/h ...; pilot 10 L/h" -> ["800 kg/h", "10 L/h"]: rates only, no wording. */
const capacity = s => [...new Set([...String(s || '').matchAll(/(\d[\d,.]*)(?:\s*(?:-|–|to|and)\s*(\d[\d,.]*))?\s*(kg|L)\/h/gi)]
  .map(m => `${m[1]}${m[2] ? `–${m[2]}` : ''} ${/l/i.test(m[3]) ? 'L' : 'kg'}/h`))].slice(0, 5);
/** First part of the location, without bracketed remarks. */
const place = s => text(String(s || '').replace(/\([^)]*\)/g, '').split(';')[0].replace(/\s+,/g, ','), 80);

const N = '\\d{1,3}(?:,\\d{2,3})+(?:\\.\\d+)?|\\d+(?:\\.\\d+)?';
const GRADE = /\d{2,3}(?:\.\d+)?%|\d+ mesh|z black|double sortex|semi-refined|\b(?:whole|husk|powder|organic|conventional|regular|black|white|refined)\b/gi;
const grade = s => [...new Set((String(s || '').match(GRADE) || []).map(x => x.toLowerCase()))].join(' ');
/** Quoted price cell -> [{p, c, g}]: price per kg, currency, grade or lot size. Terms and remarks are dropped. */
export function quotes(cell) {
  const s = String(cell || ''), out = [];
  if (/USD/i.test(s)) {
    for (const seg of s.split(';')) {
      const m = seg.match(new RegExp(`USD\\s*(${N})\\s*/\\s*kg`, 'i'));
      if (!m) continue;
      const before = seg.slice(0, m.index), lot = before.match(/(\d[\d,]*)\s*kg\b/i);
      out.push({ p: +m[1].replace(/,/g, ''), c: 'USD', g: [lot ? `${lot[1]} kg lot` : '', /\bCIF\b/.test(before) ? 'CIF' : '', /courier/i.test(before) ? 'by courier' : ''].filter(Boolean).join(', ') });
    }
    return out.slice(0, 6);
  }
  let base = '';
  for (const seg of s.split(';')) {
    if (/gst|courier|freight|transport|advance|moq|valid|duty|\bex-/i.test(seg)) continue;
    for (const m of seg.matchAll(new RegExp(`([a-z][a-z -]*?)?\\s*(?:₹|Rs\\.?|INR)?\\s*(?<![\\d.,])(${N})(?![\\d.]*\\s*(?:%|mesh|kg\\b|g\\b|t\\b))\\s*(?:/\\s*kg)?(?:\\s*for\\s+(\\d+)\\s*kg)?\\s*(?:\\(([^)]*)\\))?`, 'gi'))) {
      const p = +m[2].replace(/,/g, '');
      if (!(p >= 20 && p < 1e6)) continue;
      let g = grade(`${m[1] || ''} ${m[4] || ''}`);
      const w = g.match(/husk|powder/);
      if (w) base = w[0]; else if (base && /^\d+(\.\d+)?%$/.test(g)) g = `${base} ${g}`;
      if (m[3]) g = [g, `${m[3]} kg lot`].filter(Boolean).join(', ');
      out.push({ p, c: 'INR', g });
    }
  }
  return out.slice(0, 6);
}

// ---------------------------------------------------------------- status: the customer's wording
// k is how far the row has got; the label is the only status wording shown.
export const STEPS = ['identified', 'contacted', 'talking', 'quoted', 'sample', 'trial', 'approved', 'closed'];
const STAGE = [
  [/^(rejected|no response|not interested|declined|closed)/i, 'closed', 'Not proceeding'],
  [/^(approved|contracted)/i, 'approved', 'Approved'],
  [/^trial/i, 'trial', 'Selected for trial'],
  [/^sample approved/i, 'sample', 'Sample approved'], [/^sample received/i, 'sample', 'Sample received'],
  [/^(quoted|quote received|negotiated)/i, 'quoted', 'Quote received'],
  [/^nda signed/i, 'talking', 'NDA signed'], [/^(in discussion|capability)/i, 'talking', 'In discussion'],
  [/^(contacted|enquiry sent)/i, 'contacted', 'Contacted'], [/^(identified|drafted)/i, 'identified', 'Identified'],
];
/** Only the tracker's Stage column decides; a company that has replied to an enquiry is "In discussion". */
function status(r) {
  const [, k, label] = STAGE.find(([re]) => re.test(r.stage || '')) || STAGE.find(s => s[1] === 'contacted');
  return k === 'contacted' && r.lastIn ? ['talking', 'In discussion'] : [k, label];
}

// ---------------------------------------------------------------- build
/** cm, rm: the team rows. extras: Map "company|material" -> {note, hide} from the optional columns. */
export function buildCustomer({ cm, rm, extras = new Map(), showPrices = false }) {
  const extra = r => extras.get(`${r.co}|${r.mat || ''}`) || {};
  const keep = r => !extra(r).hide && text(r.co, 90) && !/^import route/i.test(r.co); // price benchmarks are not companies
  const day = r => [r.lastIn, r.lastOut].filter(d => /^\d{4}-\d\d-\d\d$/.test(d || '')).sort().pop() || '';
  const common = r => {
    const [k, label] = status(r);
    return { co: text(r.co, 90), loc: place(r.loc), cert: pick(stated(r.cert), CERTS), k, label, upd: day(r), note: text(extra(r).note, 240) };
  };
  const out = {
    prices: !!showPrices,
    cm: cm.filter(keep).map(r => ({ ...common(r), tier: [1, 2, 3].includes(r.tier) ? r.tier : 4, cap: capacity(r.cap) })),
    rm: rm.filter(keep).map(r => ({ ...common(r), mat: text(r.mat, 40), type: pick(String(r.type || ''), TYPES).join(' / '),
      ...(showPrices ? { quotes: status(r)[0] === 'closed' ? [] : quotes(r.quote) } : {}) })),
  };
  // Latest replies: one line per company, date and status only.
  out.feed = [['cm', cm], ['rm', rm]].flatMap(([v, R]) => R.filter(keep).filter(r => /^\d{4}-/.test(r.lastIn || '') && status(r)[0] !== 'closed')
    .map(r => ({ d: r.lastIn, v, co: text(r.co, 90), k: status(r)[0], mat: text(r.mat, 40) })))
    .sort((a, b) => b.d.localeCompare(a.d)).slice(0, 12);
  checkCustomer(out);
  return out;
}

// ---------------------------------------------------------------- last check before publishing
const S = v => typeof v === 'string', D = v => v === '' || /^\d{4}-\d\d-\d\d$/.test(v), K = v => STEPS.includes(v);
const L = known => v => Array.isArray(v) && v.every(x => known.includes(x));
const certNames = CERTS.map(c => c[1]), typeNames = TYPES.map(t => t[1]);
const COMMON = { co: S, loc: S, cert: L(certNames), k: K, label: v => STAGE.some(s => s[2] === v), upd: D, note: S };
const RULES = {
  cm: { ...COMMON, tier: v => [1, 2, 3, 4].includes(v), cap: v => Array.isArray(v) && v.every(x => /^[\d,.]+(–[\d,.]+)? (kg|L)\/h$/.test(x)) },
  rm: { ...COMMON, mat: S, type: v => v === '' || v.split(' / ').every(x => typeNames.includes(x)) },
  feed: { d: D, v: v => v === 'cm' || v === 'rm', co: S, k: K, mat: S },
  quote: { p: v => typeof v === 'number', c: v => v === 'INR' || v === 'USD', g: v => S(v) && v.length <= 60 },
};
function same(row, rule, where) {
  for (const k of Object.keys(row)) {
    if (!Object.hasOwn(rule, k)) throw new Error(`customer data: "${where}.${k}" is not on the allow-list`);
    if (!rule[k](row[k])) throw new Error(`customer data: "${where}.${k}" has an unexpected value`);
    if (S(row[k]) && !D(row[k]) && CONTACT.test(row[k])) throw new Error(`customer data: "${where}.${k}" looks like contact details`);
  }
}
export function checkCustomer(d) {
  const top = ['prices', 'cm', 'rm', 'feed'];
  for (const k of Object.keys(d)) if (!top.includes(k)) throw new Error(`customer data: "${k}" is not on the allow-list`);
  for (const r of d.cm) same(r, RULES.cm, 'cm');
  for (const r of d.rm) {
    const { quotes: Q, ...rest } = r;
    same(rest, RULES.rm, 'rm');
    if (Q !== undefined && !d.prices) throw new Error('customer data: prices are switched off');
    for (const x of Q || []) same(x, RULES.quote, 'quote');
  }
  for (const r of d.feed) same(r, RULES.feed, 'feed');
}

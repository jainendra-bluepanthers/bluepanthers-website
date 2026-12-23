// Customer portal data (/customer/): a small, separate extract of the tracker rows.
//
// ALLOW-LIST. Every value the customer can see is built here, field by field, from the rows of two
// trackers only (raw materials and contract manufacturers). Nothing is copied from the team's data as
// a whole; other trackers and the cost tabs are never read. checkCustomer() runs before anything is
// written and stops the publish if a field is not listed.
//
// The switches are in customer.config.json:
//   showPrices   quoted prices and document links
//   showNotes    contact person, our assessment and the team's working notes on each company
//   showTrackers links to the two trackers themselves (the reader also needs access in Google Drive)
//
// A "Portal log" line of type "Hold words" (Update: words, separated by commas) keeps every working
// note with one of those words back until someone has read it; `refresh.mjs --held` lists them.
// Take the line out of the tab to release them.
//
// The history comes from the "Portal log" tab of each tracker: one dated line per event, written for
// the customer (Date, Company, Material, Type, Update, Link).
// Lines with contact details, an unknown type or no date are left out, and only Google Drive links
// that are not one of the team's own trackers are kept.
//
// Two optional tracker columns give control by hand (both can be missing):
//   "Customer note"  one line written for the customer, shown as typed
//   "Customer view"  "Hide" keeps that row, and its history, out of the customer portal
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

// ---------------------------------------------------------------- history: the "Portal log" tab
// Accepted words in the Type column -> code. "summary" is one sentence about a week, "sheet" and
// "folder" the addresses of the quotation sheet and the COA folder, "planned" something that is still to come.
const EVENTS = [
  [/^enquiry/i, 'enquiry'], [/^follow/i, 'followup'], [/^reply/i, 'reply'], [/^quot(e|ation) received/i, 'quote'],
  [/^coa folder/i, 'folder'], [/^(document|coa)/i, 'document'], [/^sample/i, 'sample'], [/^(meeting|call|visit)/i, 'meeting'], [/^agreement/i, 'agreement'],
  [/^trial/i, 'trial'], [/^milestone/i, 'milestone'], [/^closed/i, 'closed'], [/^not reached/i, 'bounced'], [/^planned/i, 'planned'],
  [/^week summary/i, 'summary'], [/^(quotation )?sheet/i, 'sheet'],
];
const LINK = /^https:\/\/(?:drive|docs)\.google\.com\/[\w\-./?=&#%]+$/;
const PRICE = /₹|\bRs\b|\bINR\b|US\$|\bUSD\b|\bEUR\b|€|\$/i;
/** entries: [{d, v, co, mat, type, u, l}] as typed. banned: ids of the team's sheets, never linked. */
const plain = (v, n = 1500) => { const s = String(v ?? '').replace(/\s+/g, ' ').trim(); return /^#(ERROR|REF|N\/A|VALUE|NAME)/i.test(s) ? '' : s.slice(0, n); };
function history(entries, { showPrices, hidden, banned, known }) {
  const out = [];
  let sheet = '', folder = '';
  for (const e of entries) {
    const t = EVENTS.find(([re]) => re.test(String(e.type || '').trim()))?.[1];
    if (!t || !/^\d{4}-\d\d-\d\d$/.test(e.d || '') && t !== 'sheet' && t !== 'folder') continue;
    const l = LINK.test(e.l || '') && !banned.some(id => id && e.l.includes(id)) ? e.l : '';
    if (t === 'sheet' || t === 'folder') { if (l && showPrices) { if (t === 'sheet') sheet = l; else folder = l; } continue; }
    const co = text(e.co, 90), mat = text(e.mat, 40);
    if (!co || hidden.has(`${co}|${mat}`)) continue;
    let u = text(e.u, 260);
    if (!showPrices && PRICE.test(u)) u = '';
    if (t === 'summary' && !u) continue;
    if (t === 'document' && !(l && showPrices)) continue;
    // on: the company has its own entry in the lists, so the page can open it from here
    out.push({ d: e.d, v: e.v, co, mat, t, u, l: showPrices ? l : '', on: known.has(`${co}|${mat}`) });
  }
  return { log: out, sheet, folder };
}

// ---------------------------------------------------------------- status: the customer's wording
// k is the status code; the label is the only status wording shown.
const STAGE = [
  [/^(rejected|no response|not interested|declined|closed)/i, 'closed'], [/^(approved|contracted)/i, 'approved'], [/^trial/i, 'trial'],
  [/^sample approved/i, 'sampleok'], [/^sample received/i, 'sample'], [/^(quoted|quote received|negotiated)/i, 'quoted'],
  [/^nda signed/i, 'nda'], [/^(in discussion|capability)/i, 'talking'], [/^(contacted|enquiry sent)/i, 'waiting'], [/^(identified|drafted)/i, 'listed'],
];
export const LABEL = {
  approved: 'Approved', trial: 'Selected for trial', sampleok: 'Sample approved', sample: 'Sample received', quoted: 'Quote received',
  nda: 'NDA signed', talking: 'In discussion', waiting: 'Awaiting reply', listed: 'Not contacted yet', unreached: 'Email not working', noreply: 'Closed, no reply', closed: 'Closed',
};

// ---------------------------------------------------------------- build
/**
 * cm, rm: the team rows. extras: Map "company|material" -> {note, hide} from the optional columns.
 * log: the lines of the "Portal log" tabs. today: yyyy-mm-dd.
 *
 * Counts and history come from the log and the Stage column only. Dates are not guessed from the notes:
 * a remark such as "the reply was not sent" would then show as an email that never went out.
 *
 * One definition of each count, used everywhere on the page and set here, per row:
 *   ct  contacted: an enquiry reached them, whatever happened later (closed rows count too)
 *   rp  replied: they answered at least once (a quote is an answer)
 *   qt  quoted: they gave a price
 */
export function buildCustomer({ cm, rm, extras = new Map(), showPrices = false, log = [], today = '9999-12-31', banned = [], showNotes = false, holdWords = [], trackers = {}, held = [] }) {
  const id = r => `${text(r.co, 90)}|${text(r.mat, 40)}`;
  const extra = r => extras.get(`${r.co}|${r.mat || ''}`) || {};
  const real = r => text(r.co, 90) && !/^import route/i.test(r.co); // price benchmarks are not companies
  const keep = r => real(r) && !extra(r).hide;
  const rows = [...cm, ...rm].filter(keep), hidden = new Set([...cm, ...rm].filter(r => !keep(r)).map(id));
  const H = history(log, { showPrices, hidden, banned, known: new Set(rows.map(id)) });
  const mine = new Map(rows.map(r => [id(r), []]));
  for (const e of H.log) mine.get(`${e.co}|${e.mat}`)?.push(e);
  const common = r => {
    const E = mine.get(id(r)).filter(e => e.t !== 'planned' && e.d <= today), has = (...t) => E.some(e => t.includes(e.t));
    let k = STAGE.find(([re]) => re.test(r.stage || ''))?.[1] || 'waiting';
    const qt = has('quote') || ['quoted'].includes(k);
    const rp = qt || has('reply', 'meeting', 'agreement', 'sample', 'trial') || ['talking', 'nda', 'sample', 'sampleok', 'trial', 'approved'].includes(k);
    const ct = rp || has('enquiry', 'followup') || (!has('bounced') && k !== 'listed');
    if (k === 'closed') k = has('bounced') ? 'unreached' : rp ? 'closed' : 'noreply';
    else if (['waiting', 'talking', 'listed'].includes(k) && qt) k = 'quoted';
    else if (k === 'waiting' && rp) k = 'talking';
    else if (k === 'listed' && ct) k = rp ? 'talking' : 'waiting';
    return { co: text(r.co, 90), loc: place(r.loc), cert: pick(stated(r.cert), CERTS), k, label: LABEL[k], ct, rp, qt, note: text(extra(r).note, 240) };
  };
  const holdRe = holdWords.length ? new RegExp(`\\b(?:${holdWords.map(w => w.replace(/[^\w -]/g, '')).join('|')})`, 'i') : null;
  // The team's own words on a company, one array entry per note, newest first.
  const notes = r => {
    if (!showNotes || !showPrices) return {};
    const x = extra(r), split = (v, name) => plain(v, 20000).split(/\s+\|\s+/).filter(Boolean).filter(s => {
      if (!holdRe?.test(s)) return true;
      held.push(`${r.co} (${name}): ${s}`); return false;
    }).map(s => plain(s));
    return { ppl: [x.person, x.phone, x.email].map(v => plain(v, 160)).filter(v => v && !/^ask$/i.test(v)), fit: split(x.fit, 'assessment'), act: split(x.act, 'next action').reverse(), rem: split(x.notes, 'notes') };
  };
  const out = {
    prices: !!showPrices, sheet: H.sheet, folder: H.folder, trk: { cm: LINK.test(trackers.cm || '') ? trackers.cm : '', rm: LINK.test(trackers.rm || '') ? trackers.rm : '' },
    cm: cm.filter(keep).map(r => ({ ...common(r), ...notes(r), tier: [1, 2, 3].includes(r.tier) ? r.tier : 4, cap: capacity(r.cap) })),
    rm: rm.filter(keep).map(r => ({ ...common(r), ...notes(r), mat: text(r.mat, 40), type: pick(String(r.type || ''), TYPES).join(' / '), ...(showPrices ? { quotes: quotes(r.quote) } : {}) })),
    log: H.log.sort((a, b) => a.d.localeCompare(b.d)),
  };
  checkCustomer(out);
  return out;
}

// ---------------------------------------------------------------- last check before publishing
const S = v => typeof v === 'string', D = v => v === '' || /^\d{4}-\d\d-\d\d$/.test(v), K = v => Object.hasOwn(LABEL, v), Y = v => typeof v === 'boolean';
const L = known => v => Array.isArray(v) && v.every(x => known.includes(x));
const A = v => Array.isArray(v) && v.every(S); // free text, only with showNotes
const certNames = CERTS.map(c => c[1]), typeNames = TYPES.map(t => t[1]);
const COMMON = { co: S, loc: S, cert: L(certNames), k: K, label: v => Object.values(LABEL).includes(v), ct: Y, rp: Y, qt: Y, note: S, ppl: A, fit: A, act: A, rem: A };
const RULES = {
  cm: { ...COMMON, tier: v => [1, 2, 3, 4].includes(v), cap: v => Array.isArray(v) && v.every(x => /^[\d,.]+(–[\d,.]+)? (kg|L)\/h$/.test(x)) },
  rm: { ...COMMON, mat: S, type: v => v === '' || v.split(' / ').every(x => typeNames.includes(x)) },
  log: { d: v => v !== '' && D(v), v: v => v === 'cm' || v === 'rm', co: S, mat: S, t: v => EVENTS.some(e => e[1] === v), u: S, l: v => v === '' || LINK.test(v), on: Y },
  quote: { p: v => typeof v === 'number', c: v => v === 'INR' || v === 'USD', g: v => S(v) && v.length <= 60 },
};
function same(row, rule, where) {
  for (const k of Object.keys(row)) {
    if (!Object.hasOwn(rule, k)) throw new Error(`customer data: "${where}.${k}" is not on the allow-list`);
    if (!rule[k](row[k])) throw new Error(`customer data: "${where}.${k}" has an unexpected value`);
    if (S(row[k]) && !D(row[k]) && k !== 'l' && CONTACT.test(row[k])) throw new Error(`customer data: "${where}.${k}" looks like contact details`);
  }
}
export function checkCustomer(d) {
  const top = ['prices', 'sheet', 'folder', 'trk', 'cm', 'rm', 'log'];
  for (const k of Object.keys(d)) if (!top.includes(k)) throw new Error(`customer data: "${k}" is not on the allow-list`);
  for (const r of d.cm) same(r, RULES.cm, 'cm');
  for (const r of d.rm) {
    const { quotes: Q, ...rest } = r;
    same(rest, RULES.rm, 'rm');
    if (Q !== undefined && !d.prices) throw new Error('customer data: prices are switched off');
    for (const x of Q || []) same(x, RULES.quote, 'quote');
  }
  if ([d.sheet, d.folder].some(l => l && !LINK.test(l))) throw new Error('customer data: "sheet" or "folder" has an unexpected value');
  for (const k of Object.keys(d.trk)) if (!['cm', 'rm'].includes(k) || d.trk[k] && !LINK.test(d.trk[k])) throw new Error('customer data: "trk" has an unexpected value');
  for (const e of d.log) {
    same(e, RULES.log, 'log');
    if (!d.prices && (PRICE.test(e.u) || e.l)) throw new Error('customer data: prices are switched off');
  }
}

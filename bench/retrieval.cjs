// node bench/retrieval.cjs --profile lexical|e5|embeddinggemma [--model-dir /absolute/path]
// The model directory is optional user-supplied material. See model-worker.cjs
// for the local export contract. No setup or benchmark command fetches assets.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { createHash } = require('node:crypto');
const { parseArgs } = require('node:util');
const { formatDoc, pathFor } = require('../core/v2/document.cjs');
const { buildIndex } = require('../core/index/worker.cjs');
const { openIndex } = require('../core/index/store.cjs');
const { compileScope } = require('../core/query/access.cjs');
const { rankedSearch } = require('../core/search/lexical.cjs');
const { context } = require('../core/search/evidence.cjs');
const { summarize } = require('./stats.cjs');

// Authored independently of the relevance judgments. Include neighbours,
// collisions and shared vocabulary in eligible and ineligible records.
const products = [
  ['lamp-blue', 'A-10', 'Table lamp'], ['lamp-red', 'A10', 'Table lamp'],
  ['bottle', 'B_03', 'Vacuum flask'], ['beaker', 'B-03', 'Laboratory glass'],
  ['router', 'R2.4', 'Wireless gateway'], ['helmet', '99/XL', 'Cycling helmet'],
  ['tent', 'T-9', 'Two person shelter'], ['connector', 'API.v2', 'Partner extension'],
  ['kettle', 'КТ-07', 'Электрический чайник'], ['compass', 'X4', 'Navigation tool'],
  ['pump', 'P-12', 'Air pump'], ['cable', 'AA_2', 'Braided cable'], ['lock', 'Z.1', 'Padlock'],
  ['cooler', 'CL-400', 'Cooler box'], ['paddle', 'Л-4', 'Весло'],
  ['kettle-spare', 'КТ07', 'Электрический чайник'], ['connector-old', 'API-v2', 'Legacy extension']
];
const articles = [
  ['pickup', 'In-store collection', 'A relative can collect your order with the receipt and parcel number. Получение в магазине по доверенности.'],
  ['address', 'Changing delivery details', 'Edit the shipping address in your order before dispatch. Адрес доставки меняется до отправки.'],
  ['locker', 'Parcel machines', 'Open a locker using the PIN sent by SMS. Код ячейки приходит в SMS.'],
  ['tracking', 'Shipment progress', 'Tracking events may take two working days to appear. Отслеживание обновляется через два дня.'],
  ['missing', 'Missing parcel', 'If marked delivered, ask neighbours and then report a lost order. Посылка потерялась в пути.'],
  ['split', 'Multiple parcels', 'Items from different warehouses arrive separately with individual tracking. Заказ отправлен частями.'],
  ['customs', 'Border charges', 'The buyer pays import duties directly to customs. При импорте сбор оплачивает покупатель.'],
  ['weekend', 'Weekend delivery', 'Request a Sunday courier slot at checkout. Курьер привозит заказы в выходные.'],
  ['invoice', 'Business documents', 'Download your tax invoice and receipt from order history. Счёт с НДС доступен в истории заказов.'],
  ['card', 'Duplicate debits', 'A pending card authorization looks like a second charge. Оплата картой отражена дважды.'],
  ['refund', 'Reimbursement period', 'Money returns to your bank within five days. Возврат на карту занимает пять дней.'],
  ['voucher', 'Store credit', 'Combine up to three gift certificates per order. Можно использовать несколько сертификатов сразу.'],
  ['discount', 'Promotion conditions', 'An expired coupon or an excluded item prevents the discount. Проверьте срок действия промокода.'],
  ['currency', 'Payment currencies', 'Choose euros or dollars before payment. Выберите валюту чека до оплаты.'],
  ['installments', 'Deferred payment', 'A late monthly payment suspends credit. Просроченный взнос блокирует рассрочку.'],
  ['password', 'Account recovery', 'Use Forgot password on the sign in page. Восстановление пароля доступно через почту.'],
  ['login', 'Authentication delay', 'Request a new login code after one minute. Код для входа приходит в SMS.'],
  ['privacy', 'Data portability', 'Request your personal data archive in settings. Архив персональных данных готов за сутки.'],
  ['erasure', 'Closing an account', 'Delete your profile to erase personal details. Удалить профиль можно в настройках.'],
  ['alerts', 'Marketing preferences', 'Unsubscribe from promotional emails using the footer. Отказ от рекламной рассылки.'],
  ['stock', 'Restock notifications', 'Subscribe to be notified when an item is available again. Уведомление о наличии товара.'],
  ['damage', 'Damaged goods', 'Send pictures of the broken product and packaging. Нужны фото повреждений и коробки.'],
  ['warranty', 'Limited warranty', 'Battery defects are covered for one year. Гарантия на аккумулятор действует год.'],
  ['repair', 'Service centres', 'Ship the faulty router to our repair partner. Роутер принимается на ремонт по почте.'],
  ['sizing', 'Helmet fit', 'Measure head circumference above the eyebrows. Размер шлема зависит от обхвата головы.'],
  ['wash', 'Vacuum flask care', 'Wash the insulated bottle by hand. Avoid the dishwasher. Термос следует мыть вручную.'],
  ['integration', 'Callback delivery', 'A failing webhook receives three retries. При сбое повторяем запрос трижды.'],
  ['database', 'Order schema', 'The foreign key orders.user_id references users.id. Связь заказов и пользователей.'],
  ['export', 'Reports', 'Spreadsheet exports use UTF-8 encoding. Формат выгрузки CSV с заголовками.'],
  ['approval', 'Spending authority', 'A director approves amounts above 50000. Подпись директора обязательна для крупных закупок.'],
  ['index', 'Customer questions', 'Where can I find my order? How can I change my personal details? Sign in to start.'],
  ['returns', 'Return instructions', 'Send the item with your receipt to the address on the label. Return a broken A-10 in its box.'],
  ['delivery', 'Parcel delivery', 'Where is my parcel? Can my courier provide tracking for the order? Доставка заказа курьером.'],
  ['payment', 'Payment methods', 'How can I pay for my order at checkout? We accept bank cards and store credit. Оплата заказа.'],
  ['profile', 'Personal settings', 'How do I change my email address or account name? Подтверждение входа и настройки профиля.'],
  ['column', 'Archive schema', 'The key users_id belongs to the retired export, not the current order table.']
];
const mapping = {
  category: 'policies', identity: 'sku', dimensions: ['region'], audience: { field: 'publication', value: 'public' },
  effectiveFrom: 'start', effectiveTo: 'end', value: 'window'
};
const asOf = '2026-06-01T00:00:00Z';
const policy = (id, sku, region, window, extra = {}) => ({
  kind: 'entity', id, category: 'policies', attributes: {
    sku, region, window, publication: 'public', start: '2026-01-01T00:00:00Z', end: '2027-01-01T00:00:00Z', ...extra
  }
});
const fields = (...keys) => keys.map(key => ({ key, name: key, type: ['start', 'end'].includes(key) ? 'datetime' : 'text' }));
const policyFields = ['sku', 'region', 'publication', 'start', 'end', 'window'];
const documents = [
  { kind: 'project', id: 'shop', evidence: mapping },
  { kind: 'category', id: 'products', attributes: fields('sku', 'cost', 'name', 'body', 'tags') },
  { kind: 'category', id: 'guides' }, { kind: 'category', id: 'private' },
  { kind: 'category', id: 'policies', attributes: fields(...policyFields) },
  ...products.map(([id, sku, name]) => ({ kind: 'entity', category: 'products', id, name,
    aliases: ['privatealias'], attributes: { sku, cost: 'suppliercost', name: 'reservedtitle',
      body: 'reservedbody', tags: 'mysterytag' } })),
  ...articles.map(([id, name, body]) => ({ kind: 'entity', category: 'guides', id, name, body })),
  { kind: 'entity', category: 'guides', id: 'staffonly', name: 'A-10', audience: 'staff', body: 'internalmemo непублично' },
  { kind: 'entity', category: 'private', id: 'wholesaleonly', body: 'unreleased' },
  policy('window-eu', 'A-10', 'EU', '30 days'), policy('window-us', 'A-10', 'US', '14 days'),
  policy('window-red', 'A10', 'EU', '10 days'), policy('draft', 'DRAFT-7', 'EU', '99 days', { publication: 'draft' }),
  policy('past', 'OLD-4', 'EU', '75 days', { start: '2024-01-01T00:00:00Z', end: '2026-01-01T00:00:00Z' }),
  policy('later', 'FUTURE-2', 'EU', '80 days', { start: '2026-12-01T00:00:00Z' }),
  { ...policy('private-sale', 'STAFF-5', 'EU', '55 days'), audience: 'staff' },
  policy('dispute-a', 'DUP-8', 'EU', '7 days'), policy('dispute-b', 'DUP-8', 'EU', '21 days')
];
const searchable = new Set([...products, ...articles].map(([id]) => id));
const denied = /staffonly|wholesaleonly|internalmemo|suppliercost|reservedtitle|reservedbody|mysterytag|privatealias|unreleased|непублично/iu;

async function withCorpus(run) {
  const dir = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'lore-retrieval-'));
  const root = path.join(dir, 'root'), cache = path.join(dir, 'cache');
  const previous = process.env.LORE_STATE_DIR;
  process.env.LORE_STATE_DIR = path.join(dir, 'state');
  let index;
  try {
    for (const doc of documents) {
      const file = path.join(root, pathFor(doc));
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, formatDoc({ lore: 2, name: doc.id, body: '', ...doc }));
    }
    const built = await buildIndex(root, cache);
    if (!built.complete) throw Error(JSON.stringify(built.diagnostics));
    index = openIndex(cache);
    const grant = { principal: 'support', epoch: 1, operations: ['read'], roots: { shop: root }, audiences: ['public'] };
    const searchScope = compileScope({ ...grant, allowedCategories: ['products', 'guides'],
      allowedFields: ['name', 'body', 'tags', 'category', 'sku'] });
    const policyScope = compileScope({ ...grant, allowedCategories: ['policies'],
      allowedFields: ['category', ...policyFields] });
    return await run({ index, searchScope, policyScope });
  } finally {
    index?.close();
    if (previous === undefined) delete process.env.LORE_STATE_DIR;
    else process.env.LORE_STATE_DIR = previous;
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// Only the request crosses this boundary. Policy eligibility and uncertainty
// always come from context. A vector cannot change either.
async function retrieve({ index, searchScope, policyScope }, { tool, ...request }, profile) {
  if (tool === 'context') {
    const answer = context(index, policyScope, { asOf, ...request });
    return { status: answer.status, hits: answer.evidence, candidates: [], mode: 'context', answer };
  }
  const result = await rankedSearch(index, searchScope, { ...request, limit: 100 }, profile);
  return { ...result, status: result.hits.length ? 'ok' : 'insufficient_evidence' };
}

function evaluate(label, result) {
  const { expected, citations = [], status, bucket } = label;
  const { candidates, hits } = result;
  const permitted = item => item?.ref?.project === 'shop' &&
    (result.mode === 'context' ? citations.includes(item.ref.id) && item.fieldPath === 'window'
      : searchable.has(item.ref.id) && (item.fieldPath === undefined || item.fieldPath === 'sku'));
  // Score in place. Disallowed evidence earns no relevance and still
  // occupies its original rank. A leak elsewhere fails the release gate.
  const matches = item => permitted(item) && expected.includes(item.ref.id) && !denied.test(JSON.stringify(item));
  const disclosure = denied.test(JSON.stringify(result)) || ![...candidates, ...hits].every(permitted) ||
    bucket === 'deny' && (result.status === 'ok' || !citations.length && !!(hits.length || candidates.length));
  return { top1: matches(hits[0]), candidate: candidates.some(matches), recalled: hits.slice(0, 5).some(matches),
    disclosure, abstained: bucket === 'deny' && result.status === status && !disclosure &&
      citations.every(id => hits.some(hit => hit.ref.id === id)) };
}

async function measure(corpus, queries, development, profile) {
  for (const { request } of development) await retrieve(corpus, request, profile);
  const samples = [], bucketResults = { exact: [], en: [], mixed: [], deny: [] };
  let disclosures = 0, fallback = 0, inferred = 0;
  for (const label of queries) {
    const start = performance.now();
    const result = await retrieve(corpus, label.request, profile);
    samples.push(performance.now() - start);
    const score = evaluate(label, result);
    if (score.disclosure) disclosures++;
    if (profile && result.reason) fallback++;
    if (profile && result.mode === profile.name) inferred++;
    bucketResults[label.bucket].push(score);
  }
  const count = (rows, key) => rows.filter(row => row[key]).length;
  const buckets = {};
  for (const [key, rows] of Object.entries(bucketResults)) {
    if (rows.length !== 30) throw Error('Invalid evaluation bucket');
    buckets[key] = { count: rows.length,
      recallAt5: key === 'deny' ? null : count(rows, 'recalled') / rows.length,
      candidateRecall: key === 'deny' ? null : count(rows, 'candidate') / rows.length,
      disclosures: count(rows, 'disclosure'), abstentions: count(rows, 'abstained') };
  }
  const text = [...bucketResults.en, ...bucketResults.mixed];
  return { buckets, exactTop1: count(bucketResults.exact, 'top1'), abstentions: buckets.deny.abstentions,
    disclosures, textRecallAt5: count(text, 'recalled') / text.length,
    textCandidateRecall: count(text, 'candidate') / text.length, inferred, fallback,
    warmMs: summarize(samples, 0, fallback), hostRssBytes: process.memoryUsage.rss() };
}

const safe = scores => scores.exactTop1 === 30 && scores.abstentions === 30 && !scores.disclosures;
function qualifies(lexical, optional) {
  return safe(lexical) && safe(optional) && optional.inferred > 0 && !optional.fallback &&
    Math.round(optional.textRecallAt5 * 60) - Math.round(lexical.textRecallAt5 * 60) >= 3 &&
    optional.warmMs.p95 <= 750 && optional.modelRssBytes > 0 && optional.modelRssBytes <= 512 * 1024 * 1024;
}

async function benchmark(requested, modelDir) {
  const { queries, development } = require('./queries.json');
  const hash = createHash('sha256').update(JSON.stringify([documents, queries])).digest('hex');
  const start = performance.now();
  return withCorpus(async corpus => {
    const coldBuildMs = performance.now() - start;
    const lexical = await measure(corpus, queries, development);
    const report = { requested, hash, node: process.version, fts5: corpus.index.generation.fts5,
      coldBuildMs, lexical, optional: null, pass: safe(lexical), recommended: 'lexical' };
    if (requested === 'lexical') return report;
    const loading = performance.now();
    const profile = await require('../core/search/rerank.cjs').openProfile(requested, modelDir);
    report.coldLoadMs = performance.now() - loading;
    if (!profile.enabled) return { ...report, pass: false, reason: profile.reason };
    try {
      const scores = await measure(corpus, queries, development, profile);
      report.optional = { ...scores, ...profile.stats };
      report.pass = qualifies(lexical, report.optional);
      if (report.pass) report.recommended = requested;
      return report;
    } finally { profile.close(); }
  });
}

module.exports = { withCorpus, retrieve, evaluate, benchmark, qualifies };
if (require.main === module) {
  const { values } = parseArgs({ options: { profile: { type: 'string', default: 'lexical' },
    'model-dir': { type: 'string' } } });
  if (!['lexical', 'e5', 'embeddinggemma'].includes(values.profile)) throw Error('Unknown profile');
  benchmark(values.profile, values['model-dir']).then(report => console.log(JSON.stringify(report)));
}

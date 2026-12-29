const { project, database, text, field, choice } = require('./kit.cjs');

module.exports = () => {
  const p = project('project-market', 'Market Database', `The database of a small online shop: eight tables, their keys and the rules that keep orders honest.

## Start here

Open **Schema** to see how the tables connect. Open **orders** to read or edit its columns as a table. **Stock reservations** is the change being prepared now.
`);
  const { table } = database(p);
  p.category('cat-rule', 'Rules', { color: '#c9a5f2', symbol: 'shield', attributes: [
    choice('kind', 'Kind', ['Check', 'Unique', 'Trigger', 'Convention']), text('expression', 'Expression')],
    presentation: { kind: 'profile', subtitle: 'expression', status: 'kind', facts: [] } });
  p.category('cat-migration', 'Migrations', { color: '#f2938c', shape: 'square', symbol: 'git-branch', attributes: [
    choice('state', 'State', ['Planned', 'Testing', 'Applied'], { default: 'planned' }), field('starts', 'Starts', 'date'), field('ends', 'Ends', 'date'),
    text('risk', 'Risk'), field('script', 'SQL file', 'file')],
    presentation: { kind: 'profile', subtitle: 'risk', status: 'state', facts: ['starts', 'ends'] } });
  p.relation('rel-guards', 'guards', { source: 'cat-rule', target: ['cat-table', 'cat-column'], attributes: [] });
  p.relation('rel-changes', 'changes', { source: 'cat-migration', target: 'cat-table', attributes: [] });

  p.entity('db-market', 'market', 'cat-database', { attributes: { engine: 'PostgreSQL 17', host: 'db.internal' } }, 'One database, one schema. Money is stored in cents as `integer`, times in UTC as `timestamptz`.');
  const id = ['id', 'bigint', { pk: true, defaultValue: 'identity' }], created = ['created_at', 'timestamptz', { defaultValue: 'now()' }];
  table('tbl-customers', 'customers', 'db-market', 'People who can place an order', [id, ['email', 'text', { note: 'Unique, lower case' }], ['name', 'text'], created], '', { order: 1 });
  table('tbl-addresses', 'addresses', 'db-market', 'Where parcels go', [id, ['customer_id', 'bigint', { to: 'customers.id', onDelete: 'cascade' }], ['line', 'text'], ['city', 'text'], ['postcode', 'varchar(12)'], ['country', 'char(2)', { note: 'ISO 3166-1' }]], '', { order: 2 });
  table('tbl-categories', 'categories', 'db-market', 'The shop menu', [id, ['parent_id', 'bigint', { nullable: true, to: 'categories.id', onDelete: 'set-null' }], ['title', 'text']], 'A category can sit inside another one.', { order: 3 });
  table('tbl-products', 'products', 'db-market', 'What the shop sells', [id, ['category_id', 'bigint', { to: 'categories.id' }], ['sku', 'varchar(32)', { note: 'Unique' }], ['title', 'text'], ['price_cents', 'integer', { note: 'Check: zero or more' }], ['active', 'boolean', { defaultValue: 'true' }]], '', { order: 4 });
  table('tbl-stock', 'stock', 'db-market', 'How many are left', [['product_id', 'bigint', { pk: true, to: 'products.id', onDelete: 'cascade' }], ['on_hand', 'integer', { defaultValue: '0' }], ['reserved', 'integer', { defaultValue: '0', note: 'Never above on_hand' }]], '', { order: 5 });
  table('tbl-orders', 'orders', 'db-market', 'One checkout', [id, ['customer_id', 'bigint', { to: 'customers.id' }], ['address_id', 'bigint', { to: 'addresses.id' }], ['status', 'order_status', { defaultValue: "'new'", note: 'new, paid, sent, cancelled' }], ['total_cents', 'integer', { note: 'Sum of the lines at checkout' }], created],
    `An order never changes its lines after payment. A correction is a new order or a refund.

\`\`\`sql
select status, count(*), sum(total_cents) from orders group by status;
\`\`\``, { order: 6, mark: 'star' });
  table('tbl-order-items', 'order_items', 'db-market', 'Lines of an order', [['order_id', 'bigint', { pk: true, to: 'orders.id', onDelete: 'cascade' }], ['product_id', 'bigint', { pk: true, to: 'products.id' }], ['quantity', 'integer', { note: 'Check: above zero' }], ['unit_cents', 'integer', { note: 'Copied, so a later price change is safe' }]], '', { order: 7 });
  table('tbl-payments', 'payments', 'db-market', 'Money received or returned', [id, ['order_id', 'bigint', { to: 'orders.id' }], ['provider_ref', 'text', { note: 'Unique per provider' }], ['amount_cents', 'integer', { note: 'Negative for a refund' }], ['paid_at', 'timestamptz', { nullable: true }]], '', { order: 8 });

  p.entity('rule-stock', 'Reserved never exceeds stock', 'cat-rule', { attributes: { kind: 'check', expression: 'reserved between 0 and on_hand' }, links: [['rel-guards', 'tbl-stock', {}, 2]] }, 'Two buyers cannot reserve the last item.');
  p.entity('rule-email', 'One account per email', 'cat-rule', { attributes: { kind: 'unique', expression: 'unique (lower(email))' }, links: [['rel-guards', 'col-customers-email', {}, 2]] });
  p.entity('rule-price', 'The price is copied at checkout', 'cat-rule', { attributes: { kind: 'convention', expression: 'order_items.unit_cents = products.price_cents' }, links: [['rel-guards', 'col-order-items-unit-cents', {}, 2]] }, 'Old orders keep the price the customer saw.');
  p.entity('mig-status', 'Order status as an enum', 'cat-migration', { order: 1, attributes: { state: 'applied', starts: '2026-02-02', ends: '2026-02-04', risk: 'Short lock on orders' }, links: [['rel-changes', 'tbl-orders', {}, 2]] });
  p.entity('mig-reserve', 'Stock reservations', 'cat-migration', { order: 2, mark: 'flag', attributes: { state: 'testing', starts: '2026-02-16', ends: '2026-02-27', risk: 'Backfill takes ten minutes' }, links: [['rel-changes', 'tbl-stock', {}, 3], ['rel-changes', 'tbl-orders']] },
    'Adds `stock.reserved` and fills it from unpaid orders. The rule **Reserved never exceeds stock** is switched on after the backfill.');
  p.entity('mig-archive', 'Archive old payments', 'cat-migration', { order: 3, attributes: { state: 'planned', starts: '2026-03-09', ends: '2026-03-13', risk: 'None, copy first' }, links: [['rel-changes', 'tbl-payments']] });

  p.sheet('sheet-schema', 'Schema', 1, { mode: 'graph' }, [['tbl-customers', 0, 0], ['tbl-addresses', 0, 330], ['tbl-orders', 430, 120], ['tbl-payments', 430, 520], ['tbl-order-items', 860, 120], ['tbl-products', 1290, 0], ['tbl-categories', 1290, 400], ['tbl-stock', 860, 460]]);
  p.sheet('sheet-migrations', 'Migrations', 2, { mode: 'timeline', category: 'cat-migration', start: 'starts', end: 'ends' });
  p.plan('plan-reserve', 'Stock reservations', [
    ['column', 'Add the reserved column', 'Nia', 'done', '2026-02-17', [], ['tbl-stock']],
    ['backfill', 'Backfill from unpaid orders', 'Nia', 'doing', '2026-02-20', ['column'], ['mig-reserve']],
    ['check', 'Switch on the check', 'Oren', 'todo', '2026-02-24', ['backfill'], ['rule-stock']],
    ['checkout', 'Reserve during checkout', 'Oren', 'todo', '2026-02-27', ['check'], ['tbl-orders']]]);
  return p.docs;
};

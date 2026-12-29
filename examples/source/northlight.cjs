const { project, processes, text, field, choice } = require('./kit.cjs');

const currency = 'EUR';
module.exports = () => {
  const p = project('project-northlight', 'Northlight Studio', `Northlight is an imaginary design studio of five people. Everything here is sample data in one example currency, EUR. Nothing is sent or paid from this project.

## Start here

Open **Money** to see what waits for a decision. Open **Pay a supplier** and press **Try it** to try the approval process. The staffing table and the ledger are ordinary records: edit them like a spreadsheet.
`, undefined, ['scenarios']);
  const money = (key, name, more) => field(key, name, 'decimal', { precision: 2, unit: currency, min: '0', ...more });
  p.category('cat-position', 'Staffing table', { color: '#c9a5f2', shape: 'square', symbol: 'briefcase-business', attributes: [
    choice('department', 'Department', ['Management', 'Finance', 'Studio', 'Office']), money('salary', 'Monthly salary'), field('since', 'Approved', 'date'), text('duties', 'Duties')],
    presentation: { kind: 'profile', subtitle: 'department', facts: ['salary', 'since'] } });
  p.category('cat-person', 'People', { color: '#96aaff', symbol: 'users', attributes: [
    field('position', 'Position', 'reference', { target: 'cat-position', required: true }), field('manager', 'Reports to', 'reference', { target: 'cat-person' }),
    field('started', 'Started', 'date'), field('days', 'Holiday left', 'integer', { unit: 'days', min: 0 }), field('photo', 'Photo', 'image')],
    presentation: { kind: 'profile', subtitle: 'position', facts: ['manager', 'started', 'days'] } });
  p.category('cat-account', 'Chart of accounts', { color: '#73cdb5', shape: 'square', symbol: 'landmark', attributes: [
    text('code', 'Code', { required: true }), choice('type', 'Type', ['Asset', 'Liability', 'Equity', 'Income', 'Expense'])],
    presentation: { kind: 'profile', subtitle: 'code', status: 'type', facts: [] } });
  p.category('cat-entry', 'Ledger', { color: '#80d6ad', shape: 'square', symbol: 'book-open', attributes: [
    field('date', 'Date', 'date', { required: true }), field('debit', 'Debit', 'reference', { target: 'cat-account', required: true }),
    field('credit', 'Credit', 'reference', { target: 'cat-account', required: true }), money('amount', 'Amount', { required: true }), field('invoice', 'Invoice', 'reference', { target: 'cat-invoice' })] });
  p.category('cat-supplier', 'Suppliers', { color: '#e9b872', symbol: 'store', attributes: [text('provides', 'Provides'), text('terms', 'Terms')],
    presentation: { kind: 'profile', subtitle: 'provides', facts: ['terms'] } });
  p.type('type-line', 'Invoice line', [text('item', 'Item', { required: true }), field('quantity', 'Quantity', 'integer', { min: 1 }), field('price', 'Price', 'decimal', { precision: 2 })]);
  p.category('cat-invoice', 'Supplier invoices', { color: '#f2938c', shape: 'square', symbol: 'receipt-text', attributes: [
    text('number', 'Number', { required: true }), field('supplier', 'Supplier', 'reference', { target: 'cat-supplier' }), field('issued', 'Issued', 'date'), field('due', 'Due', 'date'),
    choice('state', 'Status', ['Draft', 'Waiting', 'Approved', 'Paid', 'Rejected'], { default: 'draft' }), money('total', 'Total'),
    field('lines', 'Lines', 'list', { items: 'type-line' }), field('scan', 'Scan', 'file')],
    presentation: { kind: 'document', number: 'number', party: 'supplier', issued: 'issued', due: 'due', status: 'state', lines: 'lines',
      columns: [{ key: 'item', label: 'Item' }, { key: 'quantity', label: 'Quantity' }, { key: 'price', label: 'Price' }], total: ['quantity', 'price'] } });
  p.category('cat-pay', 'Payroll', { color: '#c0aaf8', symbol: 'calendar-days', attributes: [
    field('from', 'From', 'date'), field('to', 'To', 'date'), money('total', 'Total'), choice('state', 'Status', ['Planned', 'Paid'], { default: 'planned' })],
    presentation: { kind: 'profile', status: 'state', facts: ['from', 'to', 'total'] } });
  p.category('cat-task', 'Work', { color: '#77c8ef', symbol: 'list-checks', attributes: [
    field('owner', 'Owner', 'reference', { target: 'cat-person' }), choice('stage', 'Stage', ['Next', 'Doing', 'Review', 'Done'], { default: 'next' }), field('starts', 'Starts', 'date'), field('ends', 'Ends', 'date')],
    presentation: { kind: 'profile', status: 'stage', facts: ['owner', 'starts', 'ends'] } });
  p.relation('rel-reports', 'reports to', { source: 'cat-person', target: 'cat-person', attributes: [] });
  p.relation('rel-holds', 'works as', { source: 'cat-person', target: 'cat-position', attributes: [] });
  const { process } = processes(p, { attributes: [text('summary', 'Summary')], presentation: { kind: 'profile', subtitle: 'summary', facts: [] },
    step: [field('owner', 'Who', 'reference', { target: 'cat-position' })] });

  [['director', 'Director', 'management', '3600.00', 'Decides on spending above 1,000 EUR'], ['accountant', 'Accountant', 'finance', '2700.00', 'Ledger, payroll and payments'],
    ['designer', 'Designer', 'studio', '2800.00', 'Client design work'], ['developer', 'Developer', 'studio', '3100.00', 'Websites and internal tools'], ['manager', 'Office manager', 'office', '2100.00', 'Suppliers, invoices and the office']
  ].forEach(([key, name, department, salary, duties], order) => p.entity('pos-' + key, name, 'cat-position', { order, attributes: { department, salary, since: '2025-01-01', duties } }));
  [['vera', 'Vera Lind', 'director', undefined, '2021-03-01', 18], ['omar', 'Omar Reyes', 'accountant', 'vera', '2022-06-13', 12], ['june', 'June Park', 'designer', 'vera', '2023-01-09', 21],
    ['tomas', 'Tomas Novak', 'developer', 'vera', '2023-09-04', 9], ['elif', 'Elif Kaya', 'manager', 'omar', '2024-02-19', 15]
  ].forEach(([key, name, position, manager, started, days], order) => p.entity('per-' + key, name, 'cat-person', { order,
    attributes: { position: p.ref('pos-' + position), ...(manager && { manager: p.ref('per-' + manager) }), started, days },
    links: [['rel-holds', 'pos-' + position], ...(manager ? [['rel-reports', 'per-' + manager, {}, 2]] : [])] }));

  [['bank', 'Bank', '1000', 'asset'], ['payables', 'Supplier debts', '2000', 'liability'], ['equity', 'Owner capital', '3000', 'equity'], ['sales', 'Client income', '4000', 'income'],
    ['salaries', 'Salaries', '5000', 'expense'], ['rent', 'Rent', '5100', 'expense'], ['hosting', 'Hosting', '5200', 'expense'], ['printing', 'Printing', '5300', 'expense']
  ].forEach(([key, name, code, type], order) => p.entity('acc-' + key, name, 'cat-account', { order, attributes: { code, type } }));
  p.entity('sup-harbour', 'Harbour Offices', 'cat-supplier', { attributes: { provides: 'Studio space', terms: 'Pay within 7 days' } });
  p.entity('sup-cloudbank', 'Cloudbank Hosting', 'cat-supplier', { attributes: { provides: 'Servers and email', terms: 'Pay within 14 days' } });
  p.entity('sup-papertrail', 'Papertrail Print', 'cat-supplier', { attributes: { provides: 'Posters and cards', terms: 'Pay within 30 days' } });
  [['101', 'harbour', '2026-01-02', '2026-01-09', 'paid', '1200.00', [['Studio rent, January', 1, '1200.00']]],
    ['102', 'cloudbank', '2026-01-12', '2026-01-26', 'paid', '184.50', [['Server', 3, '49.50'], ['Mailboxes', 6, '6.00']]],
    ['103', 'harbour', '2026-02-02', '2026-02-09', 'paid', '1200.00', [['Studio rent, February', 1, '1200.00']]],
    ['104', 'papertrail', '2026-02-10', '2026-03-12', 'approved', '342.80', [['Posters A2', 40, '7.50'], ['Business cards, box', 4, '10.70']]],
    ['105', 'harbour', '2026-03-02', '2026-03-09', 'waiting', '1200.00', [['Studio rent, March', 1, '1200.00']]],
    ['106', 'cloudbank', '2026-03-03', '2026-03-17', 'waiting', '2450.00', [['New server', 1, '2210.00'], ['Setup, hours', 4, '60.00']]],
    ['107', 'papertrail', '2026-03-05', '2026-04-04', 'draft', '96.00', [['Stickers, sheet', 32, '3.00']]]
  ].forEach(([number, supplier, issued, due, state, total, lines], order) => p.entity('inv-' + number, 'Invoice ' + number, 'cat-invoice', { order,
    attributes: { number: 'S-' + number, supplier: p.ref('sup-' + supplier), issued, due, state, total, lines: lines.map(([item, quantity, price]) => ({ item, quantity, price })) } }));
  [['2026-01-01', 'Opening balance', 'bank', 'equity', '40000.00'], ['2026-01-02', 'Rent, January', 'rent', 'payables', '1200.00', '101'], ['2026-01-05', 'Paid Harbour Offices', 'payables', 'bank', '1200.00', '101'],
    ['2026-01-12', 'Hosting, first quarter', 'hosting', 'payables', '184.50', '102'], ['2026-01-20', 'Paid Cloudbank Hosting', 'payables', 'bank', '184.50', '102'], ['2026-01-28', 'Website for a museum', 'bank', 'sales', '18500.00'],
    ['2026-01-30', 'Salaries, January', 'salaries', 'bank', '14300.00'], ['2026-02-02', 'Rent, February', 'rent', 'payables', '1200.00', '103'], ['2026-02-06', 'Paid Harbour Offices', 'payables', 'bank', '1200.00', '103'],
    ['2026-02-10', 'Posters and cards', 'printing', 'payables', '342.80', '104'], ['2026-02-25', 'Festival identity', 'bank', 'sales', '17250.00'], ['2026-02-27', 'Salaries, February', 'salaries', 'bank', '14300.00']
  ].forEach(([date, name, debit, credit, amount, invoice], order) => p.entity('led-' + String(order + 1).padStart(2, '0'), name, 'cat-entry', { order,
    attributes: { date, debit: p.ref('acc-' + debit), credit: p.ref('acc-' + credit), amount, ...(invoice && { invoice: p.ref('inv-' + invoice) }) } }));
  [['01', 'January', '2026-01-01', '2026-01-31', 'paid'], ['02', 'February', '2026-02-01', '2026-02-28', 'paid'], ['03', 'March', '2026-03-01', '2026-03-31', 'planned']]
    .forEach(([key, name, from, to, state], order) => p.entity('pay-' + key, name, 'cat-pay', { order, attributes: { from, to, state, total: '14300.00' } }, 'The sum of all five salaries in the staffing table.'));
  [['quarter', 'Close the first quarter', 'omar', 'next', '2026-03-23', '2026-04-03'], ['museum', 'Museum website, second part', 'tomas', 'doing', '2026-03-02', '2026-03-27'], ['festival', 'Festival posters', 'june', 'review', '2026-02-23', '2026-03-13'],
    ['lease', 'Renew the office lease', 'elif', 'doing', '2026-03-09', '2026-03-20'], ['prices', 'New price list', 'vera', 'done', '2026-02-09', '2026-02-20']
  ].forEach(([key, name, owner, stage, starts, ends], order) => p.entity('task-' + key, name, 'cat-task', { order, attributes: { owner: p.ref('per-' + owner), stage, starts, ends } }));

  const who = key => ({ attributes: { owner: p.ref('pos-' + key) } });
  process('flow-invoice', 'Pay a supplier', { order: 1, attributes: { summary: 'From an invoice in the mailbox to a line in the ledger' },
    scenario: { inputs: [{ key: 'total', name: 'Invoice total', type: 'decimal', unit: currency, required: true }, { key: 'matches', name: 'Matches the order', type: 'boolean', required: true }], variables: [], outputs: [] } }, [
    ['start', 'An invoice arrives', { type: 'start' }, [['enter']], who('manager')],
    ['enter', 'Enter the invoice', { type: 'input', inputs: ['total', 'matches'] }, [['check']], who('manager'), 'Create a record in **Supplier invoices** and attach the scan.'],
    ['check', 'Does it match the order?', { type: 'condition', when: { op: 'eq', left: { input: 'matches' }, right: { value: true } } }, [['limit', 'true'], ['return', 'false']], who('accountant')],
    ['limit', 'More than 1,000 EUR?', { type: 'condition', when: { op: 'gt', left: { input: 'total' }, right: { value: '1000.00', type: 'decimal', unit: currency } } }, [['decide', 'true'], ['pay', 'false']], who('accountant')],
    ['decide', 'Director decides', { type: 'choice' }, [['pay', 'approve', { label: 'Approve' }], ['return', 'reject', { label: 'Reject' }]], who('director')],
    ['pay', 'Pay and record', { type: 'action', action: { name: 'Prepare the payment' } }, [['done']], who('accountant'), 'Debit **Supplier debts**, credit **Bank**. This sample never contacts a bank.'],
    ['return', 'Send it back', { type: 'end', result: 'returned' }, [], who('manager')],
    ['done', 'Paid', { type: 'end', result: 'paid' }, [], who('accountant')]
  ], 'Small invoices go straight to payment. Anything above 1,000 EUR needs the director.');

  const from = category => ({ category });
  p.sheet('sheet-money', 'Money', 1, { mode: 'dashboard', layout: 'force', widgets: [
    { id: 'waiting', title: 'Waiting for a decision', kind: 'approvals', binding: from('cat-invoice'), field: 'state', pending: ['waiting'], columns: ['supplier', 'due', 'total'], decisions: { approve: 'approved', reject: 'rejected' }, grid: { x: 0, y: 0, w: 8, h: 4 } },
    { id: 'debts', title: 'Approved, not paid', kind: 'sum', binding: from('cat-invoice'), field: 'total', predicate: { op: 'eq', field: 'state', value: 'approved' }, threshold: { warn: 2000, critical: 5000 }, grid: { x: 8, y: 0, w: 4, h: 4 } },
    { id: 'salaries', title: 'Salaries per month', kind: 'sum', binding: from('cat-position'), field: 'salary', grid: { x: 0, y: 4, w: 4, h: 3 } },
    { id: 'state', title: 'Invoices by status', kind: 'status', binding: from('cat-invoice'), group: 'state', grid: { x: 4, y: 4, w: 4, h: 3 } },
    { id: 'months', title: 'Invoiced per month', kind: 'trend', binding: from('cat-invoice'), date: 'issued', interval: 'month', field: 'total', grid: { x: 8, y: 4, w: 4, h: 3 } },
    { id: 'ledger', title: 'Latest in the ledger', kind: 'list', binding: from('cat-entry'), columns: ['date', 'debit', 'credit', 'amount'], sort: { field: 'date', descending: true }, grid: { x: 0, y: 7, w: 12, h: 5 } }] });
  p.sheet('sheet-team', 'Team', 2, { mode: 'graph' }, [['per-vera', 0, 0], ['per-omar', -330, 210], ['per-june', 0, 210], ['per-tomas', 330, 210], ['per-elif', -330, 420]]);
  p.sheet('sheet-work', 'Work this month', 3, { mode: 'board', category: 'cat-task', lanes: 'stage' });
  p.sheet('sheet-calendar', 'Calendar', 4, { mode: 'timeline', category: 'cat-task', start: 'starts', end: 'ends' });
  return p.docs;
};

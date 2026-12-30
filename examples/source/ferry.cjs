const { project, database, api, text, field, choice } = require('./kit.cjs');

module.exports = () => {
  const p = project('project-ferry', 'Ferry Booking', `Ferry Booking sells seats on scheduled crossings. The wiki follows one request from the button a passenger presses to the column it changes, and one commit from review to production.

## Start here

Open **Booking API** for the public methods, **Bookings DB** for storage, and **Release pipeline** for how a change ships.
`);
  const { table } = database(p);
  const { endpoint } = api(p);
  p.category('cat-service', 'Services', { color: '#96aaff', shape: 'hexagon', symbol: 'server', attributes: [
    text('runtime', 'Runtime'), text('owner', 'Owner'), text('repository', 'Repository'), field('replicas', 'Replicas', 'integer', { min: 0 }),
    choice('state', 'State', ['Live', 'Beta', 'Planned', 'Retired'], { default: 'live' })],
    presentation: { kind: 'profile', subtitle: 'runtime', status: 'state', facts: ['owner', 'replicas', 'repository'] } });
  p.category('cat-screen', 'Screens', { color: '#c9a5f2', shape: 'square', symbol: 'monitor', attributes: [text('route', 'Route')],
    presentation: { kind: 'profile', subtitle: 'route', facts: [] } });
  p.category('cat-infrastructure', 'Infrastructure', { color: '#e9b872', shape: 'diamond', symbol: 'cloud', attributes: [
    text('product', 'Product'), text('region', 'Region'), text('size', 'Size')],
    presentation: { kind: 'profile', subtitle: 'product', facts: ['region', 'size'] } });
  p.category('cat-pipeline', 'Pipelines', { color: '#f2938c', shape: 'hexagon', symbol: 'workflow', allowedChildren: ['cat-stage'],
    attributes: [text('trigger', 'Trigger')],
    presentation: { kind: 'process', rows: 'cat-stage', noun: 'stage', owner: 'runner', time: 'minutes', state: 'gate', next: 'rel-next' } });
  p.category('cat-stage', 'Stages', { color: '#f5b0a9', symbol: 'bolt', attributes: [
    text('runner', 'Runner'), field('minutes', 'Time', 'integer', { unit: 'min', min: 0 }),
    choice('gate', 'Gate', ['Automatic', 'Approval', 'On failure'], { default: 'automatic' }), text('command', 'Command')] });
  p.relation('rel-calls', 'calls', { source: ['cat-service', 'cat-screen', 'cat-endpoint'], target: ['cat-service', 'cat-endpoint'], attributes: [text('why', 'Why')] });
  p.relation('rel-reads', 'reads', { source: ['cat-service', 'cat-endpoint'], target: ['cat-table', 'cat-column', 'cat-database'], attributes: [] });
  p.relation('rel-writes', 'writes', { source: ['cat-service', 'cat-endpoint'], target: ['cat-table', 'cat-column', 'cat-database'], attributes: [] });
  p.relation('rel-runs-on', 'runs on', { source: ['cat-service', 'cat-database'], target: 'cat-infrastructure', attributes: [] });
  p.relation('rel-deploys', 'deploys', { source: ['cat-pipeline', 'cat-stage'], target: ['cat-service', 'cat-infrastructure'], attributes: [] });
  p.relation('rel-routes', 'routes to', { source: 'cat-infrastructure', target: 'cat-service', attributes: [] });
  p.relation('rel-next', 'continues to', { source: 'cat-stage', target: 'cat-stage', attributes: [text('when', 'When')] });

  p.entity('scr-checkout', 'Checkout', 'cat-screen', { attributes: { route: '/checkout' }, links: [['rel-calls', 'api-create-booking', { why: 'Pay and reserve' }, 3], ['rel-calls', 'api-availability', { why: 'Seat map' }, 2]] },
    'The passenger picks a seat and presses **Pay and reserve**. A `409` keeps the form filled and reloads the seat map.');
  p.entity('scr-my-trips', 'My trips', 'cat-screen', { attributes: { route: '/trips/:id' }, links: [['rel-calls', 'api-read-booking', { why: 'Trip details' }, 2], ['rel-calls', 'api-cancel-booking', { why: 'Cancel button' }]] },
    'Shows one booking and lets the passenger cancel it before boarding.');

  p.entity('svc-booking', 'Booking API', 'cat-service', { attributes: { runtime: 'Node.js 22', owner: 'Core team', repository: 'ferry/booking-api', replicas: 3 },
    links: [['rel-calls', 'svc-capacity', { why: 'Recheck the seat' }, 3], ['rel-calls', 'svc-notifier', { why: 'Send the ticket' }], ['rel-writes', 'tbl-bookings', {}, 3], ['rel-runs-on', 'inf-cluster']] },
    `Checks availability, reserves a seat and manages a passenger's booking.

## Boundaries

The API owns bookings. It never edits sailings, which come from the timetable import. Payment data stays with the provider: only the payment reference is stored.

## Failure behaviour

A timeout from Capacity returns \`503\`. A repeated \`Idempotency-Key\` returns the first result instead of charging twice.

<!-- document: Runbook -->

1. Look at the error rate of **Create booking** first. Everything else follows it.
2. If Capacity does not answer, bookings stop by design. Restart Capacity, not this service.
3. Roll back with the last stage of the release pipeline.

<!-- document: Decision: seats are checked twice -->

The screen shows seats that may be a minute old. The API asks Capacity again before it takes a booking, so two people never pay for the same seat.`);
  p.entity('svc-capacity', 'Capacity', 'cat-service', { attributes: { runtime: 'Go 1.24', owner: 'Core team', repository: 'ferry/capacity', replicas: 2 },
    links: [['rel-reads', 'tbl-seats', {}, 3], ['rel-runs-on', 'inf-cluster']] }, 'Answers one question: is this seat free on this sailing right now?');
  p.entity('svc-notifier', 'Notifier', 'cat-service', { attributes: { runtime: 'Node.js 22', owner: 'Growth team', repository: 'ferry/notifier', replicas: 1, state: 'beta' },
    links: [['rel-reads', 'tbl-passengers'], ['rel-runs-on', 'inf-cluster']] }, 'Sends tickets and delay notices by email. Losing it never blocks a booking.');

  const problem = [['code', 'string', true, 'Stable machine-readable code'], ['message', 'string', true, 'Text safe to show to the passenger']];
  const denied = { status: 401, title: 'Unauthorized', fields: problem, example: { code: 'UNAUTHORIZED', message: 'Provide a valid access token.' } };
  const missing = { status: 404, title: 'Not found', fields: problem, example: { code: 'BOOKING_NOT_FOUND', message: 'No booking matches bk_204.' } };
  const booking = [['bookingId', 'string', true, 'Booking number'], ['sailingId', 'string', true, 'Sailing the seat belongs to'],
    ['seat', 'string', true, 'Deck row and letter'], ['status', '"confirmed" | "cancelled"', true, 'Current state'], ['total', 'Money', true, 'Amount charged']];
  const confirmed = { bookingId: 'bk_204', sailingId: 'sl_82', seat: '12A', status: 'confirmed', total: { amount: '42.50', currency: 'EUR' } };
  endpoint('api-availability', 'Check availability', 'svc-booking', 'GET', '/sailings/{sailingId}/availability', { order: 1, auth: 'Bearer · bookings:read',
    parameters: [['sailingId', 'path', 'string', true, 'Sailing identifier, for example sl_82'], ['deck', 'query', 'integer', false, 'Limit the answer to one deck']],
    responses: [{ status: 200, title: 'OK', fields: [['sailingId', 'string', true, 'Same as the path'], ['available', 'integer', true, 'Free seats'], ['seats', 'string[]', true, 'Seat numbers']],
      example: { sailingId: 'sl_82', available: 2, seats: ['12A', '12B'] } }, denied,
      { status: 404, title: 'Not found', fields: problem, example: { code: 'SAILING_NOT_FOUND', message: 'No sailing matches sl_82.' } }],
    links: [['rel-calls', 'svc-capacity', { why: 'Free seats' }, 2], ['rel-reads', 'col-sailings-id']] }, 'Lists open seats on a sailing. Availability can change before checkout.');
  endpoint('api-create-booking', 'Create booking', 'svc-booking', 'POST', '/bookings', { order: 2, auth: 'Bearer · bookings:write',
    parameters: [['Idempotency-Key', 'header', 'uuid', true, 'One key per attempt. Repeat it to get the first result']],
    request: { fields: [['sailingId', 'string', true, 'Sailing to book'], ['seat', 'string', true, 'Seat from the availability response'], ['paymentToken', 'string', true, 'One-time token from the payment form']],
      example: { sailingId: 'sl_82', seat: '12A', paymentToken: 'tok_demo' } },
    responses: [{ status: 201, title: 'Created', headers: 'Location: /bookings/bk_204', fields: booking, example: confirmed },
      { status: 400, title: 'Bad request', fields: problem, example: { code: 'MISSING_FIELD', message: 'seat is required.' } }, denied,
      { status: 409, title: 'Conflict', fields: problem, example: { code: 'SEAT_TAKEN', message: 'Seat 12A is no longer available. Choose another seat.' } }],
    links: [['rel-calls', 'svc-capacity', { why: 'Recheck the seat' }, 3], ['rel-writes', 'col-bookings-passenger-id', {}, 2], ['rel-writes', 'col-bookings-seat-id', {}, 2]] },
    'Reserves one seat for the signed-in passenger and charges the card. Reuse the same key when retrying an identical request.');
  endpoint('api-read-booking', 'Get booking', 'svc-booking', 'GET', '/bookings/{bookingId}', { order: 3, auth: 'Bearer · bookings:read',
    parameters: [['bookingId', 'path', 'string', true, 'Booking number returned by POST /bookings']],
    responses: [{ status: 200, title: 'OK', fields: booking, example: confirmed }, denied, missing], links: [['rel-reads', 'col-bookings-id']] },
    'Looks up the booking and its current seat.');
  endpoint('api-cancel-booking', 'Cancel booking', 'svc-booking', 'DELETE', '/bookings/{bookingId}', { order: 4, auth: 'Bearer · bookings:write',
    parameters: [['bookingId', 'path', 'string', true, 'Booking to cancel']],
    responses: [{ status: 204, title: 'No content' }, denied, missing, { status: 409, title: 'Conflict', fields: problem, example: { code: 'BOARDING_STARTED', message: 'Cancellation closed when boarding began.' } }],
    links: [['rel-writes', 'col-bookings-status', {}, 2]] }, 'Releases the seat before boarding. Repeating a successful cancellation returns 204 again.');
  endpoint('api-health', 'Health check', 'svc-booking', 'GET', '/healthz', { order: 5, responses: [{ status: 200, title: 'OK' }] }, 'Used by the load balancer. The response format is not documented yet.');

  p.entity('db-bookings', 'Bookings DB', 'cat-database', { attributes: { engine: 'PostgreSQL 17', host: 'bookings.internal' }, links: [['rel-runs-on', 'inf-database']] },
    'One schema, five tables. Every table except the timetable import is written only by Booking API.');
  table('tbl-passengers', 'passengers', 'db-bookings', 'One row per registered passenger', [
    ['id', 'uuid', { pk: true, defaultValue: 'gen_random_uuid()' }], ['email', 'text', { note: 'Unique, lower case' }], ['full_name', 'text'],
    ['created_at', 'timestamptz', { defaultValue: 'now()' }]]);
  table('tbl-vessels', 'vessels', 'db-bookings', 'Ships that can serve a sailing', [['id', 'text', { pk: true }], ['name', 'text'], ['capacity', 'integer', { note: 'Passenger seats' }]]);
  table('tbl-sailings', 'sailings', 'db-bookings', 'Scheduled crossings from the timetable import', [
    ['id', 'text', { pk: true }], ['vessel_id', 'text', { to: 'vessels.id' }], ['departs_at', 'timestamptz'], ['origin', 'char(3)', { note: 'Port code' }], ['destination', 'char(3)']]);
  table('tbl-seats', 'seats', 'db-bookings', 'Seat map of a vessel', [
    ['id', 'bigint', { pk: true }], ['vessel_id', 'text', { to: 'vessels.id', onDelete: 'cascade' }], ['label', 'varchar(4)', { note: 'For example 12A' }], ['deck', 'smallint']]);
  table('tbl-bookings', 'bookings', 'db-bookings', 'One reserved seat', [
    ['id', 'text', { pk: true }], ['passenger_id', 'uuid', { to: 'passengers.id' }], ['sailing_id', 'text', { to: 'sailings.id' }], ['seat_id', 'bigint', { to: 'seats.id' }],
    ['status', 'text', { defaultValue: "'confirmed'" }], ['total', 'numeric(10,2)'], ['payment_ref', 'text', { nullable: true, note: 'Reference at the payment provider' }],
    ['idempotency_key', 'uuid', { note: 'Unique per passenger' }], ['created_at', 'timestamptz', { defaultValue: 'now()' }]],
    `The unique index on \`(sailing_id, seat_id)\` where \`status = 'confirmed'\` decides who gets the seat. The API turns its violation into \`409 SEAT_TAKEN\`.`);

  p.entity('inf-region', 'Production', 'cat-infrastructure', { attributes: { product: 'Cloud project', region: 'eu-north', size: '1 region' } }, 'Everything a passenger touches. Staging mirrors it with one replica of each service.');
  p.entity('inf-balancer', 'Load balancer', 'cat-infrastructure', { parent: 'inf-region', order: 1, attributes: { product: 'HTTPS balancer', region: 'eu-north', size: '1 address' }, links: [['rel-routes', 'svc-booking', {}, 3]] });
  p.entity('inf-cluster', 'App cluster', 'cat-infrastructure', { parent: 'inf-region', order: 2, attributes: { product: 'Kubernetes', region: 'eu-north', size: '3 nodes · 4 vCPU' } });
  p.entity('inf-database', 'Database server', 'cat-infrastructure', { parent: 'inf-region', order: 3, attributes: { product: 'Managed PostgreSQL', region: 'eu-north', size: '2 vCPU · 8 GB · 1 standby' } });

  p.entity('pipe-release', 'Release pipeline', 'cat-pipeline', { attributes: { trigger: 'Merge to main' }, links: [['rel-deploys', 'svc-booking', {}, 2]] },
    `A change reaches passengers in about twenty minutes.

## When a release fails

The smoke test runs against one canary replica. If it fails, **Roll back** returns the previous image. Database migrations only add columns, so the old image keeps working.`);
  const stages = [['build', 'Build and test', 'Linux runner', 6, 'automatic', 'npm ci && npm test && npm run build', [['test', 'Green']]],
    ['test', 'Contract test', 'Linux runner', 3, 'automatic', 'npm run test:contract', [['staging', 'Contract matches']]],
    ['staging', 'Deploy to staging', 'Deploy runner', 4, 'automatic', 'deploy staging $SHA', [['approve', 'Healthy for 2 minutes']]],
    ['approve', 'Approve release', 'On-call engineer', 5, 'approval', '', [['production', 'Approved']]],
    ['production', 'Deploy to production', 'Deploy runner', 4, 'automatic', 'deploy production $SHA --canary 1', [['rollback', 'Smoke test fails']]],
    ['rollback', 'Roll back', 'Deploy runner', 2, 'on-failure', 'deploy production $PREVIOUS', []]];
  stages.forEach(([id, name, runner, minutes, gate, command, next], i) => p.entity('stage-' + id, name, 'cat-stage', { parent: 'pipe-release', order: i + 1,
    attributes: { runner, minutes, gate, ...(command && { command }) }, links: next.map(([to, when]) => ['rel-next', 'stage-' + to, { when }, 2]) }));
  return p.docs;
};

// Optional link between an interactive scenario run and the reviewed outbox.
// The bridge never sends: a person confirms in the outbox. The interpreter's
// `advance` is injected so dashboards work without scenarios.
const { isDeepStrictEqual } = require('node:util');

const fail = code => { throw Object.assign(new Error(code), { code }); };
const finished = new Set(['completed', 'stopped', 'failed']);
const active = run => run?.mode === 'interactive' && !finished.has(run.status);

function createBridge({ outbox, advance }) {
  async function requestReview(run, pending, actor) {
    if (!active(run) || pending?.runId !== run.id || pending.stepId !== run.stepId ||
        !isDeepStrictEqual(pending.subject, run.subject)) fail('INVALID_ACTION');
    const binding = { runId: run.id, stepId: run.stepId, turn: run.trace.length, definition: run.definition,
      revision: run.revision, subject: run.subject };
    // One review per step visit. A failed or rejected command may be staged again.
    const existing = outbox.runActions(run.id).find(a => isDeepStrictEqual(a.run, binding) &&
      !['failed', 'rejected'].includes(a.state));
    return existing ?? outbox.stageAction(pending.action, actor, binding);
  }
  // `receipt` only names a command. Its state always comes from the ledger.
  function resumeFromReceipt(run, receipt, actor, context) {
    outbox.authorize();
    const delivery = outbox.getAction(receipt.id);
    if (run.completed.includes(delivery.id)) return run;
    const bound = delivery.run;
    if (!bound || receipt.digest !== delivery.digest || bound.runId !== run.id || bound.stepId !== run.stepId ||
        bound.turn !== run.trace.length || bound.revision !== run.revision ||
        !isDeepStrictEqual(bound.definition, run.definition) || !isDeepStrictEqual(bound.subject, run.subject)) {
      fail('REVIEW_REQUIRED');
    }
    if (!active(run)) return run;
    if (delivery.state === 'rejected') return { ...run, status: 'stopped' };
    if (delivery.state !== 'succeeded') return { ...run, status: 'waiting_review' };
    const next = advance(run, { id: delivery.id, expectedStep: bound.stepId, type: 'delivery',
      payload: { receipt: delivery.receipt ?? null }, actor }, context).run;
    return next.completed.includes(delivery.id) ? next : { ...next, completed: [...next.completed, delivery.id] };
  }
  return { requestReview, resumeFromReceipt };
}

module.exports = { createBridge };

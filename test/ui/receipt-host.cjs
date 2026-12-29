// Private child process for receipt.spec.ts. Intercept delivery after the actual
// dispatcher has returned, never substitute a result or write project files.
const {appendFileSync} = require('node:fs');
const {LORE_RECEIPT_TRACE:trace, LORE_RECEIPT_CASE:scenario} = process.env;
if (!trace || !scenario) throw Error('Missing isolated receipt probe');
const log = value => appendFileSync(trace, JSON.stringify(value)+'\n');
const session = require('../../core/session.cjs');
const dispatch = session.dispatch;
session.dispatch = async (bound, op, body, signal) => {
  if (op==='commit') log({event:'requested'});
  const value = await dispatch(bound,op,body,signal);
  if (op==='query' && body.type==='manifest' && value.complete && !value.stale)
    log({event:'manifest',revision:value.revision});
  if (op==='preview') log({event:'preview',base:value.base,blocking:value.counts.blocking});
  if (op==='commit') {
    log({event:'written',revision:value.revision});
    if (scenario==='held') return new Promise(()=>{});
    if (scenario==='dropped') throw Object.assign(Error('SESSION_FAILED'),{code:'SESSION_FAILED'});
    log({event:'released'});
  }
  return value;
};
if (process.versions.electron) {
  require('./home-electron.cjs');
} else {
  require('../../core/preview.cjs').preview(process.argv[2],0,undefined,{expectedVersion:2})
    .then(server=>{
      process.once('message',async()=>{await server.close();process.disconnect()});
      process.send(server.url);
    }).catch(error=>{console.error(error.code||'preview failed');process.exit(1)});
}

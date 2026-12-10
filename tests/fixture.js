import assert from 'node:assert/strict';
import { empty,transition } from '../station/operations.js';

export function scenario() {
  let snapshot=empty();
  const proofs=new Map();
  function body(action,fields={}) {
    return { action,sequence:snapshot.sequence,minute:snapshot.minute,...fields };
  }
  function step(action,fields) {
    const next=transition(snapshot,body(action,fields));
    snapshot=next.state;
    return next.receipt;
  }
  function reserve(route='ridge',slot='early',people=2,more={}) {
    const proof='fixture-proof-'+String(snapshot.next);
    const result=step('reserve',{ route,slot,people,proof,youngest:20,contact:'岭上合成团队',confirmed:true,...more });
    proofs.set(result.id,proof);
    return result.id;
  }
  function admit(id,minute,people=snapshot.groups[id].people) {
    return step('admit',{ id,minute,people,station:'entry',note:'现场人数核实' });
  }
  function returned(id,minute,reason='normal') {
    return step('return',{ id,minute,people:snapshot.groups[id].people,station:'return',note:'全员归还确认',reason });
  }
  function tick(minute) {
    return step('tick',{ minute,station:'control' });
  }
  function alert(route,closed,minute) {
    return step('alert',{ route,closed,minute,station:'control',note:closed ? '天气观察':'恢复演练' });
  }
  function reject(action,fields,code,status) {
    const prior=snapshot;
    assert.throws(() => step(action,fields),error => error.code === code && (!status || error.status === status));
    assert.equal(snapshot,prior);
  }
  return { state:() => snapshot,proof:id => proofs.get(id),reserve,admit,returned,tick,alert,step,body,reject };
}

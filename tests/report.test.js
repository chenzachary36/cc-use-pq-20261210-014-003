import assert from 'node:assert/strict';
import test from 'node:test';
import { overview,pending,series,csv } from '../station/report.js';
import { reconciliation } from '../station/audit.js';
import { evidence,record,visitor } from '../station/views.js';
import { scenario } from './fixture.js';

test('日结的预约、在途、归还、过期和取消人次互相对得上',() => {
  const session=scenario();
  const returned=session.reserve('ridge','early',3);
  const expired=session.reserve('ridge','early',2);
  const remaining=session.reserve('fern','early',5);
  const cancelled=session.reserve('grove','early',6);
  session.step('cancel',{ id:cancelled,proof:session.proof(cancelled),minute:430 });
  session.admit(remaining,480);
  session.admit(returned,510);
  session.returned(returned,540,'early');
  session.tick(671);
  const report=overview(session.state());
  assert.deepEqual(report.totals,{
    booked:16,held:0,inside:5,returned:3,placed:0,waiting:0,expired:2,cancelled:6,late:5,lateGroups:1,early:3,
  });
  assert.equal(report.routes[0].inside,5);
  assert.equal(report.routes[1].expired,2);
  assert.equal(report.routes[2].cancelled,6);
  const items=pending(session.state());
  assert.equal(items.rows.length,1);
  assert.equal(items.rows[0].id,remaining);
  assert.equal(items.rows[0].late,71);
  assert.equal(items.rows[0].elapsed,191);
  assert.equal(record(session.state(),expired).phase,'expired');
});

test('关闭中的未归还队列优先，超过归还时点后仍记在途',() => {
  const session=scenario();
  const fern=session.reserve('fern','early',4);
  const ridge=session.reserve('ridge','early',6);
  const grove=session.reserve('grove','early',2);
  session.admit(fern,480);
  session.admit(grove,490);
  session.admit(ridge,510);
  session.alert('ridge',true,530);
  session.tick(680);
  assert.deepEqual(pending(session.state()).rows.map(row => [row.id,row.late]),[
    [ridge,20],[grove,110],[fern,80],
  ]);
  assert.deepEqual(pending(session.state(),'fern').rows.map(row => row.id),[fern]);
  const frozen=session.state();
  session.returned(ridge,681,'early');
  assert.equal(pending(session.state()).rows.some(row => row.id === ridge),false);
  assert.equal(pending(frozen).rows[0].id,ridge);
  assert.equal(overview(frozen).totals.inside,12);
  assert.equal(overview(session.state()).totals.returned,6);
});

test('入离场曲线按发生段累计，预约和关闭公告不算入场',() => {
  const session=scenario();
  const fern=session.reserve('fern','early',4);
  const ridge=session.reserve('ridge','early',6);
  session.admit(fern,480);
  session.admit(ridge,510);
  session.alert('ridge',true,515);
  session.returned(fern,530);
  session.tick(540);
  const all=series(session.state());
  assert.equal(all.bins[0].start,420);
  assert.deepEqual(all.bins.find(row => row.start === 480),{ start:480,added:4,removed:0,before:0,after:4 });
  assert.deepEqual(all.bins.find(row => row.start === 510),{ start:510,added:6,removed:0,before:4,after:10 });
  assert.deepEqual(all.bins.find(row => row.start === 525),{ start:525,added:0,removed:4,before:10,after:6 });
  assert.equal(all.bins.at(-1).after,6);
  assert.equal(series(session.state(),'ridge').bins.at(-1).after,6);
  assert.equal(series(session.state(),'fern').bins.at(-1).after,0);
  assert.equal(series(session.state(),'grove').bins.every(row => row.after === 0),true);
});

test('分时核对区分预约时段与事件出现时间，保留超时归还记录',() => {
  const session=scenario();
  const a=session.reserve('ridge','early',4);
  const b=session.reserve('ridge','early',2);
  const c=session.reserve('ridge','late',6);
  session.admit(a,510);
  session.tick(571);
  session.returned(a,700,'early');
  session.admit(c,720);
  const report=reconciliation(session.state(),'ridge').routes[0];
  assert.equal(report.consistent,true);
  assert.equal(report.stillInside,6);
  assert.equal(report.running,6);
  assert.equal(report.peak,6);
  assert.deepEqual(report.entries.map(row => [row.id,row.running]),[[a,4],[a,0],[c,6]]);
  assert.deepEqual(report.returnedLate,[{ id:a,people:4,delay:40 }]);
  assert.deepEqual(report.slots[0],{
    id:'early',start:510,last:570,end:660,reserved:6,valid:0,placed:0,waiting:0,entered:4,exited:4,outstanding:0,expired:2,cancelled:0,
  });
  assert.equal(report.slots[1].entered,6);
  assert.equal(report.slots[1].outstanding,6);
  assert.equal(record(session.state(),b).phase,'expired');
});

test('旧窗口原据通过全站版次游标翻页，后来的其他动作不会混入',() => {
  const session=scenario();
  const a=session.reserve('fern','early',1);
  const b=session.reserve('grove','early',1);
  session.admit(a,480);
  session.admit(b,480);
  const frozen=session.state();
  const one=evidence(frozen,{ id:a,size:1 });
  assert.equal(one.rows[0].sequence,1);
  assert.equal(one.next,1);
  session.returned(a,500);
  const two=evidence(frozen,{ id:a,size:1,after:one.next });
  assert.equal(two.rows[0].sequence,3);
  assert.equal(two.next,null);
  assert.equal(two.sequence,4);
  assert.deepEqual(evidence(session.state(),{ id:a,after:3 }).rows.map(row => row.sequence),[5]);
  assert.throws(() => evidence(frozen,{ after:9 }),{ code:'number' });
  assert.throws(() => evidence(frozen,{ size:41 }),{ code:'number' });
  assert.throws(() => evidence(frozen,{ id:'T0099' }),{ code:'missing' });
});

test('记录投影与访客凭证各取适当字段，CSV 冻结内容可复验',() => {
  const session=scenario();
  const a=session.reserve('fern','early',2);
  session.admit(a,480);
  const frozen=session.state();
  const raw=csv(frozen);
  assert.ok(raw.startsWith('\ufeff'));
  assert.equal(raw.split('\r\n')[0],'\ufeff"核对版次","2","演练分钟","480"');
  assert.equal(raw.split('\r\n')[2],'"蕨溪环道","2","0","2","0","0","0","0","0","0","0"');
  session.returned(a,490);
  assert.equal(csv(frozen),raw);
  const result=record(session.state(),a);
  const page=visitor(session.state(),a,session.proof(a));
  assert.equal(result.returnNote,'全员归还确认');
  assert.equal(result.proof,undefined);
  assert.equal(page.returnNote,undefined);
  assert.equal(page.proof,undefined);
  assert.equal(page.returned,490);
  assert.throws(() => visitor(session.state(),a,'wrong-credential'),{ code:'proof' });
  assert.notEqual(csv(session.state()),raw);
});

import assert from 'node:assert/strict';
import { mkdtempSync,rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import test from 'node:test';
import { openStore } from '../station/storage.js';
import { overview } from '../station/report.js';

const reserve={ action:'reserve',route:'ridge',slot:'early',people:6,youngest:20,
  proof:'storage-proof-a',contact:'合成团体',confirmed:true,sequence:0,minute:420 };
const slot=(t) => {
  const dir=mkdtempSync(join(tmpdir(),'trail-storage-'));
  t.after(() => rmSync(dir,{ recursive:true,force:true }));
  return join(dir,'trail.sqlite');
};

test('原预约确认丢失后重开数据库可重发，共享名额不会占第二次',t => {
  const file=slot(t);
  let first;
  {
    const store=openStore(file);
    try {
      first=store.accept('test-operation-one',reserve);
      assert.equal(first.replay,false);
      assert.equal(first.receipt.id,'T0001');
      store.accept('test-operation-two',{ action:'tick',station:'control',sequence:1,minute:430 });
      assert.equal(store.latest().sequence,2);
    } finally { store.close(); }
  }
  const store=openStore(file);
  try {
    const reordered=Object.fromEntries(Object.entries(reserve).reverse());
    assert.deepEqual(store.accept('test-operation-one',reordered),{ replay:true,receipt:first.receipt });
    assert.throws(() => store.accept('test-operation-one',{ ...reserve,people:5 }),{ code:'replay' });
    assert.equal(store.latest().next,2);
    assert.equal(store.latest().minute,430);
    assert.equal(overview(store.latest()).totals.held,6);
    assert.equal(store.at(1).minute,420);
    assert.equal(store.at(0).next,1);
    assert.notEqual(store.latest().groups.T0001.proof,reserve.proof);
  } finally { store.close(); }
});

test('两个现场连接争用最后两席，失效的预约及未通过校验可回退后重办',t => {
  const file=slot(t);
  const first=openStore(file);
  const other=openStore(file);
  try {
    first.accept('test-operation-one',reserve);
    const compete={ ...reserve,proof:'storage-proof-b',people:3 };
    assert.throws(() => other.accept('test-operation-two',compete),{ code:'stale' });
    assert.throws(() => other.accept('test-operation-two',{ ...compete,sequence:1 }),{ code:'capacity' });
    assert.equal(first.latest().sequence,1);
    const valid=other.accept('test-operation-two',{ ...compete,sequence:1,people:2 });
    assert.equal(valid.receipt.id,'T0002');
    assert.equal(overview(first.latest()).totals.held,8);
    assert.equal(first.at(1).next,2);
    first.accept('test-operation-three',{ action:'admit',station:'entry',id:'T0001',
      minute:510,sequence:2,people:6,note:'核验完成' });
    assert.throws(() => other.accept('test-operation-four',{ action:'admit',station:'entry',id:'T0002',
      minute:510,sequence:2,people:2,note:'核验完成' }),{ code:'stale' });
    assert.equal(other.latest().sequence,3);
    assert.equal(overview(other.latest()).totals.inside,6);
  } finally {
    first.close();
    other.close();
  }
});

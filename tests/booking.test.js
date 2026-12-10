import assert from 'node:assert/strict';
import test from 'node:test';
import { choices,headcount,minutes,nextStatus } from '../trail/availability.js';
import { routes,slotOf,schedule } from '../trail/catalog.js';
import { empty,transition } from '../station/operations.js';
import { desk,visitor,home } from '../station/views.js';
import { scenario } from './fixture.js';

test('三类步道有不同年龄、容量和时间门槛，预约视图与实际校验一致',() => {
  const session=scenario();
  assert.deepEqual(schedule().map(row => [row.id,row.age,row.limit]),[
    ['fern',8,12],['ridge',12,8],['grove',5,16],
  ]);
  for (const [id,route] of Object.entries(routes)) {
    const created=session.reserve(id,'early',2);
    const current=visitor(session.state(),created,session.proof(created));
    assert.equal(current.title,route.title);
    assert.equal(current.phase,'held');
    assert.equal(current.window.start,route.slots[0].start);
    assert.equal(current.window.last,route.slots[0].last);
    assert.equal(current.people,2);
    assert.equal(current.admitted,null);
    const { slots }=choices(session.state()).find(row => row.id === id);
    assert.equal(slots[0].remaining,route.limit-2);
    assert.equal(slots[1].remaining,route.limit);
  }
  assert.equal(desk(session.state(),'entry').eligible.length,3);
  assert.equal(desk(session.state(),'return').eligible.length,0);
});

test('每组最多六人，年龄确认、窗口与团队名称的约束在预约前完成',() => {
  const session=scenario();
  const plain={ route:'ridge',slot:'early',people:2,proof:'valid-visitor-token',youngest:20,
    contact:'本地团队',confirmed:true };
  session.reject('reserve',{ ...plain,people:7 },'number');
  session.reject('reserve',{ ...plain,people:0 },'number');
  session.reject('reserve',{ ...plain,people:2.5 },'number');
  session.reject('reserve',{ ...plain,youngest:11 },'age');
  session.reject('reserve',{ ...plain,confirmed:false },'briefing');
  session.reject('reserve',{ ...plain,confirmed:'yes' },'briefing');
  session.reject('reserve',{ ...plain,slot:'missing' },'slot');
  session.reject('reserve',{ ...plain,route:'missing' },'missing');
  session.reject('reserve',{ ...plain,contact:'   ' },'text');
  session.reject('reserve',{ ...plain,proof:'too-short' },'token');
  session.reject('reserve',{ ...plain,minute:571 },'late');
  assert.equal(session.state().groups && Object.keys(session.state().groups).length,0);
  assert.equal(session.state().next,1);
  assert.equal(session.state().sequence,0);
  const id=session.reserve('ridge','early',6);
  assert.equal(id,'T0001');
  assert.equal(headcount(session.state(),'ridge','early').remaining,2);
});

test('同一时段名额被已有预约占用，取消后再开放且凭证不串号',() => {
  const session=scenario();
  const large=session.reserve('ridge','early',6);
  const small=session.reserve('ridge','early',2);
  const late=session.reserve('ridge','late',6);
  assert.deepEqual(headcount(session.state(),'ridge','early'),{ waiting:8,onTrail:0,remaining:0 });
  assert.deepEqual(headcount(session.state(),'ridge','late'),{ waiting:6,onTrail:0,remaining:2 });
  session.reject('reserve',{ route:'ridge',slot:'early',people:1,proof:'valid-visitor-token',
    youngest:16,contact:'后到团',confirmed:true },'capacity',409);
  session.reject('cancel',{ id:large,proof:session.proof(small) },'proof',403);
  session.step('cancel',{ id:large,proof:session.proof(large),minute:430 });
  assert.equal(headcount(session.state(),'ridge','early').remaining,6);
  assert.equal(visitor(session.state(),large,session.proof(large)).status,'已取消');
  assert.equal(visitor(session.state(),late,session.proof(late)).status,'预约有效');
  assert.equal(session.reserve('ridge','early',6),'T0004');
  assert.equal(headcount(session.state(),'ridge','early').waiting,8);
});

test('分时开端与最晚放行包含边界，过期不误报在途',() => {
  const route=slotOf('ridge','early');
  assert.deepEqual(minutes(route,509),{ reservable:true,admission:false,ended:false });
  assert.deepEqual(minutes(route,510),{ reservable:true,admission:true,ended:false });
  assert.deepEqual(minutes(route,570),{ reservable:true,admission:true,ended:false });
  assert.deepEqual(minutes(route,571),{ reservable:false,admission:false,ended:false });
  assert.equal(minutes(route,661).ended,true);
  const session=scenario();
  const first=session.reserve();
  const second=session.reserve();
  session.reject('admit',{ id:first,station:'entry',people:2,note:'太早',minute:509 },'window',409);
  session.admit(first,570);
  session.tick(571);
  assert.equal(nextStatus(session.state().groups[second],571),'expired');
  assert.equal(desk(session.state(),'entry').eligible.length,0);
  assert.equal(desk(session.state(),'return').eligible[0].id,first);
  assert.equal(visitor(session.state(),first,session.proof(first)).phase,'inside');
  assert.equal(visitor(session.state(),second,session.proof(second)).phase,'expired');
  assert.equal(headcount(session.state(),'ridge','early').waiting,0);
  session.reject('cancel',{ id:second,proof:session.proof(second) },'phase');
});

test('上一场未归还的现场人数进入后一场容量约束',() => {
  const session=scenario();
  const prev=session.reserve('ridge','early',6);
  const later=session.reserve('ridge','late',4);
  session.admit(prev,510);
  assert.deepEqual(headcount(session.state(),'ridge','late'),{ waiting:4,onTrail:6,remaining:0 });
  const latest=home(session.state()).routes.find(row => row.id === 'ridge').slots[1];
  assert.equal(latest.remaining,0);
  session.reject('admit',{ id:later,station:'entry',people:4,note:'仍有人没出',minute:720 },'capacity',409);
  assert.equal(session.state().minute,510);
  session.tick(720);
  assert.equal(desk(session.state(),'entry').eligible[0].readiness.reason,'等候现场归还');
  session.returned(prev,721);
  assert.equal(desk(session.state(),'entry').eligible[0].readiness.ready,true);
  session.admit(later,721);
  assert.equal(session.state().groups[later].admitted,721);
  assert.deepEqual(headcount(session.state(),'ridge','late'),{ waiting:0,onTrail:4,remaining:4 });
});

test('关闭后阻止预约和入场，既有在途可办归还，重开恢复资格',() => {
  const session=scenario();
  const active=session.reserve('ridge','early',3);
  const next=session.reserve('ridge','early',3);
  session.admit(active,510);
  session.alert('ridge',true,520);
  assert.equal(visitor(session.state(),active,session.proof(active)).closed,true);
  assert.equal(visitor(session.state(),next,session.proof(next)).phase,'held');
  assert.equal(desk(session.state(),'entry').eligible[0].readiness.reason,'当前关闭');
  session.reject('admit',{ id:next,station:'entry',people:3,note:'等待中',minute:521 },'closure');
  session.reject('reserve',{ route:'ridge',slot:'early',people:1,youngest:20,confirmed:true,
    contact:'临时团',proof:'valid-visitor-token',minute:521 },'closure');
  session.returned(active,522,'early');
  assert.equal(desk(session.state(),'return').eligible.length,0);
  session.alert('ridge',false,530);
  assert.equal(desk(session.state(),'entry').eligible[0].readiness.ready,true);
  session.admit(next,531);
  assert.equal(visitor(session.state(),next,session.proof(next)).phase,'inside');
});

test('回执明确岗位及现场总数，不允许错误岗位或部分归还造成错误闭环',() => {
  const session=scenario();
  const id=session.reserve('fern','early',4);
  session.reject('admit',{ id,station:'return',people:4,note:'岗位不符',minute:480 },'station',403);
  session.reject('admit',{ id,station:'entry',people:3,note:'人数不符',minute:480 },'count');
  session.reject('admit',{ id,station:'entry',people:4,note:'',minute:480 },'text');
  session.admit(id,480);
  session.reject('return',{ id,station:'entry',people:4,note:'岗位不符',reason:'early',minute:491 },'station');
  session.reject('return',{ id,station:'return',people:3,note:'部分回来',reason:'early',minute:491 },'count');
  session.reject('return',{ id,station:'return',people:4,note:'都回来',reason:'unknown',minute:491 },'reason');
  assert.equal(session.state().groups[id].phase,'inside');
  session.returned(id,492);
  assert.equal(session.state().groups[id].phase,'returned');
  session.reject('return',{ id,station:'return',people:4,note:'已经办过',reason:'normal',minute:493 },'phase');
  session.reject('admit',{ id,station:'entry',people:4,note:'已经办过',minute:493 },'phase');
});

test('更新在克隆状态办理, 冲突和无效时钟不污染已冻结内容',() => {
  const session=scenario();
  const id=session.reserve();
  const old=session.state();
  const request=session.body('admit',{ id,station:'entry',people:2,note:'核验',minute:510 });
  const applied=transition(old,request);
  assert.equal(old.groups[id].phase,'held');
  assert.equal(old.events.length,1);
  assert.equal(applied.state.groups[id].phase,'inside');
  assert.equal(applied.state.events.length,2);
  assert.throws(() => transition(applied.state,request),{ code:'stale' });
  assert.throws(() => transition(applied.state,{ action:'tick',station:'control',minute:509,sequence:2 }),{ code:'number' });
  assert.throws(() => transition(applied.state,{ action:'tick',station:'entry',minute:511,sequence:2 }),{ code:'station' });
  assert.equal(applied.state.minute,510);
  assert.deepEqual(empty().groups,{});
});

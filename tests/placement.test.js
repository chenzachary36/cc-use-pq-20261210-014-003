import assert from 'node:assert/strict';
import test from 'node:test';
import { slotFeasibility,alternativeChoices } from '../trail/availability.js';
import { reconciliation } from '../station/audit.js';
import { overview } from '../station/report.js';
import { alternatives,desk,placements,visitor } from '../station/views.js';
import { scenario } from './fixture.js';

function offer(session,id,fields) {
  return session.step('offer',{ station:'control',id,youngest:session.state().groups[id].youngest,
    minute:session.state().minute,...fields });
}
function accept(session,id,offerId,minute=session.state().minute) {
  return session.step('accept',{ id,proof:session.proof(id),offer:offerId,minute });
}
function decline(session,id,offerId) {
  return session.step('decline',{ id,proof:session.proof(id),offer:offerId,minute:session.state().minute });
}

test('替代候选沿用年龄、时段和现场容量核对，未确认候选不占容量也不能放行',() => {
  const session=scenario();
  const team=session.reserve('ridge','early',5,{ youngest:20 });
  session.alert('ridge',true,440);
  // 林荫短环容量 16，可容纳；蕨溪环道年龄 8 岁，本团最低 20 岁也可。
  assert.equal(slotFeasibility(session.state(),'grove','early',5,20).ok,true);
  const choices=alternativeChoices(session.state(),session.state().groups[team]);
  assert.equal(choices.find(row => row.id === 'fern').slots[0].ok,true);
  // 青石关闭，且不能把原步道当替代。
  assert.equal(choices.some(row => row.id === 'ridge'),false);
  // 运营岗以外不能发候选。
  session.reject('offer',{ id:team,route:'grove',slot:'early',people:5,minute:442 },'station',403);
  // 候选未确认：不占目标容量，入场台也看不到衍生团队。
  offer(session,team,{ route:'grove',slot:'early',people:3 });
  const before=session.state();
  assert.equal(before.offers[0].status,'pending');
  assert.equal(desk(before,'entry').eligible.some(row => row.source === team),false);
  assert.equal(desk(before,'entry').eligible.filter(row => row.id === team).length,1);
  // 年龄不满足：另建林荫团（最低 6 岁），青石要求 12 岁。
  const kids=session.reserve('grove','early',4,{ youngest:6 });
  session.alert('grove',true,443);
  session.reject('offer',{ station:'control',id:kids,route:'ridge',slot:'early',people:4,
    youngest:6,minute:444 },'age');
  // 替代时段已过：林荫 late 最晚 690，重开林荫后 700 分钟已停止预约。
  session.alert('grove',false,445);
  session.reject('offer',{ station:'control',id:team,route:'grove',slot:'late',people:5,
    youngest:20,minute:700 },'late');
  // 替代步道关闭：再关林荫后发候选即被拒。
  session.alert('grove',true,446);
  session.reject('offer',{ station:'control',id:team,route:'grove',slot:'late',people:5,
    youngest:20,minute:447 },'closure');
  // 原步道开放时不需要替代安排：重开林荫后新预约一条晚场，对开放的蕨溪发候选被拒。
  session.alert('grove',false,448);
  const open=session.reserve('grove','late',2);
  session.reject('offer',{ station:'control',id:open,route:'fern',slot:'late',people:2,
    youngest:20,minute:449 },'closure');
  // 容量不足：占满蕨溪 early（容量 12）后，关闭中的林荫团无法拿到蕨溪候选。
  session.reserve('fern','early',6);
  session.reserve('fern','early',6);
  const crowded=session.reserve('grove','late',4);
  session.alert('grove',true,450);
  session.reject('offer',{ station:'control',id:crowded,route:'grove',slot:'early',people:4,
    youngest:20,minute:452 },'route');
  session.reject('offer',{ station:'control',id:crowded,route:'fern',slot:'early',people:1,
    youngest:20,minute:453 },'capacity');
});

test('接受候选生成衍生放行承诺，同号其余候选失效，每号仅一份有效承诺',() => {
  const session=scenario();
  const team=session.reserve('ridge','early',5,{ youngest:20 });
  session.alert('ridge',true,450);
  const first=offer(session,team,{ route:'grove',slot:'early',people:5 }).offer;
  const second=offer(session,team,{ route:'fern',slot:'early',people:5 }).offer;
  const receipt=accept(session,team,first,451);
  assert.equal(receipt.derived.startsWith('T'),true);
  const state=session.state();
  assert.equal(state.offers.find(row => row.id === first).status,'accepted');
  assert.equal(state.offers.find(row => row.id === second).status,'void');
  // 接受过的候选不能重复接受，已失效候选也不能接受。
  session.reject('accept',{ id:team,proof:session.proof(team),offer:first,minute:452 },'phase');
  session.reject('accept',{ id:team,proof:session.proof(team),offer:second,minute:452 },'phase');
  // 原号已整体安置，不能再发新候选。
  session.reject('offer',{ station:'control',id:team,route:'grove',slot:'late',people:5,
    youngest:20,minute:452 },'phase');
  const derived=state.groups[receipt.derived];
  assert.equal(derived.source,team);
  assert.equal(derived.route,'grove');
  assert.equal(derived.people,5);
  assert.equal(derived.proof,state.groups[team].proof);
  assert.equal(state.groups[team].phase,'placed');
  assert.deepEqual(state.groups[team].placements,[derived.id]);
  // 凭证页能看到原预约、已获安置和仍待安排的区别。
  const page=visitor(state,team,session.proof(team));
  assert.equal(page.phase,'placed');
  assert.deepEqual([page.placed,page.waiting],[5,0]);
  assert.equal(page.derived[0].id,derived.id);
  assert.equal(page.offers.find(row => row.id === first).statusText,'已接受');
  // 衍生团队进入入场台待办，原号不再占用原步道的有效预约计数。
  const eligible=desk(state,'entry').eligible.map(row => row.id);
  assert.ok(eligible.includes(derived.id));
  assert.ok(!eligible.includes(team));
});

test('部分安置保留原号余数，容量变化与原步道重开按最新现场状态复核',() => {
  const session=scenario();
  // 占满蕨溪环道 early 的 12 个名额。
  const blocker=session.reserve('fern','early',6);
  session.reserve('fern','early',6);
  const team=session.reserve('ridge','early',4,{ youngest:20 });
  session.alert('ridge',true,460);
  // 蕨溪满员，候选核对不通过。
  session.reject('offer',{ station:'control',id:team,route:'fern',slot:'early',people:4,
    youngest:20,minute:461 },'capacity');
  // 林荫可部分安置 3 人。
  const partial=offer(session,team,{ route:'grove',slot:'early',people:3 }).offer;
  const receipt=accept(session,team,partial,462);
  const state=session.state();
  assert.equal(receipt.partial,true);
  assert.equal(state.groups[team].phase,'held');
  assert.deepEqual([visitor(state,team,session.proof(team)).placed,
    visitor(state,team,session.proof(team)).waiting],[3,1]);
  // 剩余 1 人发蕨溪晚场候选（早场仍满）；候选发出与接受都按当时现场容量复核。
  const fernOffer=offer(session,team,{ route:'fern',slot:'late',people:1 }).offer;
  const second=accept(session,team,fernOffer,464);
  assert.equal(session.state().groups[team].phase,'placed');
  assert.equal(session.state().groups[second.derived].route,'fern');
  assert.equal(session.state().groups[second.derived].slot,'late');
  // 原步道重开后，未接受候选的原号可按原预约直接入场（另开一条蕨溪晚场演示）。
  const reopen=session.reserve('fern','late',2);
  session.alert('fern',true,466);
  const candidate=offer(session,reopen,{ route:'grove',slot:'late',people:2 }).offer;
  session.alert('fern',false,470);
  session.admit(reopen,720);
  assert.equal(session.state().groups[reopen].phase,'inside');
  // 已入场后候选不能再接受。
  session.reject('accept',{ id:reopen,proof:session.proof(reopen),offer:candidate,minute:721 },'phase');
});

test('承诺候选后名额被占，接受时按最新现场状态拒绝且原预约不变',() => {
  const session=scenario();
  const team=session.reserve('ridge','early',4,{ youngest:20 });
  session.alert('ridge',true,465);
  const candidate=offer(session,team,{ route:'grove',slot:'early',people:4 }).offer;
  // 候选发出后，其他预约把林荫 early 剩余名额占到不足 4 人。
  for (let i=0;i<4;i++) session.reserve('grove','early',4);
  assert.equal(session.reject('accept',
    { id:team,proof:session.proof(team),offer:candidate,minute:466 },'capacity'),undefined);
  assert.equal(session.state().groups[team].phase,'held');
  assert.equal(session.state().offers.find(row => row.id === candidate).status,'pending');
});

test('住户婉拒与运营撤回只关闭候选，不改变原预约和在途计数',() => {
  const session=scenario();
  const inside=session.reserve('ridge','early',3);
  const waiting=session.reserve('ridge','late',4);
  session.admit(inside,510);
  session.alert('ridge',true,520);
  const a=offer(session,waiting,{ route:'grove',slot:'late',people:4 }).offer;
  decline(session,waiting,a);
  assert.equal(session.state().offers[0].status,'declined');
  const b=offer(session,waiting,{ route:'fern',slot:'late',people:4 }).offer;
  session.step('withdraw',{ station:'control',offer:b,minute:521 });
  assert.equal(session.state().offers.find(row => row.id === b).status,'withdrawn');
  session.reject('withdraw',{ station:'control',offer:b,minute:522 },'phase');
  // 原预约仍是 held，在途团队计数不变，归还办理不受影响。
  assert.equal(session.state().groups[waiting].phase,'held');
  assert.equal(overview(session.state()).totals.inside,3);
  session.returned(inside,530,'early');
  assert.equal(overview(session.state()).totals.inside,0);
  // 关闭中仍待安排团队出现在运营安置板，候选状态齐全。
  const board=placements(session.state());
  assert.equal(board.waiting.map(row => row.id).includes(waiting),true);
  assert.deepEqual(board.offers.map(row => row.status),['declined','withdrawn']);
});

test('分时核对与凭证投影解释原预约、已获安置和仍待安排，凭证不串号',() => {
  const session=scenario();
  const team=session.reserve('ridge','early',6,{ youngest:20 });
  session.alert('ridge',true,480);
  const offerId=offer(session,team,{ route:'grove',slot:'early',people:4 }).offer;
  accept(session,team,offerId,481);
  const state=session.state();
  const ridge=reconciliation(state,'ridge').routes[0];
  assert.equal(ridge.slots[0].reserved,6);
  assert.equal(ridge.slots[0].placed,4);
  assert.equal(ridge.slots[0].waiting,2);
  const grove=reconciliation(state,'grove').routes[0];
  // 衍生团队计入林荫的有效预约，且占用林荫容量。
  assert.equal(grove.slots[0].valid,4);
  const report=overview(state);
  const ridgeRow=report.routes.find(row => row.id === 'ridge');
  assert.equal(ridgeRow.placed,4);
  assert.equal(ridgeRow.waiting,2);
  // 替代视图需要本人凭证，且包含完整候选可行性数据。
  assert.throws(() => alternatives(state,team,'wrong-proof'),{ code:'proof' });
  const view=alternatives(state,team,session.proof(team));
  assert.equal(view.routes.length,2);
  assert.ok(view.routes.every(row => row.slots.every(slot => typeof slot.ok === 'boolean')));
  assert.equal(view.offers[0].status,'accepted');
  // 衍生号用同一凭证可查，外人不可查。
  const derived=state.groups[team].placements[0];
  assert.equal(visitor(state,derived,session.proof(team)).source,team);
  assert.throws(() => visitor(state,derived,'other-proof'),{ code:'proof' });
});

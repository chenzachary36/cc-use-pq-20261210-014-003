import { routes,slotOf } from './catalog.js';
import { integer,lookup,verify } from './guards.js';
export function minutes(slot,at) {
  return {
    reservable:at <= slot.last,
    admission:at >= slot.start && at <= slot.last,
    ended:at > slot.end,
  };
}
export function currentHold(group,at) {
  const slot=slotOf(group.route,group.slot);
  return group.phase === 'held' && at <= slot.last;
}
export function occupied(group,at) {
  return group.phase === 'inside' || currentHold(group,at);
}
export function isClosed(state,route) {
  lookup(routes,route,'步道');
  return state.closures[route]?.closed ?? false;
}
export function headcount(state,route,slot,at=state.minute) {
  const all=Object.values(state.groups);
  const relevant=all.filter(group => group.route === route);
  const held=relevant.filter(group => group.slot === slot && currentHold(group,at));
  const inside=relevant.filter(group => group.phase === 'inside');
  const waiting=held.reduce((sum,g) => sum+g.people,0);
  const onTrail=inside.reduce((sum,g) => sum+g.people,0);
  return { waiting,onTrail,remaining:Math.max(0,routes[route].limit-waiting-onTrail) };
}
export function choices(state) {
  return Object.entries(routes).map(([id,route]) => {
    const closed=isClosed(state,id);
    return {
      id,title:route.title,age:route.age,limit:route.limit,briefing:route.briefing,closed,
      notice:state.closures[id]?.reason ?? null,
      slots:route.slots.map(slot => ({
        ...slot,...headcount(state,id,slot.id),available:!closed && minutes(slot,state.minute).reservable,
      })),
    };
  });
}
export function checkReserve(state,raw) {
  const route=lookup(routes,raw.route,'步道');
  const slot=slotOf(raw.route,raw.slot);
  verify(slot,'slot','请选择有效预约时段',404);
  const people=integer(raw.people,1,6,'团队人数');
  integer(raw.youngest,0,120,'最低年龄');
  verify(raw.youngest >= route.age,'age','成员不满足本演练步道年龄要求');
  verify(raw.confirmed === true,'briefing','请确认开放和安全告知');
  verify(!isClosed(state,raw.route),'closure','步道暂缓预约',409);
  verify(minutes(slot,raw.minute).reservable,'late','预约时段已过',409);
  const now=headcount(state,raw.route,raw.slot,raw.minute);
  verify(people <= now.remaining,'capacity','当前剩余名额不足',409,now);
}
// 替代名额候选只按年龄、时段与现场容量核对；候选未被接受前不占用容量。
export function slotFeasibility(state,routeId,slotId,people,youngest,at=state.minute) {
  const route=routes[routeId];
  const slot=slotOf(routeId,slotId);
  if (isClosed(state,routeId)) return { ok:false,reason:'替代步道当前关闭' };
  if (!slot || !minutes(slot,at).reservable) return { ok:false,reason:'该时段已停止预约' };
  if (youngest < route.age) return { ok:false,reason:'最低年龄 '+route.age+' 岁，本团不适合' };
  const room=headcount(state,routeId,slotId,at);
  if (people > room.remaining) return { ok:false,reason:'剩余名额 '+room.remaining+' 位，只够安置部分成员' };
  return { ok:true,reason:'可安置 '+people+' 人',remaining:room.remaining };
}
export function checkOffer(state,raw) {
  const group=lookup(state.groups,raw.id,'预约');
  verify(group.source === null,'phase','此号是安置衍生团队，不再发放候选',409);
  verify(group.phase === 'held','phase','只有仍待安排的有效预约可提供替代',409);
  verify(isClosed(state,group.route),'closure','原步道处于开放状态，无需替代安排',409);
  const target=lookup(routes,raw.route,'步道');
  verify(raw.route !== group.route,'route','替代步道需与原步道不同',409);
  const slot=slotOf(raw.route,raw.slot);
  verify(slot,'slot','请选择有效预约时段',404);
  const people=integer(raw.people,1,group.people,'安置人数');
  integer(raw.youngest,0,120,'最低年龄');
  verify(raw.youngest === group.youngest,'age','替代团队须沿用原预约最低年龄',409);
  verify(raw.youngest >= target.age,'age','成员不满足替代步道年龄要求');
  verify(minutes(slot,raw.minute).reservable,'late','替代时段已过',409);
  verify(!isClosed(state,raw.route),'closure','替代步道当前关闭',409);
  const live=state.offers.filter(offer => offer.source === group.id
    && offer.route === raw.route && offer.slot === raw.slot
    && (offer.status === 'pending' || offer.status === 'accepted'));
  verify(live.length === 0,'duplicate','该替代时段已有候选或承诺',409);
  const room=headcount(state,raw.route,raw.slot,raw.minute);
  verify(people <= room.remaining,'capacity','替代剩余名额不足',409,room);
}
export function alternativeChoices(state,group,at=state.minute) {
  return Object.keys(routes).filter(id => id !== group.route).map(id => ({
    id,title:routes[id].title,age:routes[id].age,limit:routes[id].limit,closed:isClosed(state,id),
    slots:routes[id].slots.map(slot => ({
      id:slot.id,start:slot.start,last:slot.last,end:slot.end,
      ...slotFeasibility(state,id,slot.id,group.people,group.youngest,at),
      ...headcount(state,id,slot.id,at),
    })),
  }));
}
export function checkEntry(state,group,at) {
  const slot=slotOf(group.route,group.slot);
  verify(minutes(slot,at).admission,'window','不在可放行的预约时间',409);
  verify(!isClosed(state,group.route),'closure','当前步道关闭，暂缓进入',409);
  const { onTrail }=headcount(state,group.route,group.slot,at);
  verify(onTrail+group.people <= routes[group.route].limit,'capacity','仍有在途人员，请等归还后办理',409);
}
export function nextStatus(group,at) {
  if (group.phase === 'held' && !currentHold(group,at)) return 'expired';
  return group.phase;
}

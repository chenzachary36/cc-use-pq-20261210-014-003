import { createHash } from 'node:crypto';
import { routes } from '../trail/catalog.js';
import { checkEntry,checkOffer,checkReserve,nextStatus,slotFeasibility } from '../trail/availability.js';
import { integer,lookup,token,verify,words } from '../trail/guards.js';

export const digest=value => createHash('sha256').update(value).digest('hex');
export const empty=() => ({ groups:{},closures:{},offers:[],sequence:0,minute:420,next:1,offerSeq:1,events:[] });

export function owned(state,id,proof) {
  const group=lookup(state.groups,id,'预约');
  verify(typeof proof === 'string' && digest(proof) === group.proof,'proof','预约凭证不匹配',403);
  return group;
}

function reserve(state,raw) {
  checkReserve(state,raw);
  const id='T'+String(state.next++).padStart(4,'0');
  const group={
    id,proof:digest(token(raw.proof)),route:raw.route,slot:raw.slot,people:raw.people,
    youngest:raw.youngest,contact:words(raw.contact,'团队简称',40),
    phase:'held',reserved:raw.minute,admitted:null,returned:null,cancelled:null,
    admissionNote:null,returnNote:null,returnReason:null,
    source:null,placements:[],
  };
  state.groups[id]=group;
  return group;
}
function offer(state,raw) {
  verify(raw.station === 'control','station','仅运营岗可提供替代名额',403);
  checkOffer(state,raw);
  const id='O'+String(state.offerSeq++).padStart(4,'0');
  state.offers.push({
    id,source:raw.id,route:raw.route,slot:raw.slot,people:raw.people,
    youngest:raw.youngest,status:'pending',minute:raw.minute,
  });
  return { id:raw.id,route:raw.route,slot:raw.slot,phase:'pending',people:raw.people,offer:id };
}
function acceptOffer(state,raw) {
  const group=owned(state,raw.id,raw.proof);
  const candidate=state.offers.find(item => item.id === raw.offer);
  verify(candidate,'missing','没有此替代候选',404);
  verify(candidate.source === group.id,'proof','候选不属于本预约',403);
  verify(candidate.status === 'pending','phase','候选已不能接受',409);
  verify(group.source === null && group.phase === 'held','phase','原预约已不能安排替代',409);
  const fit=slotFeasibility(state,candidate.route,candidate.slot,candidate.people,candidate.youngest,raw.minute);
  verify(fit.ok,'capacity','替代名额已变化：'+fit.reason,409,fit);
  for (const item of state.offers) {
    if (item.source === group.id && item.status === 'pending' && item.id !== candidate.id) item.status='void';
  }
  candidate.status='accepted';
  const id='T'+String(state.next++).padStart(4,'0');
  state.groups[id]={
    id,proof:group.proof,route:candidate.route,slot:candidate.slot,people:candidate.people,
    youngest:candidate.youngest,contact:group.contact,
    phase:'held',reserved:raw.minute,admitted:null,returned:null,cancelled:null,
    admissionNote:null,returnNote:null,returnReason:null,
    source:group.id,placements:[],
  };
  group.placements.push(id);
  const placedNow=group.placements.reduce((sum,name) => sum+state.groups[name].people,0);
  const partial=placedNow < group.people;
  if (!partial) group.phase='placed';
  return { id:group.id,route:candidate.route,slot:candidate.slot,
    phase:partial ? 'held':'placed',people:candidate.people,offer:candidate.id,derived:id,partial };
}
function declineOffer(state,raw) {
  const group=owned(state,raw.id,raw.proof);
  const candidate=state.offers.find(item => item.id === raw.offer);
  verify(candidate,'missing','没有此替代候选',404);
  verify(candidate.source === group.id,'proof','候选不属于本预约',403);
  verify(candidate.status === 'pending','phase','候选已不能婉拒',409);
  candidate.status='declined';
  return { id:group.id,route:null,slot:null,phase:'declined',people:candidate.people,offer:candidate.id };
}
function withdrawOffer(state,raw) {
  verify(raw.station === 'control','station','仅运营岗可撤回候选',403);
  const candidate=state.offers.find(item => item.id === raw.offer);
  verify(candidate,'missing','没有此替代候选',404);
  verify(candidate.status === 'pending','phase','只有待确认候选可撤回',409);
  candidate.status='withdrawn';
  return { id:candidate.source,route:null,slot:null,phase:'withdrawn',people:candidate.people,offer:candidate.id };
}
function cancel(state,raw) {
  const group=owned(state,raw.id,raw.proof);
  verify(nextStatus(group,raw.minute) === 'held','phase','预约已不能取消',409);
  group.phase='cancelled';
  group.cancelled=raw.minute;
  return group;
}
function admit(state,raw) {
  const group=lookup(state.groups,raw.id,'预约');
  verify(group.phase === 'held','phase','预约已办理或取消',409);
  verify(raw.station === 'entry','station','请由入场岗位确认',403);
  verify(raw.people === group.people,'count','现场人数与预约不一致',409);
  checkEntry(state,group,raw.minute);
  group.phase='inside';
  group.admitted=raw.minute;
  group.admissionNote=words(raw.note,'现场核验说明');
  return group;
}
function returnGroup(state,raw) {
  const group=lookup(state.groups,raw.id,'预约');
  verify(group.phase === 'inside','phase','尚未入场或已经归还',409);
  verify(raw.station === 'return','station','请由归还岗位确认',403);
  verify(raw.people === group.people,'count','须确认全部人员归还',409);
  verify(['normal','early'].includes(raw.reason),'reason','请选择归还情形');
  group.phase='returned';
  group.returned=raw.minute;
  group.returnReason=raw.reason;
  group.returnNote=words(raw.note,'归还现场说明');
  return group;
}
function alert(state,raw) {
  lookup(routes,raw.route,'步道');
  verify(raw.station === 'control','station','仅运营岗可调整开放状态',403);
  verify(typeof raw.closed === 'boolean','closure','请选择开放状态');
  const previous=state.closures[raw.route]?.closed ?? false;
  verify(previous !== raw.closed,'phase','步道已是这个状态',409);
  state.closures[raw.route]={ closed:raw.closed,minute:raw.minute,reason:words(raw.note,'开放说明') };
  return { route:raw.route,id:null,phase:raw.closed ? 'closed':'open',people:0 };
}
function tick(state,raw) {
  verify(raw.station === 'control','station','仅运营岗可推进演练时钟',403);
  return { route:null,id:null,phase:'clock',people:0 };
}
const handlers={ reserve,cancel,admit,return:returnGroup,alert,tick,offer,accept:acceptOffer,decline:declineOffer,withdraw:withdrawOffer };

export function transition(before,raw) {
  verify(raw.sequence === before.sequence,'stale','现场状态已更新，请刷新',409,{ sequence:before.sequence });
  integer(raw.minute,before.minute,1440,'演练分钟');
  const handler=lookup(handlers,raw.action,'办理动作');
  const state=structuredClone(before);
  const item=handler(state,raw);
  state.minute=raw.minute;
  const sequence=++state.sequence;
  state.events.push({
    sequence,action:raw.action,id:item.id,route:item.route,slot:item.slot ?? null,
    phase:item.phase,people:item.people,minute:raw.minute,station:raw.station ?? 'visitor',
    offer:item.offer ?? null,
    note:raw.action === 'alert' ? state.closures[item.route].reason
      : raw.action === 'admit' ? state.groups[item.id]?.admissionNote
      : raw.action === 'return' ? state.groups[item.id]?.returnNote : null,
  });
  return { state,receipt:{ sequence,id:item.id,phase:item.phase,minute:raw.minute,
    ...(item.offer ? { offer:item.offer }:{}),...(item.derived ? { derived:item.derived,partial:item.partial }:{}) } };
}

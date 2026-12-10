import { routes,slotOf } from '../trail/catalog.js';
import { isClosed,minutes } from '../trail/availability.js';

export function entryReadiness(state,group) {
  const slot=slotOf(group.route,group.slot);
  const timing=minutes(slot,state.minute);
  const waiting=Object.values(state.groups).filter(row => row.route === group.route && row.phase === 'inside')
    .reduce((sum,row) => sum+row.people,0);
  const remaining=Math.max(0,routes[group.route].limit-waiting);
  if (isClosed(state,group.route)) return { ready:false,reason:'当前关闭',remaining };
  if (timing.ended || state.minute > slot.last) return { ready:false,reason:'已过放行时间',remaining };
  if (!timing.admission) return { ready:false,reason:'等候放行时段',remaining };
  if (remaining < group.people) return { ready:false,reason:'等候现场归还',remaining };
  return { ready:true,reason:'当前可核验',remaining };
}
export function returnReadiness(state,group) {
  const deadline=slotOf(group.route,group.slot).end;
  const late=Math.max(0,state.minute-deadline);
  return { ready:true,reason:late ? '逾期 '+late+' 分钟' : '尚在归还时限内',late };
}

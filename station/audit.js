import { routes,slotOf } from '../trail/catalog.js';
import { currentHold } from '../trail/availability.js';

// A frozen inspection checks capacity and abandoned reservations separately.
function intervals(state,id) {
  const appointments=Object.values(state.groups).filter(group => group.route === id);
  return routes[id].slots.map(slot => {
    const assigned=appointments.filter(row => row.slot === slot.id);
    const sum=group => group.reduce((total,row) => total+row.people,0);
    const valid=assigned.filter(row => currentHold(row,state.minute));
    const entered=assigned.filter(row => row.admitted !== null);
    const exited=assigned.filter(row => row.returned !== null);
    const outstanding=entered.filter(row => row.returned === null);
    const unclaimed=assigned.filter(row => row.phase === 'held' && !currentHold(row,state.minute));
    // 原预约、已获安置（衍生到替代步道的人数）与仍待安排分别核对。
    const placedIds=new Set(assigned.filter(row => row.source === null).flatMap(row => row.placements));
    const placed=[...placedIds].map(name => state.groups[name]).filter(Boolean)
      .reduce((total,row) => total+row.people,0);
    const waiting=Math.max(0,sum(valid.filter(row => row.source === null))-placed);
    return {
      id:slot.id,start:slot.start,last:slot.last,end:slot.end,
      reserved:sum(assigned),valid:sum(valid),placed,waiting,entered:sum(entered),exited:sum(exited),
      outstanding:sum(outstanding),expired:sum(unclaimed),
      cancelled:sum(assigned.filter(row => row.phase === 'cancelled')),
    };
  });
}
function reconcile(state,id) {
  const groups=Object.values(state.groups).filter(row => row.route === id);
  const movements=state.events.filter(row => row.route === id && ['admit','return'].includes(row.action));
  let running=0;
  let peak=0;
  const entries=[];
  for (const event of movements) {
    running+=event.action === 'admit' ? event.people:-event.people;
    peak=Math.max(peak,running);
    entries.push({ sequence:event.sequence,id:event.id,minute:event.minute,people:event.people,
      action:event.action,running });
  }
  const stillInside=groups.filter(row => row.phase === 'inside').reduce((sum,row) => sum+row.people,0);
  const late=groups.filter(row => row.phase === 'returned' && row.returned > slotOf(id,row.slot).end)
    .map(row => ({ id:row.id,people:row.people,delay:row.returned-slotOf(id,row.slot).end }));
  return { id,title:routes[id].title,stillInside,running,peak,consistent:stillInside === running,
    returnedLate:late,slots:intervals(state,id),entries };
}
export function reconciliation(state,route) {
  const ids=route ? [route]:Object.keys(routes);
  return { sequence:state.sequence,minute:state.minute,routes:ids.map(id => reconcile(state,id)) };
}

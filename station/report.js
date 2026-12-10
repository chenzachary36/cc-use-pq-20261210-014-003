import { routes,slotOf } from '../trail/catalog.js';
import { currentHold,isClosed } from '../trail/availability.js';

function counts(state,rows) {
  const all=Object.values(state.groups);
  const sum=items => items.reduce((total,item) => total+item.people,0);
  const held=rows.filter(group => currentHold(group,state.minute));
  const inside=rows.filter(group => group.phase === 'inside');
  const returned=rows.filter(group => group.phase === 'returned');
  const late=inside.filter(group => state.minute > slotOf(group.route,group.slot).end);
  // 已获安置按原预约号统计：衍生团队可能落在其他步道，需从全量团体中取数。
  const sourceGroups=rows.filter(group => group.source === null);
  const placedIds=new Set(sourceGroups.flatMap(group => group.placements));
  const placed=sum([...placedIds].map(id => all.find(group => group.id === id)).filter(Boolean));
  const waiting=sum(sourceGroups.filter(group => currentHold(group,state.minute)))-placed;
  return {
    booked:sum(rows),held:sum(held),inside:sum(inside),returned:sum(returned),placed,waiting:Math.max(0,waiting),
    expired:sum(rows.filter(group => group.phase === 'held' && !currentHold(group,state.minute))),
    cancelled:sum(rows.filter(group => group.phase === 'cancelled')),late:sum(late),
    lateGroups:late.length,early:sum(returned.filter(group => group.returnReason === 'early')),
  };
}
export function overview(state) {
  const values=Object.values(state.groups);
  return {
    sequence:state.sequence,minute:state.minute,totals:counts(state,values),
    routes:Object.entries(routes).map(([id,route]) => ({
      id,title:route.title,closed:isClosed(state,id),...counts(state,values.filter(group => group.route === id)),
    })),
  };
}
export function pending(state,route) {
  const groups=Object.values(state.groups).filter(group => group.phase === 'inside'
    && (!route || group.route === route));
  const rows=groups.map(group => {
    const end=slotOf(group.route,group.slot).end;
    return { id:group.id,title:routes[group.route].title,people:group.people,admitted:group.admitted,end,
      elapsed:state.minute-group.admitted,late:Math.max(0,state.minute-end),closed:isClosed(state,group.route) };
  }).sort((a,b) => Number(b.closed)-Number(a.closed) || b.late-a.late || a.admitted-b.admitted);
  return { sequence:state.sequence,minute:state.minute,rows };
}
export function series(state,route) {
  const records=state.events.filter(event => !route || event.route === route);
  const bins=[];
  let inside=0;
  for (let start=420;start<=state.minute;start+=15) {
    const within=records.filter(event => event.minute >= start && event.minute < start+15);
    const added=within.filter(event => event.action === 'admit').reduce((sum,event) => sum+event.people,0);
    const removed=within.filter(event => event.action === 'return').reduce((sum,event) => sum+event.people,0);
    const previous=inside;
    inside+=added-removed;
    bins.push({ start,added,removed,before:previous,after:inside });
  }
  return { sequence:state.sequence,minute:state.minute,route:route ?? null,bins };
}
const csvValue=value => '"'+String(value ?? '').replaceAll('"','""')+'"';
export function csv(state) {
  const report=overview(state);
  const rows=[
    ['核对版次',report.sequence,'演练分钟',report.minute],
    ['步道','预约人次','预约有效','在途','已归还','已获安置','仍待安排','提前折返','逾期未归还','过期未放行','取消'],
    ...report.routes.map(row => [row.title,row.booked,row.held,row.inside,row.returned,row.placed,row.waiting,
      row.early,row.late,row.expired,row.cancelled]),
  ];
  return '\ufeff'+rows.map(row => row.map(csvValue).join(',')).join('\r\n')+'\r\n';
}

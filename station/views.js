import { routes,labels,offerLabels,slotOf } from '../trail/catalog.js';
import { alternativeChoices,choices,isClosed,nextStatus } from '../trail/availability.js';
import { entryReadiness,returnReadiness } from './checkpoint.js';
import { owned } from './operations.js';
import { integer,lookup } from '../trail/guards.js';

function basic(group,at) {
  const phase=nextStatus(group,at);
  const route=routes[group.route];
  const slot=slotOf(group.route,group.slot);
  return {
    id:group.id,route:group.route,title:route.title,slot:group.slot,
    window:{ start:slot.start,last:slot.last,end:slot.end },
    phase,status:labels[phase],people:group.people,reserved:group.reserved,
    admitted:group.admitted,returned:group.returned,cancelled:group.cancelled,
    returnReason:group.returnReason,
  };
}
function offerView(state,offer) {
  const route=routes[offer.route];
  const slot=slotOf(offer.route,offer.slot);
  return {
    id:offer.id,route:offer.route,title:route.title,slot:offer.slot,people:offer.people,
    status:offer.status,statusText:offerLabels[offer.status],
    window:{ start:slot.start,last:slot.last,end:slot.end },
  };
}
function placementSummary(state,group) {
  const offers=state.offers.filter(offer => offer.source === group.id).map(offer => offerView(state,offer));
  const derived=group.placements.map(id => {
    const row=state.groups[id];
    return { id,route:row.route,title:routes[row.route].title,slot:row.slot,people:row.people,
      phase:nextStatus(row,state.minute),status:labels[nextStatus(row,state.minute)] };
  });
  const placed=derived.reduce((sum,row) => sum+row.people,0);
  return { placed,waiting:group.people-placed,offers,derived };
}
export function home(state) {
  return { sequence:state.sequence,minute:state.minute,routes:choices(state) };
}
export function visitor(state,id,proof) {
  const group=owned(state,id,proof);
  return {
    sequence:state.sequence,minute:state.minute,...basic(group,state.minute),
    closed:isClosed(state,group.route),notice:state.closures[group.route]?.reason ?? null,
    contact:group.contact,source:group.source,
    ...(group.source === null ? placementSummary(state,group):{}),
  };
}
export function alternatives(state,id,proof) {
  const group=owned(state,id,proof);
  return {
    sequence:state.sequence,minute:state.minute,id:group.id,
    people:group.people,youngest:group.youngest,closed:isClosed(state,group.route),
    routes:alternativeChoices(state,group),offers:placementSummary(state,group).offers,
  };
}
export function placements(state) {
  const waiting=Object.values(state.groups)
    .filter(group => group.source === null && group.phase === 'held' && isClosed(state,group.route))
    .map(group => ({ ...basic(group,state.minute),contact:group.contact,
      youngest:group.youngest,...placementSummary(state,group) }));
  return {
    sequence:state.sequence,minute:state.minute,waiting,
    offers:state.offers.map(offer => ({ ...offerView(state,offer),
      sourceContact:state.groups[offer.source]?.contact ?? null })),
    routes:Object.entries(routes).map(([id,route]) => ({ id,title:route.title,age:route.age,
      limit:route.limit,closed:isClosed(state,id),
      slots:route.slots.map(slot => ({ id:slot.id,start:slot.start,last:slot.last,end:slot.end })) })),
  };
}
export function desk(state,mode) {
  const groups=Object.values(state.groups).map(group => ({
    ...basic(group,state.minute),contact:group.contact,source:group.source,
    closed:isClosed(state,group.route),readiness:mode === 'entry' ? entryReadiness(state,group):returnReadiness(state,group),
  }));
  return {
    sequence:state.sequence,minute:state.minute,
    eligible:groups.filter(group => group.phase === (mode === 'entry' ? 'held':'inside')),
    routes:choices(state).map(({ id,title,closed }) => ({ id,title,closed })),
  };
}
export function record(state,id) {
  const group=lookup(state.groups,id,'预约');
  return {
    sequence:state.sequence,minute:state.minute,...basic(group,state.minute),
    contact:group.contact,youngest:group.youngest,source:group.source,
    admissionNote:group.admissionNote,returnNote:group.returnNote,
  };
}
export function evidence(state,{ id,after=0,size=12 }) {
  integer(after,0,state.sequence,'起点');
  integer(size,1,40,'页长');
  if (id) lookup(state.groups,id,'预约');
  const rows=state.events.filter(event => event.sequence > after && (!id || event.id === id));
  const selected=rows.slice(0,size);
  return { sequence:state.sequence,rows:selected,next:rows.length > size ? selected.at(-1).sequence : null };
}

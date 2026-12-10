import { button,clock,el,label,metric,pick,status,table } from './elements.js';
import { params,read } from './channel.js';

function detailed(route) {
  return el('section',{},el('h3',{},route.title),
    metric([['现场峰值',route.peak],['在途事实',route.stillInside],['事件在途',route.running],['核对',route.consistent ? '一致':'待查']]),
    table('分段名额核对',['开始','截止放行','有效预约','已获安置','仍待安排','入场','归还','在途','过期','取消'],
      route.slots.map(row => [clock(row.start),clock(row.last),row.valid,row.placed,row.waiting,
        row.entered,row.exited,row.outstanding,row.expired,row.cancelled])),
    route.returnedLate.length ? table('已经归还的超时记录',['预约号','人数','超时分钟'],
      route.returnedLate.map(row => [row.id,row.people,row.delay])):status('没有超时归还记录。'));
}
export async function showReconciliation(root,version,routes,signal) {
  const selection=pick('route',routes.map(row => [row.id,row.title]));
  const area=el('div');
  const events=el('div');
  const reveal=button('核对逐次入离场');
  let serial=0;
  let report;
  async function load() {
    const turn=++serial;
    reveal.hidden=true;
    events.replaceChildren();
    try {
      const value=await read('reconcile?'+params({ version,route:selection.value }),{ signal });
      if (signal.aborted || turn !== serial) return;
      report=value.routes[0];
      area.replaceChildren(detailed(report));
      reveal.hidden=false;
    } catch(error) {
      if (!signal.aborted && turn === serial) area.replaceChildren(status(error.message,true));
    }
  }
  reveal.addEventListener('click',() => {
    if (!report) return;
    events.replaceChildren(table('逐次入离场',['版次','预约号','时点','人数','动作','在途'],
      report.entries.map(row => [row.sequence,row.id,clock(row.minute),row.people,row.action === 'admit' ? '入场':'归还',row.running])));
  });
  selection.addEventListener('change',load);
  root.replaceChildren(el('h2',{},'名额与现场计数'),label('核验步道',selection),area,reveal,events);
  await load();
}

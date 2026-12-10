import { box,button,clock,el,form,label,metric,panel,pick,status,timeInput } from './elements.js';
import { params,read,refresher,transaction } from './channel.js';

const credentialKey='trail-ticket';
function credential() {
  try {
    const value=JSON.parse(sessionStorage.getItem(credentialKey) ?? 'null');
    return value && typeof value.id === 'string' && typeof value.proof === 'string' ? value : null;
  } catch { return null; }
}
function windowLabel(slot) {
  return clock(slot.start)+' 至 '+clock(slot.last)+' 放行 · '+slot.remaining+' 位可约';
}
function listCards(routes,select) {
  return el('div',{ class:'grid' },routes.map(route => {
    const choose=button('选择'+route.title);
    choose.addEventListener('click',() => select(route.id));
    choose.disabled=route.closed || route.slots.every(slot => !slot.available || !slot.remaining);
    return el('section',{ class:'group-card' },el('h2',{},route.title),
      el('p',{ class:route.closed ? 'notice':'tag' },route.closed ? '当前关闭':'当前开放'),
      el('p',{},'团队最低年龄 '+route.age+' 岁 · 现场容量 '+route.limit),
      ...route.slots.map(slot => el('p',{ class:'muted' },windowLabel(slot))),choose);
  }));
}
function reservePanel(data,route,send,signal) {
  const slots=route.slots.filter(row => row.available && row.remaining);
  if (!slots.length) return status('这个时段已不能预约，请选择另一个。',true);
  const current=pick('slot',slots.map(row => [row.id,windowLabel(row)]));
  const people=box('people',1,{ type:'number',min:1,max:Math.min(6,slots[0].remaining),required:true });
  const alert=el('p',{ class:'info' },'');
  const remaining=() => {
    const slot=slots.find(row => row.id === current.value);
    const limit=Math.min(6,slot.remaining);
    people.max=limit;
    if (Number(people.value) > limit) people.value=limit;
    alert.textContent='本时段余位 '+slot.remaining+' 人，最晚 '+clock(slot.last)+' 放行。';
  };
  current.addEventListener('change',remaining);
  remaining();
  const rules=button('查阅完整安全告知');
  const detail=el('div');
  rules.addEventListener('click',async () => {
    rules.disabled=true;
    try {
      const { showNotice }=await import('./notice.js');
      await showNotice(detail,route.id,signal);
      rules.hidden=true;
    } catch (error) {
      if (!signal.aborted) detail.replaceChildren(status(error.message,true));
    } finally { rules.disabled=false; }
  });
  const confirm=box('confirmed','yes',{ type:'checkbox',required:true });
  return panel(el('h2',{},'预约 '+route.title),el('p',{},route.briefing),rules,detail,alert,
    form([label('时段',current),el('div',{ class:'grid' },label('团队人数',people),
      label('最小年龄',box('youngest',route.age,{ type:'number',min:0,max:120,required:true })),
      label('现场分钟',timeInput(data.minute))),label('团队简称',box('contact','',{ maxlength:40,required:true })),
      label('已确认安全告知',confirm)],'确认预约',fields => send({
      action:'reserve',route:route.id,slot:fields.slot,people:Number(fields.people),youngest:Number(fields.youngest),
      contact:fields.contact,confirmed:fields.confirmed === 'yes',minute:Number(fields.minute),
      sequence:data.sequence,proof:crypto.randomUUID(),
    })));
}
function ticket(data,identity,send,clear,signal) {
  const buttons=[];
  const panels=[];
  if (data.phase === 'held') {
    const cancel=button('取消预约');
    cancel.addEventListener('click',() => send({
      action:'cancel',id:data.id,proof:identity.proof,minute:data.minute,sequence:data.sequence,
    }));
    buttons.push(cancel);
    if (data.closed) {
      const find=button('查替代方案');
      const alternate=el('div');
      find.addEventListener('click',async() => {
        find.disabled=true;
        try {
          const { showAlternatives }=await import('./alternatives.js');
          await showAlternatives(alternate,identity,signal,send);
        } catch (error) {
          if (!signal.aborted) alternate.replaceChildren(status(error.message,true));
        } finally { find.disabled=false; }
      });
      buttons.push(find);
      panels.push(alternate);
    }
  }
  if (['cancelled','expired','returned'].includes(data.phase)) {
    const another=button('开始新预约');
    another.addEventListener('click',clear);
    buttons.push(another);
  }
  const open=button('查阅步道告知');
  const notice=el('div');
  open.addEventListener('click',async() => {
    open.disabled=true;
    try {
      const { showNotice }=await import('./notice.js');
      await showNotice(notice,data.route,signal);
      open.hidden=true;
    } catch (error) {
      if (!signal.aborted) notice.replaceChildren(status(error.message,true));
    } finally { open.disabled=false; }
  });
  const derived=(data.derived ?? []).map(row => el('p',{ class:'tag' },
    row.id+' · '+row.title+' · '+row.people+' 人 · '+row.status));
  return panel(el('h2',{},data.status),el('p',{},data.contact+' · '+data.id+' · '+data.title),
    metric([['人数',data.people],['最晚放行',clock(data.window.last)],['约定归还',clock(data.window.end)],
      ['实际入场',clock(data.admitted)],['实际归还',clock(data.returned)]]),
    data.placed !== undefined ? metric([['原预约',data.people+' 人'],['已获安置',data.placed+' 人'],
      ['仍待安排',data.waiting+' 人']]):null,
    derived.length ? el('div',{},el('h3',{},'安置放行承诺'),...derived):null,
    data.closed ? el('p',{ class:'notice' },'步道暂缓开放。'+data.notice
      +(data.phase === 'held' ? ' 关闭期间可查看替代安排；原步道恢复开放后原预约仍按原时段办理。':'')) : null,
    el('div',{ class:'row' },buttons,open),notice,...panels);
}
export async function book(root,signal) {
  let identity=credential();
  let selected=null;
  let request=0;
  const feedback=el('div',{ 'aria-live':'polite' });
  const display=el('div');
  const selection=el('div');
  const sender=transaction({ signal,feedback,onReceipt:async(receipt,body) => {
    if (body.action === 'reserve') {
      identity={ id:receipt.id,proof:body.proof };
      sessionStorage.setItem(credentialKey,JSON.stringify(identity));
    }
    await refresh();
  }});
  async function refresh() {
    const turn=++request;
    if (identity) {
      const data=await read('visitor?'+params({ id:identity.id }),{ signal,headers:{ 'X-Visit-Proof':identity.proof } });
      if (signal.aborted || turn !== request) return;
      display.dataset.sequence=data.sequence;
      display.replaceChildren(ticket(data,identity,sender.run,clear,signal));
      selection.replaceChildren();
    } else {
      const data=await read('home',{ signal });
      if (signal.aborted || turn !== request) return;
      function show(id) {
        if (sender.unsettled()) return;
        selected=id;
        selection.replaceChildren(reservePanel(data,data.routes.find(route => route.id === id),sender.run,signal));
      }
      display.dataset.sequence=data.sequence;
      display.replaceChildren(listCards(data.routes,show));
      const usable=data.routes.find(route => route.id === selected && !route.closed);
      selection.replaceChildren();
      if (usable) show(usable.id);
    }
  }
  async function clear() {
    if (sender.unsettled()) return;
    identity=null;
    selected=null;
    sessionStorage.removeItem(credentialKey);
    try { await refresh(); } catch (error) { feedback.replaceChildren(status(error.message,true)); }
  }
  root.replaceChildren(el('h1',{},'归途步道服务台'),
    el('p',{ class:'muted' },'虚构步道，提供名额预约和安全归还演练。'),feedback,display,selection,
    refresher('刷新预约状态',signal,refresh,feedback));
  await refresh();
}

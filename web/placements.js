import { button,clock,el,form,label,pick,status,table } from './elements.js';
import { read } from './channel.js';

function slotName(slot) {
  return clock(slot.start)+'-'+clock(slot.last)+' 放行';
}
export async function showPlacements(root,send,signal) {
  const data=await read('placements',{ signal });
  if (signal.aborted) return;
  const offers=table('替代候选',['候选号','原号','简称','替代步道','时段','人数','状态'],
    data.offers.map(offer => [offer.id,offer.source,offer.sourceContact,offer.title,offer.slot,offer.people,offer.statusText]));
  const waiting=data.waiting.map(group => {
    const target=pick('route',data.routes.filter(route => route.id !== group.route)
      .map(route => [route.id,route.title+'（'+route.age+' 岁起）']));
    const slot=pick('slot',data.routes.find(route => route.id === target.value).slots
      .map(item => [item.id,slotName(item)]));
    target.addEventListener('change',() => {
      slot.replaceChildren(...data.routes.find(route => route.id === target.value).slots
        .map(item => el('option',{ value:item.id },slotName(item))));
    });
    const editor=el('div');
    const go=form([label('替代步道',target),label('替代时段',slot)],'承诺替代名额',values => {
      editor.replaceChildren(status('提交后等待住户在凭证页确认，候选不会提前占用名额。'));
      send({
        action:'offer',station:'control',id:group.id,route:values.route,slot:values.slot,
        people:group.people,youngest:group.youngest,minute:data.minute,sequence:data.sequence,
      });
    });
    const lines=group.offers.map(offer => el('p',{ class:offer.status === 'pending' ? 'tag':'muted' },
      offer.statusText+' · '+offer.title+' · '+offer.people+' 人'));
    return el('section',{},
      el('h3',{},group.id+' · '+group.contact),
      el('p',{},group.title+' · '+group.people+' 人 · 最低年龄 '+group.youngest+' 岁 · 已安置 '+group.placed+' 人 · 待安排 '+group.waiting+' 人'),
      lines.length ? el('div',{},...lines):status('尚无替代候选。'),go,editor);
  });
  const withdraw=data.offers.filter(offer => offer.status === 'pending').map(offer => {
    const item=button('撤回 '+offer.id);
    item.addEventListener('click',() => send({
      action:'withdraw',station:'control',offer:offer.id,minute:data.minute,sequence:data.sequence,
    }));
    return item;
  });
  root.replaceChildren(
    el('h2',{},'关闭替代安置'),
    data.waiting.length ? el('div',{},...waiting):status('当前没有关闭中仍待安排的有效预约。'),
    el('h2',{},'候选与承诺'),data.offers.length ? offers:status('还没有发放过替代候选。'),
    withdraw.length ? el('div',{ class:'row' },...withdraw):null);
}

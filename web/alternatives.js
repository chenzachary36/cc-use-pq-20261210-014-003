import { button,clock,el,status } from './elements.js';
import { params,read } from './channel.js';

const slotText=offer => '约 '+offer.people+' 人 · '+clock(offer.window.start)+' 至 '+clock(offer.window.last)+' 放行';
// 候选数据只在住户主动查替代方案时按需拉取，普通开放冷开不下载完整候选。
export async function showAlternatives(root,identity,signal,send) {
  const area=el('div');
  area.replaceChildren(status('正在核对替代步道的年龄、时段与现场名额…'));
  const data=await read('alternatives?'+params({ id:identity.id }),
    { signal,headers:{ 'X-Visit-Proof':identity.proof } });
  if (signal.aborted) return;
  const pending=data.offers.filter(offer => offer.status === 'pending');
  const settled=data.offers.filter(offer => offer.status !== 'pending');
  const offerCards=pending.map(offer => {
    const accept=button('接受这个安排');
    accept.addEventListener('click',() => send({
      action:'accept',id:identity.id,proof:identity.proof,offer:offer.id,
      minute:data.minute,sequence:data.sequence,
    }));
    const decline=button('暂不接受');
    decline.addEventListener('click',() => send({
      action:'decline',id:identity.id,proof:identity.proof,offer:offer.id,
      minute:data.minute,sequence:data.sequence,
    }));
    return el('section',{},el('h3',{},offer.title),el('p',{ class:'tag' },offer.statusText),
      el('p',{ class:'muted' },slotText(offer)),
      el('div',{ class:'row' },accept,decline));
  });
  const settledLines=settled.map(offer => el('p',{ class:'muted' },offer.statusText+' · '+offer.title+' · '+slotText(offer)));
  // 实时可行性只用于解释为何某条步道不适合，本身不是承诺。
  const feasibility=data.routes.map(route => el('section',{},
    el('h3',{},route.title),
    el('p',{ class:route.closed ? 'notice':'tag' },route.closed ? '当前关闭':'当前开放'),
    el('p',{ class:'muted' },'最低年龄 '+route.age+' 岁 · 现场容量 '+route.limit),
    ...route.slots.map(slot => el('p',{},slot.ok ? status(slot.reason):status(slot.reason,true)))));
  area.replaceChildren(
    el('h2',{},'关闭后的替代安排'),
    el('p',{ class:'muted' },'候选只是运营方的备选名额，未确认前不能作为放行凭证；每个原号同时只持有一份有效放行承诺。'),
    pending.length ? el('div',{},...offerCards):status('当前没有待确认的替代候选，可先参考下方各步道可行性。'),
    settled.length ? el('div',{},el('h3',{},'已处理候选'),...settledLines):null,
    el('h2',{},'各步道当前可行性'),...feasibility);
  root.replaceChildren(area);
}

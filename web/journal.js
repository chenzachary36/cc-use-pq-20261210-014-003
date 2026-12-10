import { button,clock,el,label,pick,status,table } from './elements.js';
import { params,read } from './channel.js';

const events={ reserve:'预约',cancel:'取消',admit:'入场',return:'归还',alert:'开放调整',tick:'现场时钟',
  offer:'替代候选',accept:'接受替代',decline:'婉拒替代',withdraw:'撤回候选' };
const stations={ visitor:'访客',entry:'入场岗',return:'归还岗',control:'运营岗' };
export async function browse(root,version,signal,id) {
  const area=el('div');
  const feedback=el('div',{ 'aria-live':'polite' });
  const more=button('下一页原据');
  const pageSize=pick('size',[['6','每页六条'],['12','每页十二条'],['30','每页三十条']]);
  const information=el('p',{},'第 '+version+' 版');
  let next=0;
  let rows=[];
  let serial=0;
  async function load(reset) {
    const ticket=++serial;
    more.disabled=true;
    const after=reset ? 0:next;
    try {
      const query={ version,after,size:Number(pageSize.value) };
      if (id) query.id=id;
      const result=await read('evidence?'+params(query),{ signal });
      if (signal.aborted || ticket !== serial) return;
      rows=reset ? result.rows:rows.concat(result.rows);
      next=result.next;
      more.hidden=next === null;
      information.textContent='第 '+result.sequence+' 版 · '+rows.length+' 条原据';
      feedback.replaceChildren();
      area.replaceChildren(rows.length ? table('现场原据',['版次','预约号','时点','动作','岗位','人数','说明'],
        rows.map(row => [row.sequence,row.id,clock(row.minute),events[row.action],stations[row.station],row.people,row.note])):status('没有现场原据。'));
    } catch(error) {
      if (!signal.aborted && ticket === serial) feedback.replaceChildren(status(error.message,true));
    } finally { if (ticket === serial) more.disabled=false; }
  }
  more.addEventListener('click',() => next !== null && load(false));
  pageSize.addEventListener('change',() => load(true));
  root.replaceChildren(el('h2',{},'现场原据分页'),information,label('页长',pageSize),feedback,area,more);
  await load(true);
}

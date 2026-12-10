import { button,clock,el,link,metric,panel,status } from './elements.js';
import { params,read } from './channel.js';

export async function showCase(root,signal) {
  const query=new URLSearchParams(location.search);
  const id=query.get('id');
  const version=query.get('version');
  const fields={ id };
  if (version !== null) fields.version=version;
  const data=await read('record?'+params(fields),{ signal });
  if (signal.aborted) return;
  const evidence=el('div');
  const open=button('展开此号现场原据');
  open.addEventListener('click',async() => {
    open.disabled=true;
    try {
      const { browse }=await import('./journal.js');
      await browse(evidence,data.sequence,signal,id);
      open.hidden=true;
    } catch(error) {
      if (!signal.aborted) evidence.replaceChildren(status(error.message,true));
    } finally { open.disabled=false; }
  });
  root.replaceChildren(el('h1',{},data.id+' · '+data.status),panel(el('p',{},data.title+' · '+data.contact),
    metric([['预约人数',data.people],['预约时点',clock(data.reserved)],['实际入场',clock(data.admitted)],
      ['实际归还',clock(data.returned)],['记录版次',data.sequence]]),
    data.source && el('p',{ class:'tag' },'由原预约 '+data.source+' 安置产生'),
    data.admissionNote && el('p',{},'入场说明：'+data.admissionNote),
    data.returnNote && el('p',{},'归还说明：'+data.returnNote)),
    panel(open,evidence),link('返回运营核对','/control'));
}

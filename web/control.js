import { box,button,clock,el,form,label,link,metric,panel,pick,status,table,timeInput } from './elements.js';
import { params,read,refresher,transaction } from './channel.js';

function summary(data) {
  const total=data.totals;
  return panel(metric([['预约人次',total.booked],['有效预约',total.held],['在途',total.inside],['已归还',total.returned],
    ['逾期未归还',total.late],['过期未入场',total.expired],['取消',total.cancelled]]),
    table('步道运营核对',['步道','开放','有效预约','在途','逾期','提前折返'],
      data.routes.map(route => [route.title,route.closed ? '关闭':'开放',route.held,route.inside,route.late,route.early])));
}
function management(report,send) {
  const choice=pick('route',report.routes.map(route => [route.id,route.title]));
  const closure=pick('closed',[['close','暂缓开放'],['open','恢复开放']]);
  const time=timeInput(report.minute);
  const explanation=box('note','',{ required:true,maxlength:160 });
  const edit=form([label('步道',choice),label('开放调整',closure),label('调整依据',explanation),
    label('操作分钟',time)],'发布开放说明',values => send({
    action:'alert',station:'control',route:values.route,closed:values.closed === 'close',note:values.note,
    minute:Number(values.minute),sequence:report.sequence,
  }));
  const tick=form([label('推进分钟',timeInput(report.minute))],'推进现场时钟',values => send({
    action:'tick',station:'control',minute:Number(values.minute),sequence:report.sequence,
  }));
  return panel(el('h2',{},'当班运营'),el('div',{ class:'grid' },edit,tick));
}
function reveal(name,load) {
  const open=button(name);
  const target=el('div');
  open.addEventListener('click',async() => {
    open.disabled=true;
    try {
      await load(target);
      open.hidden=true;
    } catch (error) { target.replaceChildren(status(error.message,true)); }
    finally { open.disabled=false; }
  });
  return panel(open,target);
}
function frozen(report,signal,send) {
  const scope=report.sequence;
  return [
    reveal('核对尚未归还团队',async target => {
      const { showPending }=await import('./pending.js');
      await showPending(target,scope,report.routes,signal);
    }),
    reveal('查看入离场变化',async target => {
      const { showTrend }=await import('./trend.js');
      await showTrend(target,scope,report.routes,signal);
    }),
    reveal('检查名额和现场计数',async target => {
      const { showReconciliation }=await import('./reconcile.js');
      await showReconciliation(target,scope,report.routes,signal);
    }),
    reveal('办理关闭替代安置',async target => {
      const { showPlacements }=await import('./placements.js');
      await showPlacements(target,send,signal);
    }),
    reveal('翻阅当班原据',async target => {
      const { browse }=await import('./journal.js');
      await browse(target,scope,signal);
    }),
    panel(el('h2',{},'核对范围'),el('p',{},'第 '+scope+' 版 · '+clock(report.minute)),link('下载本版 CSV','/api/report.csv?'+params({ version:scope })),
      form([label('预约号',box('id','',{ required:true }))],'查证原号',fields =>
        location.assign('/record?'+params({ id:fields.id.trim(),version:scope })))),
  ];
}
export async function control(root,signal) {
  const feedback=el('div',{ 'aria-live':'polite' });
  const region=el('div');
  const content=el('div');
  let request=0;
  const sender=transaction({ signal,feedback,onReceipt:reload });
  async function reload() {
    const turn=++request;
    const data=await read('report',{ signal });
    if (signal.aborted || turn !== request) return;
    region.dataset.sequence=data.sequence;
    region.replaceChildren(el('p',{},'当前 '+clock(data.minute)+' · 第 '+data.sequence+' 版'),summary(data),management(data,sender.run));
    content.replaceChildren(...frozen(data,signal,sender.run));
  }
  root.replaceChildren(el('h1',{},'运营核对'),feedback,region,
    refresher('刷新当班记录',signal,reload,feedback),content);
  await reload();
}

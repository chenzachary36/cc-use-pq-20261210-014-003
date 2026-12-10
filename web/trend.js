import { button,clock,el,label,pick,status,table } from './elements.js';
import { params,read } from './channel.js';

export async function showTrend(root,version,routes,signal) {
  const filter=pick('route',[['','全部步道'],...routes.map(route => [route.id,route.title])]);
  const view=el('div');
  let counter=0;
  async function load() {
    const index=++counter;
    try {
      const fields={ version };
      if (filter.value) fields.route=filter.value;
      const data=await read('series?'+params(fields),{ signal });
      if (signal.aborted || index !== counter) return;
      const draw=button('渲染在途曲线');
      const image=el('div');
      draw.addEventListener('click',async() => {
        draw.disabled=true;
        try {
          const { paint }=await import('./chart.js');
          if (signal.aborted || index !== counter) return;
          const canvas=el('canvas',{ width:1000,height:300,role:'img','aria-label':'在途人数曲线' });
          paint(canvas,data.bins);
          image.replaceChildren(canvas);
          draw.hidden=true;
        } catch(error) {
          if (!signal.aborted) image.replaceChildren(status(error.message,true));
        } finally { draw.disabled=false; }
      });
      view.replaceChildren(table('入离场时间序列',['时间段','入场','归还','段首在途','段尾在途'],
        data.bins.map(row => [clock(row.start),row.added,row.removed,row.before,row.after])),draw,image);
    } catch(error) {
      if (!signal.aborted && index === counter) view.replaceChildren(status(error.message,true));
    }
  }
  filter.addEventListener('change',load);
  root.replaceChildren(el('h2',{},'在途变化'),label('趋势步道',filter),view);
  await load();
}

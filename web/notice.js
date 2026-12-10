import { el,metric,status } from './elements.js';
import { params,read } from './channel.js';

export async function showNotice(root,route,signal) {
  const data=await read('notice?'+params({ route }),{ signal });
  if (signal.aborted) return;
  root.replaceChildren(el('h3',{},data.title+' · 安全告知'),el('p',{},data.briefing),
    metric([['更新版次',data.sequence],['状态',data.notice?.closed ? '已关闭':'开放']]),
    data.notice ? status(data.notice.reason,data.notice.closed):null);
}

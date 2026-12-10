import { book } from './book.js';
import { el,link,status } from './elements.js';

const root=document.querySelector('#workspace');
const navigation=document.querySelector('#links');
const lifetime=new AbortController();
addEventListener('pagehide',() => lifetime.abort(),{ once:true });
addEventListener('pageshow',event => { if (event.persisted) location.reload(); });
navigation.replaceChildren(link('归途步道','/'),el('nav',{ 'aria-label':'工作入口' },
  link('入场台','/entry'),link('归还台','/return'),link('运营核对','/control')));
async function open() {
  const path=location.pathname;
  if (path === '/entry' || path === '/return') {
    return (await import('./gate.js')).gate(root,path.slice(1),lifetime.signal);
  }
  if (path === '/record') return (await import('./case.js')).showCase(root,lifetime.signal);
  if (path === '/control') return (await import('./control.js')).control(root,lifetime.signal);
  return book(root,lifetime.signal);
}
open().catch(error => {
  if (!lifetime.signal.aborted) root.replaceChildren(status(error.message,true));
});

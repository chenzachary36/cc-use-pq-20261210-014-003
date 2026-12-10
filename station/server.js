import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { mkdirSync } from 'node:fs';
import { dirname,join,resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { DomainError,integer,lookup,verify } from '../trail/guards.js';
import { routes } from '../trail/catalog.js';
import { openStore } from './storage.js';
import { desk,evidence,home,record,visitor,alternatives,placements } from './views.js';
import { reconciliation } from './audit.js';
import { csv,overview,pending,series } from './report.js';

function send(res,value,status=200,type='application/json',extra={}) {
  res.writeHead(status,{ 'Content-Type':type+'; charset=utf-8','Cache-Control':'no-store',
    'X-Content-Type-Options':'nosniff',...extra });
  res.end(type === 'application/json' ? JSON.stringify(value) : value);
}
async function input(req) {
  verify(/^application\/json(?:;|$)/i.test(req.headers['content-type'] ?? ''),
    'format','需要 JSON 办理内容',415);
  const pieces=[];
  let size=0;
  for await (const chunk of req.iterator({ destroyOnReturn:false })) {
    size+=chunk.length;
    if (size > 10000) {
      req.resume();
      throw new DomainError('body','说明超出长度',413);
    }
    pieces.push(chunk);
  }
  let value;
  try { value=JSON.parse(Buffer.concat(pieces).toString()); }
  catch { throw new DomainError('json','内容不完整',400); }
  verify(value && typeof value === 'object' && !Array.isArray(value),'json','需要对象',400);
  return value;
}
function number(params,key) {
  if (!params.has(key)) return undefined;
  return /^\d+$/.test(params.get(key)) ? Number(params.get(key)) : NaN;
}
function view(store,req,res,path,params) {
  const live=store.latest();
  const version=number(params,'version');
  const state=version === undefined ? live : store.at(integer(version,0,live.sequence,'版本'));
  const id=params.get('id');
  const route=params.get('route') || undefined;
  if (route) lookup(routes,route,'步道');
  if (path === '/api/home') return send(res,home(live));
  if (path === '/api/visitor') return send(res,visitor(live,id,req.headers['x-visit-proof']));
  if (path === '/api/alternatives') return send(res,alternatives(live,id,req.headers['x-visit-proof']));
  if (path === '/api/placements') return send(res,placements(live));
  if (path === '/api/notice') {
    const item=lookup(routes,route,'步道');
    return send(res,{ title:item.title,briefing:item.briefing,notice:live.closures[route] ?? null,sequence:live.sequence });
  }
  if (path === '/api/entry' || path === '/api/return') return send(res,desk(live,path.slice(5)));
  if (path === '/api/reconcile') return send(res,reconciliation(state,route));
  if (path === '/api/report') return send(res,overview(state));
  if (path === '/api/pending') return send(res,pending(state,route));
  if (path === '/api/series') return send(res,series(state,route));
  if (path === '/api/record') return send(res,record(state,id));
  if (path === '/api/evidence') return send(res,evidence(state,{ id,after:number(params,'after'),size:number(params,'size') }));
  if (path === '/api/report.csv') {
    return send(res,csv(state),200,'text/csv',{ 'Content-Disposition':'attachment; filename="trail-summary.csv"' });
  }
  throw new DomainError('path','找不到此入口',404);
}
export function application(folder,filename=':memory:') {
  const book=openStore(filename);
  const app=createServer(async(req,res) => {
    try {
      const { pathname,searchParams }=new URL(req.url,'http://localhost');
      if (pathname === '/api/operate' && req.method === 'POST') {
        const result=book.accept(req.headers['x-operation-id'],await input(req));
        return send(res,result.receipt,result.replay ? 200:201);
      }
      verify(req.method === 'GET','method','此入口不接受该请求',405);
      if (pathname.startsWith('/api/')) return view(book,req,res,pathname,searchParams);
      if (/^\/js\/[A-Za-z0-9_-]+\.js$/.test(pathname)) {
        return send(res,await readFile(join(folder,pathname)),200,'text/javascript',
          { 'Cache-Control':'public, max-age=31536000, immutable' });
      }
      if (pathname === '/style.css') return send(res,await readFile(join(folder,'style.css')),200,'text/css');
      verify(['/', '/entry','/return','/control','/record'].includes(pathname),'path','没有此页面',404);
      return send(res,await readFile(join(folder,'index.html')),200,'text/html');
    } catch (error) {
      if (res.destroyed) return;
      if (!(error instanceof DomainError) && error.code !== 'ENOENT') console.error(error);
      const known=error instanceof DomainError;
      send(res,{ code:known ? error.code:'service',message:known ? error.message:'暂时不能获取此资源',
        details:known ? error.details:undefined },known ? error.status : error.code === 'ENOENT' ? 404:500);
    }
  });
  app.on('close',() => book.close());
  return app;
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const filename=resolve(process.env.TRAIL_DB ?? 'var/trail.sqlite');
  mkdirSync(dirname(filename),{ recursive:true });
  const app=application(resolve(process.env.TRAIL_WEB ?? 'dist/split'),filename);
  app.listen(Number(process.env.PORT ?? 4190),'127.0.0.1',() => console.log('演练台 '+app.address().port));
}

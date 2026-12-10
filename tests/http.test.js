import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp,mkdir,rm,writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { application } from '../station/server.js';

const base={ action:'reserve',route:'ridge',slot:'early',people:4,youngest:20,proof:'http-visit-proof',contact:'合成核验团',confirmed:true,minute:420,sequence:0 };
async function setup(t) {
  const root=await mkdtemp(join(tmpdir(),'trail-http-'));
  const app=application(root);
  await new Promise((resolve,reject) => { app.once('error',reject); app.listen(0,'127.0.0.1',resolve); });
  t.after(async () => {
    await new Promise(resolve => app.close(resolve));
    await rm(root,{ recursive:true,force:true });
  });
  const send=(path,options) => fetch('http://127.0.0.1:'+app.address().port+path,options);
  const get=async(path,status=200,error) => {
    const response=await send('/api/'+path);
    assert.equal(response.status,status);
    const data=await response.json();
    if (error) assert.equal(data.code,error);
    return data;
  };
  return { send,get,root };
}
function post(body,id='http-operation-one') {
  return { method:'POST',headers:{ 'Content-Type':'application/json','X-Operation-Id':id },body:JSON.stringify(body) };
}
async function expect(response,status,code) {
  assert.equal(response.status,status);
  const data=await response.json();
  if (code) assert.equal(data.code,code);
  return data;
}

test('公开入口处理名额、岗位、关闭、冻结复盘的完整交错',async t => {
  const { send,get }=await setup(t);
  const start=await get('home');
  assert.equal(start.routes.find(row => row.id === 'ridge').slots[0].remaining,8);
  const create=await expect(await send('/api/operate',post(base)),201);
  assert.equal(create.id,'T0001');
  await get('visitor?id=T0001',403,'proof');
  const read=await expect(await send('/api/visitor?id=T0001',{ headers:{ 'X-Visit-Proof':base.proof } }),200);
  assert.equal(read.phase,'held');
  assert.equal(read.proof,undefined);
  const entered={ action:'admit',id:create.id,station:'entry',people:4,minute:510,sequence:1,note:'现场实际进入' };
  const done=await expect(await send('/api/operate',post(entered,'http-operation-two')),201);
  assert.equal(done.sequence,2);
  const replay=await expect(await send('/api/operate',post(entered,'http-operation-two')),200);
  assert.deepEqual(replay,done);
  await expect(await send('/api/operate',post({ ...entered,people:3 },'http-operation-two')),409,'replay');
  const close={ action:'alert',route:'ridge',station:'control',closed:true,minute:520,sequence:2,note:'合成天气' };
  await expect(await send('/api/operate',post(close,'http-operation-three')),201);
  const notice=await get('notice?route=ridge');
  assert.equal(notice.notice.closed,true);
  assert.equal(notice.notice.reason,'合成天气');
  const older=await get('report?version=1');
  assert.equal(older.totals.held,4);
  assert.equal(older.totals.inside,0);
  const live=await get('return');
  assert.equal(live.eligible[0].closed,true);
  assert.equal(live.eligible[0].readiness.ready,true);
  await expect(await send('/api/operate',post({ action:'return',id:create.id,station:'return',
    people:4,minute:530,sequence:3,note:'全团回到核验台',reason:'early' },'http-operation-four')),201);
  const original=await get('pending?version=3&route=ridge');
  assert.equal(original.rows[0].people,4);
  assert.equal((await get('pending')).rows.length,0);
  assert.equal((await get('reconcile?route=ridge')).routes[0].running,0);
  const exportFile=await send('/api/report.csv?version=3');
  assert.equal(exportFile.status,200);
  assert.match(exportFile.headers.get('content-disposition'),/trail-summary.csv/);
  const text=await exportFile.text();
  assert.match(text,/"核对版次","3"/);
  assert.match(text,/"青石观景道","4","0","4","0"/);
});

test('关闭替代安置通过公开入口完成，候选数据按需获取且不进普通开放首页',async t => {
  const { send,get }=await setup(t);
  const proof='http-placement-proof';
  const booking={ ...base,route:'ridge',slot:'early',people:5,youngest:20,proof,contact:'待安置团' };
  const created=await expect(await send('/api/operate',post(booking,'http-place-one')),201);
  // 普通开放首页不含替代候选字段或候选数据。
  const home=await get('home');
  assert.equal('offers' in home,false);
  assert.equal(JSON.stringify(home).includes('alternatives'),false);
  await expect(await send('/api/operate',post({ action:'alert',route:'ridge',station:'control',
    closed:true,minute:450,sequence:1,note:'合成天气' },'http-place-two')),201);
  // 替代候选需要凭证，外人不可查。
  await get('alternatives?id='+created.id,403,'proof');
  // 运营岗发放林荫候选（容量 16）和蕨溪候选（年龄 8 岁，可行）。
  await expect(await send('/api/operate',post({ action:'offer',station:'control',id:created.id,
    route:'grove',slot:'early',people:3,youngest:20,minute:451,sequence:2,note:'部分安置' },'http-place-three')),201);
  await expect(await send('/api/operate',post({ action:'offer',station:'control',id:created.id,
    route:'fern',slot:'early',people:5,youngest:20,minute:452,sequence:3 },'http-place-four')),201);
  // 主动查替代方案才返回完整候选可行性数据。
  const view=await (async() => {
    const response=await send('/api/alternatives?id='+created.id,{ headers:{ 'X-Visit-Proof':proof } });
    assert.equal(response.status,200);
    return response.json();
  })();
  assert.equal(view.routes.length,2);
  assert.equal(view.offers.length,2);
  // 未确认候选不占容量：林荫 early 仍显示 16 个可约名额。
  assert.equal((await get('home')).routes.find(row => row.id === 'grove').slots[0].remaining,16);
  // 住户接受林荫 3 人候选，生成衍生承诺，另一候选失效。
  const accepted=await expect(await send('/api/operate',post({ action:'accept',id:created.id,proof,
    offer:view.offers[0].id,minute:453,sequence:4 },'http-place-five')),201);
  assert.equal(accepted.phase,'held'); // 部分安置，原号仍 held
  assert.ok(accepted.derived.startsWith('T'));
  const ticket=await (async() => {
    const response=await send('/api/visitor?id='+created.id,{ headers:{ 'X-Visit-Proof':proof } });
    assert.equal(response.status,200);
    return response.json();
  })();
  assert.deepEqual([ticket.placed,ticket.waiting],[3,2]);
  assert.equal(ticket.derived[0].id,accepted.derived);
  // 衍生号占用林荫容量，关闭后凭证页仍可读取当前办理状态。
  assert.equal((await get('home')).routes.find(row => row.id === 'grove').slots[0].remaining,13);
  // 失效候选不能再接受。
  await expect(await send('/api/operate',post({ action:'accept',id:created.id,proof,
    offer:view.offers[1].id,minute:454,sequence:5 },'http-place-six')),409,'phase');
  // 运营安置板列出仍待安排的原号。
  const board=await get('placements');
  assert.equal(board.waiting[0].id,created.id);
  assert.equal(board.waiting[0].waiting,2);
});

test('HTTP 输入解析、拒绝与资源缓存合同',async t => {
  const { send,get,root }=await setup(t);
  await expect(await send('/api/operate',{ method:'POST',body:'普通字串' }),415,'format');
  await expect(await send('/api/operate',{ ...post(base),body:'{' }),400,'json');
  await expect(await send('/api/operate',{ ...post(base),body:'null' }),400,'json');
  await expect(await send('/api/operate',{ ...post(base),body:'[]' }),400,'json');
  await expect(await send('/api/operate',post({ ...base,contact:'过'.repeat(4000) })),413,'body');
  await expect(await send('/api/operate',post({ ...base,minute:419 })),422,'number');
  await expect(await send('/api/operate',post(base)),201);
  assert.equal((await get('home')).sequence,1);
  await get('report?version=-1',422,'number');
  await get('report?version=2',422,'number');
  await get('evidence?size=1.0',422,'number');
  await get('pending?route=unknown',404,'missing');
  await get('unavailable',404,'path');
  await expect(await send('/api/home',{ method:'POST' }),405,'method');
  await mkdir(join(root,'js'));
  await writeFile(join(root,'js/trail-sample.js'),'export const landmark = 1;');
  await writeFile(join(root,'index.html'),'<title>归途核验</title>');
  await writeFile(join(root,'style.css'),'body{margin:0}');
  for (const path of ['/','/entry','/return','/control','/record?id=T0001']) {
    const response=await send(path);
    assert.equal(response.status,200);
    assert.equal(response.headers.get('cache-control'),'no-store');
    assert.match(await response.text(),/归途核验/);
  }
  const bundle=await send('/js/trail-sample.js');
  assert.match(bundle.headers.get('cache-control'),/immutable/);
  assert.equal(await bundle.text(),'export const landmark = 1;');
  const sheet=await send('/style.css');
  assert.equal(sheet.headers.get('content-type'),'text/css; charset=utf-8');
});

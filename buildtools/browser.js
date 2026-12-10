import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright-core';
import { application } from '../station/server.js';
import { instrument } from './profile.js';

const action=(page,name) => page.getByRole('button',{ name,exact:true });
const heading=(page,name) => page.getByRole('heading',{ name,exact:true });
const ready=(page,version) => page.locator('[data-sequence="'+version+'"]').waitFor();

async function get(origin,path) {
  const response=await fetch(origin+'/api/'+path);
  assert.equal(response.status,200,path);
  return response.json();
}
async function booking(client,origin) {
  await client.step('游客手机冷开',async page => {
    await page.goto(origin);
    await ready(page,0);
    await heading(page,'归途步道服务台').waitFor();
    await action(page,'选择青石观景道').waitFor();
  },true);
  await client.step('选时段按需打开告知',async page => {
    await action(page,'选择青石观景道').click();
    await action(page,'查阅完整安全告知').click();
    await heading(page,'青石观景道 · 安全告知').waitFor();
    await page.getByLabel('团队人数').fill('4');
    await page.getByLabel('最小年龄').fill('17');
    await page.getByLabel('团队简称').fill('晨行队');
    await page.getByLabel('已确认安全告知').check();
  });
  await client.step('原预约回执丢失后的重试',async page => {
    let key;
    await page.route('**/api/operate',async route => {
      key=route.request().headers()['x-operation-id'];
      const response=await route.fetch();
      assert.equal(response.status(),201);
      await route.abort('connectionreset');
    },{ times:1 });
    await action(page,'确认预约').click();
    await action(page,'重试原办理').waitFor();
    const next=page.waitForResponse(response => response.url().endsWith('/api/operate'));
    await action(page,'重试原办理').click();
    const response=await next;
    assert.equal(response.status(),200);
    assert.equal(response.request().headers()['x-operation-id'],key);
    await ready(page,1);
    await heading(page,'预约有效').waitFor();
  });
}
async function admit(entrance,origin) {
  await entrance.step('现场打开入场核验',async page => {
    await page.goto(origin+'/entry');
    await ready(page,1);
    await action(page,'办理 T0001').click();
    await page.getByLabel('办理分钟').fill('510');
    await page.getByLabel('现场人数').fill('3');
    await page.getByLabel('现场说明').fill('现场核对');
    await action(page,'确认入场').click();
    await page.getByRole('alert').filter({ hasText:'现场人数与预约不一致' }).waitFor();
    await page.getByLabel('现场人数').fill('4');
    await action(page,'确认入场').click();
    await ready(page,2);
    await page.getByText('当前没有待办团队。').waitFor();
  },true);
}
async function closure(ops,origin) {
  await ops.step('关闭后仍需核对在途',async page => {
    await page.goto(origin+'/control');
    await ready(page,2);
    await page.getByLabel('步道',{ exact:true }).selectOption('ridge');
    await page.getByLabel('调整依据').fill('合成天气提示');
    await page.getByLabel('操作分钟').fill('520');
    await action(page,'发布开放说明').click();
    await ready(page,3);
    await page.getByLabel('推进分钟').fill('670');
    await action(page,'推进现场时钟').click();
    await ready(page,4);
  },true);
  await ops.step('打开未归还和时间曲线',async page => {
    await action(page,'核对尚未归还团队').click();
    await page.getByRole('table',{ name:'尚未归还团队' }).getByText('10 分钟').waitFor();
    await action(page,'查看入离场变化').click();
    await action(page,'渲染在途曲线').click();
    await page.locator('canvas').waitFor();
  });
}
async function returned(exit,origin) {
  await exit.step('关闭步道仍可确认全员归还',async page => {
    await page.goto(origin+'/return');
    await ready(page,4);
    await action(page,'办理 T0001').click();
    await page.getByLabel('归还情形').selectOption('early');
    await page.getByLabel('现场说明').fill('全员按现场要求折返归还');
    await page.getByLabel('办理分钟').fill('675');
    await action(page,'确认归还').click();
    await ready(page,5);
    await page.getByText('当前没有待办团队。').waitFor();
  },true);
}
async function finishAudit(ops,origin) {
  let csv;
  await ops.step('旧版核对和实际归还归属',async page => {
    await action(page,'检查名额和现场计数').click();
    await page.getByLabel('核验步道').selectOption('ridge');
    await page.getByRole('table',{ name:'分段名额核对' }).waitFor();
    await action(page,'核对逐次入离场').click();
    await page.getByRole('table',{ name:'逐次入离场' }).getByText('T0001').waitFor();
    const start=page.waitForEvent('download');
    await page.getByRole('link',{ name:'下载本版 CSV' }).click();
    const download=await start;
    const pieces=[];
    for await (const portion of await download.createReadStream()) pieces.push(portion);
    csv=Buffer.concat(pieces).toString();
    assert.ok(csv.includes('"4","演练分钟","670"'));
    await action(page,'刷新当班记录').click();
    await ready(page,5);
    await action(page,'翻阅当班原据').click();
    await page.getByRole('table',{ name:'现场原据' }).getByText('归还',{ exact:true }).waitFor();
  });
  const frozen=await get(origin,'report?version=4');
  const current=await get(origin,'report');
  const check=await get(origin,'reconcile?route=ridge');
  assert.equal(frozen.totals.inside,4);
  assert.equal(frozen.totals.late,4);
  assert.equal(current.totals.inside,0);
  assert.equal(current.totals.returned,4);
  assert.equal(current.totals.early,4);
  assert.deepEqual(check.routes[0].entries.map(row => row.running),[4,0]);
  assert.equal(check.routes[0].returnedLate[0].delay,15);
  return { csv,current,frozen,check };
}
async function run(browser,mode) {
  const server=application(resolve('dist',mode));
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  const base='http://127.0.0.1:'+server.address().port;
  const clients=[];
  try {
    for (const mobile of [true,false,false,false]) clients.push(await instrument(browser,mobile));
    const [visitor,entry,ops,exit]=clients;
    await booking(visitor,base);
    await admit(entry,base);
    await closure(ops,base);
    await visitor.step('住户核对关闭告知',async page => {
      await action(page,'刷新预约状态').click();
      await ready(page,4);
      await heading(page,'在途').waitFor();
      await page.getByText('步道暂缓开放。合成天气提示').waitFor();
    });
    await returned(exit,base);
    await visitor.step('重新打开原凭证',async page => {
      await page.reload();
      await ready(page,5);
      await heading(page,'已归还').waitFor();
    },true);
    const result=await finishAudit(ops,base);
    const profiles=await Promise.all(clients.map(client => client.finish()));
    for (const profile of profiles) {
      assert.deepEqual(profile.faults,[]);
      assert.ok(profile.coverage.length);
      assert.ok(profile.phases.every(row => !row.overflow));
    }
    return { result,profiles };
  } finally {
    await Promise.all(clients.map(client => client.close()));
    await new Promise(resolve => server.close(resolve));
  }
}
function validateSplit(manifest,data) {
  const first=data.profiles[0].phases[0];
  const requested=new Set(first.scripts.rows.map(row => row.path));
  const sources=manifest.scripts.filter(row => requested.has(row.url)).flatMap(row => row.sources);
  assert.ok(sources.includes('web/book.js'));
  assert.ok(!sources.some(path => /\/(gate|control|journal|chart|notice|reconcile)\.js$/.test(path)));
  assert.ok(data.profiles[0].phases[1].scripts.rows.some(row => row.path.includes('/notice-')));
  const trend=data.profiles[2].phases[1].scripts.rows;
  assert.ok(trend.some(row => row.path.includes('/chart-')));
  assert.ok(trend.some(row => row.path.includes('/pending-')));
}
const browser=await chromium.launch({ args:['--no-sandbox','--disable-dev-shm-usage'] });
try {
  const manifest=JSON.parse(await readFile('dist/split/manifest.json','utf8'));
  const split=await run(browser,'split');
  const single=await run(browser,'single');
  assert.deepEqual(split.result,single.result);
  validateSplit(manifest,split);
  const first=split.profiles[0].phases[0].scripts.bytes;
  const all=single.profiles[0].phases[0].scripts.bytes;
  assert.ok(first < all*.75);
  console.log(JSON.stringify({ chromium:browser.version(),coldScript:{ split:first,single:all },
    split:split.profiles,single:single.profiles,result:split.result },null,2));
} finally { await browser.close(); }

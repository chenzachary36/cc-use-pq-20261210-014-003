function collect() {
  window.trailMeasure={ layout:[],tasks:[],paint:[] };
  performance.setResourceTimingBufferSize(1200);
  for (const [type,key] of [['layout-shift','layout'],['longtask','tasks'],['paint','paint']]) {
    if (!PerformanceObserver.supportedEntryTypes.includes(type)) continue;
    new PerformanceObserver(batch => {
      for (const event of batch.getEntries()) {
        if (event.hadRecentInput) continue;
        window.trailMeasure[key].push({ time:event.startTime,value:event.value ?? event.duration,name:event.name });
      }
    }).observe({ type,buffered:true });
  }
}
export function cls(items) {
  let max=0;
  let value=0;
  let start=-Infinity;
  let previous=-Infinity;
  for (const item of items.toSorted((a,b) => a.time-b.time)) {
    if (item.time-start > 5000 || item.time-previous > 1000) {
      start=item.time;
      value=0;
    }
    value+=item.value;
    max=Math.max(max,value);
    previous=item.time;
  }
  return max;
}
export function partition(items) {
  const buckets={ scripts:[],api:[],other:[] };
  for (const item of items) buckets[item.path.startsWith('/js/') ? 'scripts':item.path.startsWith('/api/') ? 'api':'other'].push(item);
  return Object.fromEntries(Object.entries(buckets).map(([key,rows]) => [key,{
    count:rows.length,bytes:rows.reduce((sum,item) => sum+item.bytes,0),
    wire:rows.reduce((sum,item) => sum+item.wire,0),rows,
  }]));
}
async function capture(page,from) {
  return page.evaluate(async start => {
    await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
    const data=key => window.trailMeasure[key].filter(row => row.time >= start);
    return {
      elapsed:Math.round(performance.now()-start),
      overflow:document.documentElement.scrollWidth > innerWidth,
      paint:data('paint'),shifts:data('layout'),tasks:data('tasks'),
      resources:performance.getEntriesByType('resource').filter(row => row.startTime >= start)
        .map(row => ({
          path:new URL(row.name).pathname,bytes:row.encodedBodySize,wire:row.transferSize,
          start:Math.round(row.startTime),end:Math.round(row.responseEnd),
        })),
    };
  },from);
}
export async function instrument(browser,mobile=false) {
  const context=await browser.newContext({
    viewport:mobile ? { width:390,height:844 }:{ width:1280,height:900 },
    deviceScaleFactor:1,hasTouch:mobile,isMobile:mobile,acceptDownloads:true,
  });
  await context.addInitScript(collect);
  const page=await context.newPage();
  page.setDefaultTimeout(12000);
  const cdp=await context.newCDPSession(page);
  for (const name of ['Network.enable','Performance.enable','Network.clearBrowserCache']) await cdp.send(name);
  if (mobile) {
    await cdp.send('Network.emulateNetworkConditions',{
      offline:false,latency:80,downloadThroughput:240000,uploadThroughput:100000,
    });
    await cdp.send('Emulation.setCPUThrottlingRate',{ rate:3 });
  }
  await page.coverage.startJSCoverage({ resetOnNavigation:false });
  const faults=[];
  const phases=[];
  page.on('pageerror',error => faults.push(error.message));
  async function step(name,action,navigation=false) {
    const from=navigation ? 0:await page.evaluate(() => performance.now());
    let result;
    try { result=await action(page); }
    catch (error) {
      const visible=await page.locator('main').innerText().catch(() => '');
      throw new Error(name+' · '+visible.slice(0,1200),{ cause:error });
    }
    const trace=await capture(page,from);
    phases.push({ name,ms:trace.elapsed,cls:cls(trace.shifts),overflow:trace.overflow,
      long:trace.tasks.map(item => item.value),paints:trace.paint,...partition(trace.resources) });
    return result;
  }
  async function finish() {
    const coverage=(await page.coverage.stopJSCoverage()).filter(item => new URL(item.url).pathname.startsWith('/js/'))
      .map(item => ({ url:new URL(item.url).pathname,functions:item.functions.length,
        executed:item.functions.filter(fn => fn.ranges[0]?.count > 0).length,
        zeroRanges:item.functions.flatMap(fn => fn.ranges).filter(row => row.count === 0).length }));
    const timing=await cdp.send('Performance.getMetrics');
    return { phases,faults,coverage,runtime:timing.metrics.filter(row => /^(TaskDuration|LayoutDuration|ScriptDuration|JSHeapUsedSize)$/.test(row.name)) };
  }
  return { page,step,finish,clearCache:() => cdp.send('Network.clearBrowserCache'),close:() => context.close() };
}

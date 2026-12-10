export function paint(canvas,bins) {
  const ctx=canvas.getContext('2d');
  const width=canvas.width;
  const height=canvas.height;
  const margin={ top:35,left:56,bottom:36,right:35 };
  const plotWidth=width-margin.left-margin.right;
  const plotHeight=height-margin.top-margin.bottom;
  const ceiling=Math.max(1,...bins.map(row => Math.max(row.before,row.after)));
  const x=index => margin.left+plotWidth*index/Math.max(1,bins.length-1);
  const y=value => margin.top+plotHeight*(1-value/ceiling);
  ctx.clearRect(0,0,width,height);
  ctx.fillStyle='#fff';
  ctx.fillRect(0,0,width,height);
  ctx.font='15px sans-serif';
  ctx.textBaseline='middle';
  for (let i=0;i<=4;i++) {
    const value=Math.round(ceiling*i/4);
    ctx.strokeStyle='#d2ded3';
    ctx.beginPath();
    ctx.moveTo(margin.left,y(value));
    ctx.lineTo(width-margin.right,y(value));
    ctx.stroke();
    ctx.fillStyle='#345344';
    ctx.fillText(String(value),12,y(value));
  }
  ctx.strokeStyle='#28624a';
  ctx.lineWidth=3;
  ctx.beginPath();
  for (const [index,row] of bins.entries()) {
    if (index === 0) ctx.moveTo(x(index),y(row.after));
    else ctx.lineTo(x(index),y(row.after));
  }
  ctx.stroke();
  for (const [index,row] of bins.entries()) {
    ctx.fillStyle='#28624a';
    ctx.beginPath();
    ctx.arc(x(index),y(row.after),4,0,Math.PI*2);
    ctx.fill();
    if (index % Math.max(1,Math.ceil(bins.length/5)) !== 0) continue;
    const minute=row.start;
    const label=Math.floor(minute/60)+':'+String(minute%60).padStart(2,'0');
    ctx.fillStyle='#345344';
    ctx.fillText(label,x(index)-18,height-15);
  }
}

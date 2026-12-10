let uid=0;
export function el(tag,attrs={},...children) {
  const item=document.createElement(tag);
  for (const [name,value] of Object.entries(attrs)) {
    if (value !== undefined && value !== null && value !== false) item.setAttribute(name,value === true ? '' : value);
  }
  for (const child of children.flat(Infinity)) if (child != null && child !== false) item.append(child);
  return item;
}
export function button(label,type='button') {
  return el('button',{ type },label);
}
export const box=(name,value,attrs={}) => el('input',{ name,value,...attrs });
export const link=(title,href) => el('a',{ href },title);
export const panel=(...children) => el('section',{},children);
export function label(title,control) {
  const reference='field-'+(++uid);
  control.setAttribute('aria-labelledby',reference);
  return el('label',{},el('span',{ id:reference },title),control);
}
export function pick(name,options,value) {
  const control=el('select',{ name },options.map(([id,caption]) => el('option',{ value:id },caption)));
  if (value !== undefined) control.value=value;
  return control;
}
export function form(fields,submit,handler) {
  const go=button(submit,'submit');
  const root=el('form',{},fields,go);
  root.addEventListener('submit',async event => {
    event.preventDefault();
    if (go.disabled) return;
    go.disabled=true;
    try { await handler(Object.fromEntries(new FormData(root))); }
    finally { go.disabled=false; }
  });
  return root;
}
export function metric(rows) {
  return el('dl',{ class:'stats' },rows.map(([name,value]) =>
    el('div',{},el('dt',{},name),el('dd',{},value ?? '—'))));
}
export function table(title,headers,rows) {
  return el('div',{ class:'table-scroll',role:'region','aria-label':title,tabindex:0 },
    el('table',{},el('caption',{},title),el('thead',{},el('tr',{},headers.map(text => el('th',{ scope:'col' },text)))),
      el('tbody',{},rows.map(row => el('tr',{},row.map(cell => el('td',{},cell ?? '—')))))));
}
export function clock(value) {
  if (value == null) return '—';
  return String(Math.floor(value/60)).padStart(2,'0')+':'+String(value%60).padStart(2,'0');
}
export function status(text,error=false) {
  return el('p',{ role:error ? 'alert':'status',class:error ? 'notice':'info' },text);
}
export const timeInput=(minute) => box('minute',minute,{ type:'number',min:minute,max:1440,required:true,step:1 });

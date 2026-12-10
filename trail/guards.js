export class DomainError extends Error {
  constructor(code,message,status=422,details) {
    super(message);
    this.code=code;
    this.status=status;
    this.details=details;
  }
}
export function verify(condition,code,message,status=422,details) {
  if (!condition) throw new DomainError(code,message,status,details);
}
export function integer(value,min,max,label) {
  verify(Number.isSafeInteger(value) && value >= min && value <= max,'number',label+' 超出有效范围');
  return value;
}
export function words(value,label,limit=160) {
  verify(typeof value === 'string' && value.trim().length > 0 && value.trim().length <= limit
    && !/[\u0000-\u001f\u007f]/.test(value),'text',label+' 需要有效说明');
  return value.trim();
}
export function lookup(collection,id,title) {
  verify(typeof id === 'string' && Object.hasOwn(collection,id),'missing','没有此'+title,404);
  return collection[id];
}
export function token(value) {
  verify(typeof value === 'string' && /^[a-zA-Z0-9-]{12,90}$/.test(value),'token','需要有效凭证');
  return value;
}

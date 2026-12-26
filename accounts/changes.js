// The canonical version-1 document remains readable by older clients and
// the independent monitor. Only changed records cross the wire on edits.
const collections=['projects','tasks','milestones','logs','events','pipeline','reading','notes','drafts','meetings'];
function keyed(list){
  if(!Array.isArray(list))return null;
  const index=new Map();
  for(const item of list){
    if(!item||typeof item.id!=='string'||!item.id||index.has(item.id))return null;
    index.set(item.id,item);
  }
  return index;
}
export function changesSince(previous,current){
  const before=JSON.parse(previous),after=JSON.parse(current);
  // A full replacement also handles backup files from a different schema.
  if(Object.keys(before).some(k=>!Object.hasOwn(after,k)))return null;
  const fields=Object.create(null),records=Object.create(null);
  for(const [k,v] of Object.entries(after)){
    if(JSON.stringify(v)===JSON.stringify(before[k]))continue;
    const old=collections.includes(k)&&keyed(before[k]),next=old&&keyed(v);
    if(!next){fields[k]=v;continue}
    const changed=v.filter(row=>JSON.stringify(row)!==JSON.stringify(old.get(row.id)));
    const block={changed};
    if(old.size!==next.size||v.some((row,i)=>row.id!==before[k][i].id))block.order=[...next.keys()];
    if(JSON.stringify(block).length<JSON.stringify(v).length)records[k]=block;
    else fields[k]=v;
  }
  return {fields,records};
}
export function applyFields(raw,delta){
  if(!delta||!delta.fields||!Array.isArray(delta.removed)||!Number.isSafeInteger(delta.revision))throw Error('Invalid cloud update.');
  const doc={...JSON.parse(raw),...delta.fields};
  for(const key of delta.removed)delete doc[key];
  return {revision:delta.revision,document:JSON.stringify(doc)};
}

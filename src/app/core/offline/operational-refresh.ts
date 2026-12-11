import type { OperationalCopy } from './operational-copy';

export type CopyManifest={scope:string;tables:Record<string,string>};
export const copySections=['clients','repairs','payments','orders','documents','orderPayments','measurements',
  'products','stock','inventory','paymentTypes','states','reminders','reportRepairs','reportPayments',
  'reportOrders','reportOrderPayments','reportReceivables'] as const;
type Section=typeof copySections[number];
export type CopyResponse=OperationalCopy & {manifest:CopyManifest;partial:boolean};
export function sameManifest(a:CopyManifest|undefined,b:CopyManifest|undefined):boolean{
 return !!a&&!!b&&a.scope===b.scope&&Object.keys(a.tables).length===Object.keys(b.tables).length
   &&Object.entries(a.tables).every(([k,v])=>b.tables[k]===v);
}
export function mergeCopy(previous:OperationalCopy|undefined,response:CopyResponse):{copy:OperationalCopy;changed:boolean}{
 const {version,access,at,manifest,partial}=response;
 const hash=(x:unknown)=>typeof x==='string'&&/^[0-9a-f]{20}$/.test(x);
 if(version!==2||!access||!Number.isFinite(at)||!manifest||!hash(manifest.scope)||!manifest.tables||typeof partial!=='boolean')
  throw new Error('Metadatos de copia inválidos.');
 const entries=Object.entries(manifest.tables);
 if(entries.some(([k,v])=>!copySections.includes(k as Section)||!hash(v)))throw new Error('Sección local no reconocida.');
 const keys=entries.map(([k])=>k as Section);
 const prior=previous?.manifest;
 if(partial&&(!previous||!prior||prior.scope!==manifest.scope||
     Object.keys(prior.tables).length!==keys.length||keys.some(k=>!Object.hasOwn(prior.tables,k)||!Array.isArray(previous[k]))))
  throw new Error('La actualización no coincide con la copia base.');
 const required=new Set(partial?keys.filter(k=>prior!.tables[k]!==manifest.tables[k]):keys);
 for(const k of copySections){
   if(Object.hasOwn(response,k)!==required.has(k)||required.has(k)&&!Array.isArray(response[k]))throw new Error('Actualización local incompleta.');
 }
 if(partial&&!required.size)return {copy:previous!,changed:false};
 const copy:OperationalCopy={version,access,at,manifest};
 for(const k of keys)copy[k]=required.has(k)?response[k]:previous?.[k];
 return {copy,changed:true};
}

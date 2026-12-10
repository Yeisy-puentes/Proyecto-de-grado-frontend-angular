import type { Pending } from './offline-db';

export interface LocalRepair {
  key: string;
  clientId: number;
  clientName: string;
  description: string;
  receivedDate: string;
  deliveryDate: string;
  deliveryTime: string;
  amount: number;
  deposit: number;
  issue?: string;
}
export const normalizeLocalRepair=(val:string)=>val.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().trim();

export function localRepairs(rows:readonly Pending[]):LocalRepair[] {
  return rows.flatMap(row=>{
    if(row.path!=='/arreglos')return [];
    const b=row.body;
    const clientId=Number(b['id_cliente']);
    if(!Number.isSafeInteger(clientId)||(clientId<1&&!b['cliente_operacion']))return [];
    return [{
      key:row.key,clientId,clientName:row.label??'',description:String(b['descripcion']??'Arreglo'),
      receivedDate:new Date(Date.parse(row.created)-18000000).toISOString().slice(0,10),
      deliveryDate:String(b['fecha_entrega']??''),deliveryTime:String(b['hora_entrega']??''),
      amount:Number(b['valor']??0),deposit:Number((b['abono_inicial'] as {monto?:number}|undefined)?.monto??0),
      issue:row.issue,
    }];
  }).reverse();
}

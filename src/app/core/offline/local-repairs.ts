import { REPAIR_STATUSES, repairCode, type Repair, type RepairStatus } from '../models/repair.model';
import type { Pending } from './offline-db';

export interface LocalRepair {
  key: string;
  number?: string;
  clientId: number;
  clientOperation?: string;
  clientName: string;
  description: string;
  receivedDate: string;
  deliveryDate: string;
  deliveryTime: string;
  amount: number;
  deposit: number;
  status: RepairStatus | undefined;
  issue?: string;
}
export const normalizeLocalRepair=(val:string)=>val.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().trim();

export function localRepairs(rows:readonly Pending[], statusForId:(id:number)=>RepairStatus | undefined = ()=>undefined):LocalRepair[] {
  return rows.flatMap(row=>{
    if(row.path!=='/arreglos')return [];
    const b=row.body;
    const clientId=Number(b['id_cliente']);
    if(!Number.isSafeInteger(clientId)||(clientId<1&&!b['cliente_operacion']))return [];
    return [{
      key:row.key,number:(b['reserva_numero'] as {numero?:string}|undefined)?.numero,clientId,clientOperation: typeof b['cliente_operacion']==='string'?b['cliente_operacion']:undefined,clientName:row.label??'',description:String(b['descripcion']??'Arreglo'),
      receivedDate:new Date(Date.parse(row.created)-18000000).toISOString().slice(0,10),
      deliveryDate:String(b['fecha_entrega']??''),deliveryTime:String(b['hora_entrega']??''),
      amount:Number(b['valor']??0),deposit:Number((b['abono_inicial'] as {monto?:number}|undefined)?.monto??0),
      status: REPAIR_STATUSES.find(s=>s===row.repairStatus) ?? statusForId(Number(b['id_estado'])),
      issue:row.issue,
    }];
  }).reverse();
}

// View-only identity: never send these IDs to an API or expose them as order numbers.
export function projectLocalRepair(row: LocalRepair, id: number): Repair {
  return {
    id, local:{ key:row.key, issue:row.issue, clientOperation:row.clientOperation }, code:row.number?repairCode(row.number):'Arreglo', numero:row.number, clientId:row.clientId, clientName:row.clientName,
    clientCedula:'', clientPhone:'', description:row.description, statusId:0,
    status:row.status ?? 'pendiente', estadoVisible:row.status ? null : 'Sin estado',
    receivedDate:row.receivedDate, receivedTime:null, deliveryDate:row.deliveryDate || null, deliveryTime:row.deliveryTime || null,
    cost:row.amount, paid:row.deposit, balance:Math.max(0,row.amount-row.deposit), saldoConocido:true,
  };
}


// Keep the visible business state independent of the transport status.
export function referenceForRepair(repair:Repair):string{
  return repair.local ? 'local-'+repair.local.key.split(':').at(-1) : String(repair.id);
}
export function applyLocalRepairStatus(repair:Repair, rows:readonly Pending[]):Repair{
  const path='/arreglos/'+referenceForRepair(repair)+'/estado';
  let result=repair;
  for(const row of rows){
    if(row.path!==path)continue;
    const {desde,hacia}=row.body;
    if(row.issue){result={...result,estadoLocal:{issue:row.issue}};break;}
    if(result.status===desde&&(hacia==='en_proceso'||hacia==='listo'))result={...result,status:hacia,estadoLocal:{}};
  }
  return result;
}

import type { Pending } from './offline-db';

const salePath = /^\/ventas-productos\/clientes\/(\d+|local-[0-9a-f]{32})$/;
const money = (value: unknown): bigint | null => {
  const m = /^(\d{1,12})(?:\.(\d{1,2}))?$/.exec(String(value ?? '0'));
  return m ? BigInt(m[1]) * 100n + BigInt((m[2] ?? '').padEnd(2,'0')) : null;
};
export const localDecimal = (c:bigint)=>c/100n+'.'+String(c%100n).padStart(2,'0');
const text=(value:unknown)=>typeof value==='string'?value:'';
export interface LocalOrder {
  id:string; numero:string; cliente_id:string; cliente:string; producto:string; referencia:string; talla:string;
  modalidad:'talla'|'a_medida'; medida:string|null; fecha_medida:string|null; saldo:string; cantidad:number;
  valor:string; descuento:string; bono:null; observaciones:string|null; referido_por:null; estado:'Pendiente';
  prevista:string; hora:string|null; entrega:null; pagos:{id:string;monto:string;clase:string;fecha:string|null;metodo:string|null}[]; ingreso:string; precio_unitario:string;
  documento_numero:null; documento_tipo:'factura'|'remision'; pagado:string; issue?:string;
  toma:{dimensiones:Record<string,string|number|null>;observaciones:string|null}|null;
  local:true;
}
export type LocalSale={id:string;clienteId:string;tipo:LocalOrder['documento_tipo'];fecha:string;lineas:LocalOrder[];issue?:string};

export function projectLocalSales(rows:readonly Pending[],clientNames:ReadonlyMap<string,string>=new Map()):LocalSale[]{
 const names=new Map(clientNames);
 for(const row of rows){
  if(row.path==='/clientes')names.set('local-'+text(row.body['operacion']),text(row.body['nombre_completo']));
 }
 return rows.flatMap<LocalSale>(row=>{
  const clienteId=salePath.exec(row.path)?.[1], op=text(row.body['operacion']), fecha=text(row.body['fecha']), tipo=row.body['tipo'];
  if(!clienteId||! /^[0-9a-f]{32}$/.test(op)||!/^\d{4}-\d{2}-\d{2}$/.test(fecha)||!Array.isArray(row.body['lineas'])||!(tipo==='factura'||tipo==='remision'))return [];
  let abono=money((row.body['abono'] as {monto?:unknown}|undefined)?.monto)??0n;
  const lineas:LocalOrder[]=row.body['lineas'].flatMap((line,i)=>{
   if(!line||typeof line!=='object')return [];
   const {cantidad,modalidad}=line;
   const unit=money(line.precioEsperado), desc=money(line.descuento);
   if(!Number.isInteger(cantidad)||cantidad<1||cantidad>999||unit===null||desc===null||!(modalidad==='a_medida'||modalidad==='talla'))return [];
   const bruto=unit*BigInt(cantidad);
   if(desc>bruto)return [];
   const neto=bruto-desc, pago=abono<neto?abono:neto;
   abono-=pago;
   const medida=text(line.medida)||null;
   const toma=medida?.startsWith('local-')?rows.find(r=>r.path==='/medidas-clientes/'+clienteId&&'local-'+text(r.body['operacion'])===medida):undefined;
   return [{
    id:'local-'+op+'-'+(i+1),numero:text(line.reserva_numero?.numero),cliente_id:clienteId,cliente:text(row.body['clienteNombre'])||names.get(clienteId)||'Cliente',
    producto:text(line.productoNombre)||'Producto',referencia:text(line.productoReferencia),cantidad,modalidad,
    talla:modalidad==='a_medida'?'Sobre medidas':text(line.talla),medida,fecha_medida:text(toma?.body['fecha'])||null,
    toma:toma?{dimensiones:(toma.body['dimensiones']??{}) as Record<string,string|number|null>,observaciones:text(toma.body['observaciones'])||null}:null,
    hora:modalidad==='a_medida'?text(line.hora)||null:null,prevista:modalidad==='a_medida'?text(line.prevista):fecha,
    valor:localDecimal(bruto),descuento:localDecimal(desc),precio_unitario:localDecimal(unit),pagado:localDecimal(pago),saldo:localDecimal(neto-pago),
    documento_tipo:tipo,documento_numero:null,bono:null,referido_por:null,entrega:null,pagos:pago>0n?[{id:op+':'+i,monto:localDecimal(pago),clase:'abono',fecha,metodo:null}]:[],ingreso:fecha,
    estado:'Pendiente',observaciones:text(line.observaciones)||null,local:true,issue:row.issue,
   }];
  });
  return lineas.length?[{id:'local-'+op,clienteId,tipo,fecha,lineas,issue:row.issue}]:[];
 }).reverse();
}
export function localOrderBalance(rows:readonly LocalOrder[]){
 const debidos=rows.filter(p=>!p.issue&&(money(p.saldo)??0n)>0n);
 return {debidos,cents:debidos.reduce((sum,p)=>sum+(money(p.saldo)??0n),0n)};
}

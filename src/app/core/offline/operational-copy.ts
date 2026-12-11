import type {CopyManifest} from './operational-refresh';
import {readOfflineReport} from './operational-reports';

/** Versioned, allowlisted API projections. These rows do not contain account records. */
type Row=Record<string, any>;
export type OperationalCopy={version:2;at:number;verifiedAt?:number;manifest?:CopyManifest;access:{
  contacts:boolean;repairs:boolean;orders:boolean;products:boolean;agenda:boolean;dashboard:boolean;reports?:boolean;
}} & Partial<Record<'clients'|'repairs'|'payments'|'orders'|'documents'|'orderPayments'|'measurements'|'products'|'stock'|'inventory'|'paymentTypes'|'states'|'reminders'|'reportRepairs'|'reportPayments'|'reportOrders'|'reportOrderPayments'|'reportReceivables',Row[]>>;
const num=(x:unknown)=>Number(x)||0;
function cents(x:unknown):bigint {
 const match=/^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(String(x??''));
 if(!match)return 0n;
 const n=BigInt(match[2])*100n+BigInt((match[3]??'').padEnd(2,'0'));
 return match[1]?-n:n;
}
const decimal=(c:bigint)=>{const n=c<0n?-c:c;return (c<0n?'-':'')+n/100n+'.'+String(n%100n).padStart(2,'0');};
const name=(x:unknown)=>String(x??'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().trim();
const byText=(x:unknown,y:unknown)=>String(x??'').localeCompare(String(y??''));
const has=(value:unknown,term:string)=>name(value).includes(term);
const isActive=(v:string)=>['Pendiente','En Proceso','En Taller','En confección','Listo'].includes(v);
const tailored=(p:Row)=>p['modalidad']==='a_medida'||!p['modalidad']&&/^(?:sobre|a) +medidas?$/i.test(String(p['talla']??'').trim());
const json=(x:unknown)=>typeof x==='string'?JSON.parse(x):x;
const within=(v:string,d:string,h:string)=>!!v&&(!d||v>=d)&&(!h||v<=h);
const cut=(x:string|null)=>x?.slice(0,5)??null;
const state=(s:unknown)=>(({'pendiente':'pendiente','en proceso':'en_proceso','en taller':'en_proceso','listo':'listo','entregado':'entregado','dado de baja':'dado_de_baja'}) as Record<string,string>)[name(s)]??'otro';
function meta(total:number,req:number,size:number,count:number){
  const totalPaginas=Math.ceil(total/size),paginaActual=Math.min(req,Math.max(1,totalPaginas));
  const first=Math.min(Math.max(1,paginaActual-4),Math.max(1,totalPaginas-9));
  const prev=paginaActual>1, next=paginaActual<totalPaginas;
  return {totalRegistros:total,registrosEnPagina:count,registrosPorPagina:size,totalPaginas,paginaActual,
    numerosDePagina:Array.from({length:Math.min(totalPaginas,10)},(_,i)=>first+i),
    tienePaginaPrevia:prev,tienePaginaSiguiente:next,paginaPrevia:prev?paginaActual-1:null,paginaSiguiente:next?paginaActual+1:null};
}
export function page(rows:Row[],q:URLSearchParams,key='pagina',defaultSize=20){
 const n=Math.max(1,parseInt(q.get(key)??'1',10)||1),size=Math.min(100,Math.max(1,parseInt(q.get('porPagina')??'',10)||defaultSize));
 const actual=meta(rows.length,n,size,0).paginaActual;
 const items=rows.slice((actual-1)*size,actual*size);
 return {items,paginacion:meta(rows.length,n,size,items.length)};
}
function grouped(rows:Row[],key:string){
 const map=new Map<string,Row[]>();
 for(const r of rows){const k=String(r[key]);const old=map.get(k);if(old)old.push(r);else map.set(k,[r]);}
 return map;
}
const without=(r:Row,...keys:string[])=>Object.fromEntries(Object.entries(r).filter(([k])=>!keys.includes(k)));
const activeSort=(date:string,hour:string,id:string)=>(a:Row,b:Row)=>
 byText(a[date]??'9999-12-31',b[date]??'9999-12-31')||byText(a[hour]??'23:59:59',b[hour]??'23:59:59')||num(a[id])-num(b[id]);

export function readOperationalCopy(copy:OperationalCopy,request:string,now=Date.now()):unknown{
 const [route,search]=request.split('?'), q=new URLSearchParams(search), a=copy.access;
 if(a.reports&&route.startsWith('/reportes/'))return readOfflineReport(copy,route,q,now);
 const params=Object.fromEntries(q), value=(key:string)=>q.get(key)??'';
 const paging=q.has('pagina')||q.has('porPagina');
 const clients=copy.clients??[], repairs=copy.repairs??[], orders=copy.orders??[], measures=copy.measurements??[];
 const client=(id:string)=>clients.find(x=>String(x['id_cliente'])===id);
 const findRepair=(id:string)=>repairs.find(x=>String(x['id_arreglo'])===id);
 if(route==='/clientes'&&(a.contacts||a.repairs)){
  const term=name(value('buscar'));
  const rows=clients.filter(r=>[r['nombre_completo'],r['cedula'],r['telefono']].some(v=>has(v,term)));
  return paging?page(rows,q):rows.slice(0,term?50:100);
 }
 if(/^\/clientes\/\d+$/.test(route)&&a.contacts)return client(route.split('/').at(-1)!);
 if(route==='/arreglos'&&a.repairs){
  const {id_cliente,fecha_entrega,id_estado,fecha,vista,desde,hasta,id_arreglo,conSaldo}=params;
  const term=name(value('q')), wanted=value('estado')||'all';
  const data=repairs.filter(r=>!id_cliente||String(r['id_cliente'])===id_cliente);
  if(vista==='resumen-cliente'){
   const total=data.reduce((n,r)=>n+cents(r['saldo_pendiente']),0n);
   return {items:[],conteos:{all:data.length},resumen:{total:data.length,cantidad:data.filter(r=>num(r['saldo_pendiente'])>0).length,
     pendiente:decimal(total),porConciliar:data.filter(r=>r['saldo_pendiente']==null).length},paginacion:meta(0,1,20,0)};
  }
  const rows=data.filter(r=>(!id_estado||String(r['id_estado'])===id_estado)&&(!fecha_entrega||r['fecha_entrega']===fecha_entrega)&&
    (vista!=='activos-cliente'&&vista!=='tablero'||isActive(r['nombre_estado']))&&
    (!desde&&!hasta||within(r['fecha_ingreso'],desde,hasta))&&(!id_arreglo||String(r['id_arreglo'])===id_arreglo)&&
    (!conSaldo||num(r['saldo_pendiente'])>0)&&(fecha?[r['fecha_ingreso'],r['fecha_entrega']].includes(fecha):
    (vista==='historial'?[r['id_arreglo'],'R'+r['numero_visible']]:[r['nombre_completo'],r['cedula'],r['descripcion'],r['id_arreglo'],'R'+r['numero_visible']]).some(v=>has(v,term))));
  const conteos:Record<string,number>={all:rows.length};
  for(const r of rows){const s=state(r['nombre_estado']);conteos[s]=(conteos[s]??0)+1;}
  const filtered=rows.filter(r=>wanted==='all'||state(r['nombre_estado'])===wanted).sort(vista==='activos-cliente'?activeSort('fecha_entrega','hora_entrega','id_arreglo'):
    (x,y)=>(wanted==='pendiente'?1:-1)*(byText(x['fecha_entrega']??x['fecha_ingreso'],y['fecha_entrega']??y['fecha_ingreso'])
    ||(vista==='historial'?0:byText(x['hora_entrega'],y['hora_entrega']))||Math.abs(num(x['id_arreglo']))-Math.abs(num(y['id_arreglo']))||num(x['id_arreglo'])-num(y['id_arreglo'])));
  if(!paging)return filtered;
  const result=page(filtered,q);
  const pay=grouped(copy.payments??[],'id_arreglo');
  return {...result,items:result.items.map(r=>({...r,ultimo_metodo:pay.get(String(r['id_arreglo']))?.at(-1)?.['tipo_pago']??null})),conteos};
 }
 if(/^\/arreglos\/-?\d+$/.test(route)&&a.repairs)return findRepair(route.split('/').at(-1)!);
 if(route==='/pagos'&&a.repairs&&q.has('id_arreglo'))return (copy.payments??[]).filter(p=>String(p['id_arreglo'])===value('id_arreglo'));
 if(route==='/tipos-pago'&&(a.repairs||a.agenda))return copy.paymentTypes;
 if(route==='/estados'&&(a.repairs||a.agenda))return copy.states;
 if(/^\/medidas-clientes\/\d+$/.test(route)&&(a.contacts||a.repairs||a.orders)){
  const id=route.split('/').at(-1)!;
  return {cliente:client(id)?.['nombre_completo']??orders.find(r=>String(r['cliente_id'])===id)?.['cliente']??'',
    medidas:measures.filter(r=>String(r['id_cliente'])===id).map(r=>({...without(r,'id_cliente'),dimensiones:json(r['dimensiones'])}))};
 }
 if(route==='/agenda-entregas'&&a.agenda){
  const {desde,hasta}=params;
  const arreglos=repairs.filter(r=>r['nombre_estado']!=='Dado de baja'&&within(r['fecha_entrega'],desde,hasta))
   .sort(activeSort('fecha_entrega','hora_entrega','id_arreglo')).map(r=>without(r,'cedula','correo','telefono','estado_orden','fecha_real_entrega'));
  const eventos=orders.filter(r=>r['estado']!=='Dado de baja'&&within(r['prevista'],desde,hasta)&&(tailored(r)||r['hora']))
    .map(r=>({tipo:tailored(r)?'confeccion':'producto',id:r['numero'],pedidoId:r['id'],clienteId:r['cliente_id'],cliente:r['cliente'],
     fecha:r['prevista'],hora:r['hora'],estado:r['estado'],detalle:r['producto'],referidoPor:r['referido_por'],documentoTipo:r['documento_tipo'],documentoNumero:r['documento_numero']}))
    .sort((x,y)=>byText(x.fecha,y.fecha)||byText(x.hora||'99:00',y.hora||'99:00')||byText(x.tipo,y.tipo)||num(x.id)-num(y.id));
  return {arreglos,eventos};
 }
 if(route==='/recordatorios'&&a.agenda)return (copy.reminders??[]).filter(r=>within(r['fecha'],value('desde'),value('hasta')));
 if(route.startsWith('/dashboard-entregas')&&a.dashboard){
  const verPedidos=a.orders||a.agenda;
  const hoy=new Date(now-18000000).toISOString().slice(0,10),manana=new Date(now-18000000+86400000).toISOString().slice(0,10);
  const arr=repairs.filter(r=>isActive(r['nombre_estado'])).map(r=>({tipo:'arreglo',id:String(r['id_arreglo']),numero:r['numero_visible'],
    clienteId:r['id_cliente'],cliente:r['nombre_completo'],detalle:r['descripcion'],fecha:r['fecha_entrega'],hora:cut(r['hora_entrega']),estado:state(r['nombre_estado'])}));
  const ped=verPedidos?orders.filter(r=>isActive(r['estado'])).map(r=>({tipo:'pedido',id:r['id'],numero:r['numero'],clienteId:r['cliente_id'],
    cliente:r['cliente'],detalle:r['producto'],fecha:r['prevista'],hora:r['hora'],estado:r['estado']==='En confección'?'en_proceso':state(r['estado'])})):[];
  const grupos:Record<string,(r:Row)=>boolean>={hoy:r=>r['fecha']===hoy,manana:r=>r['fecha']===manana,listos:r=>r['estado']==='listo',
    atrasadas:r=>!!r['fecha']&&r['fecha']<hoy,proximas:r=>!!r['fecha']&&r['fecha']>manana};
  if(route==='/dashboard-entregas/resumen')return {resumen:Object.fromEntries(Object.entries(grupos).map(([key,filter])=>[key,{arreglos:arr.filter(filter).length,pedidos:ped.filter(filter).length}])),verPedidos,hoy,manana};
  if(route==='/dashboard-entregas/detalle'&&Object.hasOwn(grupos,value('grupo'))){
    const rows=(value('tipo')==='arreglo'?arr:value('tipo')==='pedido'?ped:[...arr,...ped]).filter(grupos[value('grupo')]);
    rows.sort(value('grupo')==='listos'?(x,y)=>byText(y.fecha,x.fecha)||byText(y.hora,x.hora)||byText(x.tipo,y.tipo)||byText(x.id,y.id):activeSort('fecha','hora','id'));
    return {...page(rows,q),hoy,manana};
  }
  return {arreglos:arr,pedidos:ped,verPedidos};
 }
 if(route==='/catalogo-productos'&&a.products||route==='/ventas-productos/catalogo'&&a.orders||route==='/pedidos-productos/catalogo'&&a.orders){
  const stock=grouped(copy.stock??[],'id'), products=copy.products??[];
  if(route==='/pedidos-productos/catalogo')return {productos:products.filter(r=>r['activo']),tipos:(copy.paymentTypes??[]).map(r=>({id:String(r['id_tipo_pago']),nombre:r['tipo_pago']}))};
  const rows=products.filter(r=>(route==='/ventas-productos/catalogo'?r['activo']&&r['precio']!=null:!paging||value('incluirRetirados')==='1'||r['activo'])
    &&has(r['nombre']+' '+r['referencia'],name(value('buscar'))))
   .map(r=>({...r,stock:(stock.get(r['id'])??[]).filter(z=>route!=='/ventas-productos/catalogo'||z['cantidad']>0).map(z=>without(z,'id'))}));
  return paging?page(rows,q):rows;
 }
 if(/^\/catalogo-productos\/\d+\/inventario$/.test(route)&&a.products)return (copy.inventory??[]).filter(r=>r['producto']===route.split('/')[2]).slice(0,30).map(r=>without(r,'producto'));
 if(a.orders&&(/^(?:\/pedidos-productos|\/(?:pedidos-productos|ventas-productos)\/clientes\/\d+)$/.test(route))){
  const cid=route.split('/')[3], byPay=grouped(copy.orderPayments??[],'pedido');
  const data=orders.filter(r=>!cid||String(r['cliente_id'])===cid);
  const dto=(r:Row):Row=>{
   const payments=byPay.get(r['id'])??[], paid=payments.reduce((n,p)=>n+cents(p['monto']),0n);
   const balance=cents(r['valor'])-cents(r['descuento'])-paid;
   const m=value('pedido')?measures.find(m=>m['id']===r['medida']):undefined;
   return {...without(r,'saldo_verificable','buscador_cedula'),pagado:decimal(paid),
    saldo:r['saldo_verificable']&&r['valor']!=null&&balance>=0n?decimal(balance):null,pagos:payments,
    ...(value('pedido')?{toma:m?{dimensiones:json(m['dimensiones']),observaciones:m['observaciones']}:null}:{})};
  };
  if(route.startsWith('/pedidos-productos')){
   const term=name(value('buscar')).replace(/^#(?=[0-9]+$)/,''), fil=value('estado')==='Pedido'?'Pendiente':value('estado');
   const rows=data.filter(r=>(!value('activos')||isActive(r['estado']))&&(!value('fecha')||r['prevista']===value('fecha'))
    &&(!value('desde')||num(r['id'])<num(value('desde')))&&(!value('pedido')||r['id']===value('pedido'))
    &&[r['cliente'],r['producto'],r['referencia'],r['buscador_cedula'],r['id'],r['numero'],r['documento_numero']].some(v=>has(v,term)));
   if(value('activos'))rows.sort(activeSort('prevista','hora','id'));
   const counts:Record<string,number>={};for(const r of rows)counts[r['estado']]=(counts[r['estado']]??0)+1;
   const filtered=rows.filter(r=>!fil||fil===r['estado']);
   const cliente=cid?client(cid)?.['nombre_completo']??data[0]?.['cliente']??'':null;
   if(!paging)return {cliente,pedidos:filtered.slice(0,30).map(dto),siguiente:filtered.length>30?filtered[29]['id']:null};
   const pg=page(filtered,q,'pagina',value('activos')?5:20);
   return {cliente,pedidos:pg.items.map(dto),siguiente:null,total:filtered.length,pagina:pg.paginacion.paginaActual,
     conteos:Object.entries(counts).map(([estado,cantidad])=>({estado,cantidad})),paginacion:pg.paginacion};
  }
  const rows=data.map(dto);
  const debe=rows.filter(r=>num(r['saldo'])>0);
  const saldoVentas={pendiente:decimal(debe.reduce((n,r)=>n+cents(r['saldo']),0n)),cantidad:debe.length,porConciliar:rows.filter(r=>r['saldo']==null).length,
    detalle:debe.map(r=>({...r,fecha:r['ingreso'],documentoTipo:r['documento_tipo'],documentoNumero:r['documento_numero']}))};
  if(value('soloResumen'))return {saldoVentas:without(saldoVentas,'detalle')};
  const conf=rows.filter(r=>tailored(r)&&isActive(r['estado'])).sort(activeSort('prevista','hora','id'));
  const anteriores=rows.filter(r=>!r['documento']&&!(tailored(r)&&isActive(r['estado'])));
  const docs=(copy.documents??[]).filter(d=>String(d['id_cliente'])===cid);
  const byDoc=grouped(rows,'documento');
  const docPage=page(docs,q,'paginaDocumentos'), prevPage=page(anteriores,q,'paginaAnteriores'), confPage=page(conf,q,'paginaConfecciones');
  const line=(r:Row)=>({...r,fecha:r['ingreso'],documentoTipo:r['documento_tipo'],documentoNumero:r['documento_numero']});
  return {saldoVentas,totalConfecciones:conf.length,totalAnteriores:anteriores.length,totalDocumentos:docs.length,
    confecciones:confPage.items.map(line), anteriores:prevPage.items.map(line),siguiente:null,siguienteAnterior:null,
    documentos:docPage.items.map(r=>({...without(r,'id_cliente'),lineas:(byDoc.get(r['id'])??[]).map(line)})),
    paginacion:{documentos:docPage.paginacion,anteriores:prevPage.paginacion,confecciones:confPage.paginacion}};
 }
 return undefined;
}

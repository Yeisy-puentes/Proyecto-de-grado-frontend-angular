import {page, type OperationalCopy} from './operational-copy';
type Row=Record<string,any>;
const n=(x:unknown)=>Number(x)||0;
function money(x:unknown):bigint{
 const m=/^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(String(x??''));
 if(!m)return 0n;
 return (m[1]?-1n:1n)*(BigInt(m[2])*100n+BigInt((m[3]??'').padEnd(2,'0')));
}
const decimal=(c:bigint)=>{const v=c<0n?-c:c;return (c<0n?'-':'')+v/100n+'.'+String(v%100n).padStart(2,'0');};
const sum=(xs:Row[],key:string)=>decimal(xs.reduce((t,r)=>t+money(r[key]),0n));
const byMoney=(a:unknown,b:unknown)=>money(a)<money(b)?-1:money(a)>money(b)?1:0;
const compare=(a:unknown,b:unknown)=>String(a??'').localeCompare(String(b??''),'es');
const normal=(s:unknown)=>String(s??'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().trim();
function groups(rows:Row[],by:(r:Row)=>string){
 const map=new Map<string,Row[]>();
 for(const r of rows){const key=by(r);const list=map.get(key);if(list)list.push(r);else map.set(key,[r]);}
 return [...map];
}
const code=(r:Row)=>'R'+String(r['numero_visible']).padStart(3,'0');
const inRange=(v:string,from:string,to:string)=>!!v&&v>=from&&v<=to;
export function readOfflineReport(copy:OperationalCopy,route:string,q:URLSearchParams,now:number):unknown{
 if(!['resumen','ingresos','arreglos','clientes','productos','por-cobrar'].includes(route.slice('/reportes/'.length)))return;
 const desde=q.get('desde')||'1970-01-01',hasta=q.get('hasta')||new Date(now).toISOString().slice(0,10),agrupacion=q.get('agrupar')||'mes';
 const range={desde,hasta,agrupacion};
 const within=(date:string)=>inRange(date,desde,hasta);
 const term=normal(q.get('buscar')??q.get('q'));
 const matches=(...values:unknown[])=>!term||values.some(v=>normal(v).includes(term));
 const period=(day:string):string=>{
  if(agrupacion==='mes')return day.slice(0,7);
  if(agrupacion!=='semana')return day;
  const d=new Date(day+'T00:00:00Z'); d.setUTCDate(d.getUTCDate()-((d.getUTCDay()+6)%7));return d.toISOString().slice(0,10);
 };
 if(route==='/reportes/por-cobrar'){
  const tipo=q.get('tipo')||'todos',vista=q.get('vista')||'todos';
  const rows=(copy.reportReceivables??[]).filter(r=>(tipo==='todos'||r['tipo']===tipo)&&(vista==='todos'||!!r['revisar']===(vista==='revisar'))
      &&(matches(r['cliente'],r['detalle'])||String(r['numero'])===term.replace(/^#/,'')))
    .sort((a,b)=>n(a['revisar'])-n(b['revisar'])||byMoney(b['saldo'],a['saldo'])||compare(a['fecha'],b['fecha'])||compare(a['tipo'],b['tipo'])||n(a['id'])-n(b['id']));
  const {items,paginacion}=page(rows,q);
  const flagged=rows.filter(r=>!!r['revisar']);
  return {items,paginacion,pagina:paginacion.paginaActual,pageSize:paginacion.registrosPorPagina,resumen:{
    cantidad:rows.length,total:sum(rows,'saldo'),arreglos:rows.filter(r=>r['tipo']==='arreglo').length,
    pedidos:rows.filter(r=>r['tipo']==='pedido').length,revisar:flagged.length,totalRevisar:sum(flagged,'saldo')}};
 }
 if(route==='/reportes/productos'){
  const sales=(copy.reportOrders??copy.orders??[]).filter(r=>within(r['ingreso']));
  const cash=(copy.reportOrderPayments??copy.orderPayments??[]).filter(r=>within(r['fecha']));
  const totals=(rows:Row[])=>{
   let net=0n,sin_importe=0;
   for(const r of rows){
    const v=money(r['valor']),d=money(r['descuento']);
    if(r['valor']==null||r['descuento']==null||d<0n||v<d)sin_importe++;
    else net+=v-d;
   }
   return {partidas:rows.length,unidades:rows.reduce((a,r)=>a+n(r['cantidad']),0),vendido:decimal(net),sin_importe};
  };
  const vs=new Map(groups(sales,r=>period(r['ingreso']))), cs=new Map(groups(cash,r=>period(r['fecha'])));
  const periodos=[...new Set([...vs.keys(),...cs.keys()])].sort().reverse().map(p=>({periodo:p,...totals(vs.get(p)??[]),cobrado:sum(cs.get(p)??[],'monto')}));
  const productos=groups(sales,r=>String(r['producto']??'').trim()||'Producto sin nombre').map(([producto,rows])=>({producto,...totals(rows)}))
   .sort((a,b)=>b.unidades-a.unidades||compare(a.producto,b.producto));
  return {...range,totales:{...totals(sales),cobrado:sum(cash,'monto')},periodos,productos};
 }
 const repairs=copy.reportRepairs??copy.repairs??[];
 const byRepair=new Map(repairs.map(r=>[String(r['id_arreglo']),r]));
 const jobs=repairs.filter(r=>within(r['fecha_ingreso']));
 const cash=(copy.reportPayments??copy.payments??[]).filter(r=>within(r['fecha_pago'])).flatMap(r=>{
  const job=byRepair.get(String(r['id_arreglo']));
  return job?[{...r,numero_visible:job['numero_visible'],nombre_completo:job['nombre_completo'],descripcion:job['descripcion'],id_cliente:job['id_cliente']}]:[];
 }) as Row[];
 const countClients=groups(jobs,r=>String(r['id_cliente']));
 const totals={arreglos_periodo:jobs.length,valor_total:sum(jobs,'valor'),cobrado:sum(cash,'monto'),pendiente:sum(jobs,'saldo_pendiente'),clientes_activos:countClients.length};
 const byState=groups(jobs,r=>r['nombre_estado']).map(([nombre_estado,rows])=>({nombre_estado,total:rows.length}));
 const income=groups(cash,r=>period(r['fecha_pago'])).map(([periodo,rows])=>({periodo,cobrado:sum(rows,'monto'),pagos:rows.length})).sort((a,b)=>compare(a.periodo,b.periodo));
 if(route==='/reportes/resumen')return {...range,totales:totals,porEstado:byState,ingresosPorPeriodo:income};
 if(route==='/reportes/ingresos'){
  const filtered=cash.filter(r=>{
    const [y,m,d]=String(r['fecha_pago']).split('-');
    return matches(code(r),r['nombre_completo'],r['tipo_pago'],r['fecha_pago'],d+'/'+m+'/'+y,d+'/'+m+'/'+y.slice(-2));
  }).sort((a,b)=>compare(b['fecha_pago'],a['fecha_pago'])||n(b['id_pago'])-n(a['id_pago']));
  const {items,paginacion}=page(filtered,q);
  const porTipoPago=groups(cash,r=>r['tipo_pago']).map(([tipo_pago,rows])=>({tipo_pago,cobrado:sum(rows,'monto'),pagos:rows.length}))
    .sort((a,b)=>byMoney(b.cobrado,a.cobrado));
  return {...range,detalle:items,paginacion,porPeriodo:income,porTipoPago,totales:{cobrado:sum(cash,'monto'),pagos:cash.length},
    totalesFiltrados:{cobrado:sum(filtered,'monto'),pagos:filtered.length},totalesPeriodo:totals};
 }
 if(route==='/reportes/arreglos'){
  const rows=jobs.filter(r=>matches(code(r),r['nombre_completo'],r['descripcion'],r['nombre_estado'],r['nombre_estado']==='En Proceso'?'En Taller':''))
    .sort((a,b)=>compare(b['fecha_ingreso'],a['fecha_ingreso'])||n(b['id_arreglo'])-n(a['id_arreglo']));
  const {items,paginacion}=page(rows,q);
  const porPeriodo=groups(jobs,r=>period(r['fecha_ingreso'])).map(([periodo,group])=>({periodo,total:group.length})).sort((a,b)=>compare(a.periodo,b.periodo));
  return {...range,porEstado:byState,porPeriodo,listado:items,paginacion,totalesPeriodo:totals};
 }
 const perClient=countClients.map(([id,rows])=>({id_cliente:n(id),nombre_completo:rows[0]['nombre_completo'],total_arreglos:rows.length,
   total_facturado:sum(rows,'valor'),total_cobrado:sum(rows,'pagado'),saldo:sum(rows,'saldo_pendiente')}));
 const topClientes=[...perClient].sort((a,b)=>b.total_arreglos-a.total_arreglos||a.id_cliente-b.id_cliente).slice(0,10);
 const rows=perClient.filter(r=>matches(r.nombre_completo)).sort((a,b)=>compare(a.nombre_completo,b.nombre_completo)||a.id_cliente-b.id_cliente);
 const {items,paginacion}=page(rows,q);
 return {desde,hasta,topClientes,resumenPorCliente:items,paginacion,totalesPeriodo:totals,totalesFiltrados:{
   total_arreglos:rows.reduce((a,r)=>a+r.total_arreglos,0),total_facturado:sum(rows,'total_facturado'),total_cobrado:sum(rows,'total_cobrado'),saldo:sum(rows,'saldo')}};
}

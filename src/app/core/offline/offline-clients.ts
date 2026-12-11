import { ApiCliente } from '../models/api.model';
import { Pagina } from '../models/paginacion.model';
import { cacheAge } from './offline-policy';
type Snapshot={key:string;at:number;body:unknown};
const normal=(value:unknown)=>String(value??'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
export function clientsFromSnapshots(rows:Snapshot[],owner:string,permissions:string,path:string,now=Date.now()):Pagina<ApiCliente>|ApiCliente[]|undefined{
  if(!path.startsWith('/clientes?'))return;
  const byId=new Map<number,ApiCliente>();
  let found=false;
  for(const row of [...rows].sort((a,b)=>b.at-a.at)){
    const [id,scope,route]=JSON.parse(row.key) as [string,string,string];
    if(id!==owner||scope!==permissions||now-row.at>cacheAge||!/^\/clientes(?:[?]|\/\d+$)/.test(route))continue;
    found=true;
    const body=row.body as Partial<Pagina<ApiCliente> & ApiCliente>|ApiCliente[]|null;
    const items=Array.isArray(body)?body:body?.items??(body?.id_cliente?[body as ApiCliente]:[]);
    for(const item of items){if(item.id_cliente&&!byId.has(item.id_cliente))byId.set(item.id_cliente,item);}
  }
  if(!found)return;
  const params=new URLSearchParams(path.split('?')[1]);
  const term=normal(params.get('buscar')?.trim());
  const results=[...byId.values()].filter(x=>[x.nombre_completo,x.cedula,x.telefono].some(v=>normal(v).includes(term)));
  if(!params.has('porPagina')&&!params.has('pagina'))return results.slice(0,50);
  const size=Math.min(100,Math.max(1,parseInt(params.get('porPagina')??'20',10)||20));
  const totalPaginas=Math.ceil(results.length/size);
  const paginaActual=Math.min(Math.max(totalPaginas,1),Math.max(1,parseInt(params.get('pagina')??'1',10)||1));
  const desde=Math.min(Math.max(1,paginaActual-4),Math.max(1,totalPaginas-9));
  const items=results.slice((paginaActual-1)*size,paginaActual*size);
  const tienePaginaPrevia=paginaActual>1,tienePaginaSiguiente=paginaActual<totalPaginas;
  return {items,paginacion:{
    totalRegistros:results.length,registrosEnPagina:items.length,registrosPorPagina:size,totalPaginas,paginaActual,
    numerosDePagina:Array.from({length:Math.min(totalPaginas,10)},(_,i)=>desde+i),
    tienePaginaPrevia,tienePaginaSiguiente,paginaPrevia:tienePaginaPrevia?paginaActual-1:null,paginaSiguiente:tienePaginaSiguiente?paginaActual+1:null,
  }};
}

import { describe, expect, it } from 'vitest';
import { clientsFromSnapshots } from './offline-clients';
describe('Búsqueda en los clientes consultados',()=>{
 it('filtra localmente, pagina y excluye otras cuentas, permisos y caché vencido',()=>{
   const now=Date.now();
   const record=(owner:string,scope:string,id:number,name:string,at=now)=>({
     key:JSON.stringify([owner,scope,'/clientes/'+id]),at,body:{id_cliente:id,nombre_completo:name},
   });
   const rows=[record('1','actual',1,'María'),record('1','actual',2,'Ana'),
     record('2','actual',3,'María'),record('1','anterior',4,'María'),record('1','actual',5,'María',1)];
   expect(clientsFromSnapshots(rows,'1','actual','/clientes?buscar=maria&pagina=2&porPagina=1',now))
     .toMatchObject({items:[{id_cliente:1}],paginacion:{totalRegistros:1,paginaActual:1,tienePaginaSiguiente:false}});
 });
});

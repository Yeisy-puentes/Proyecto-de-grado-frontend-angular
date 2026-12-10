import {describe,expect,it} from 'vitest';
import {OperationalCopy,readOperationalCopy} from './operational-copy';
const copy:OperationalCopy={version:2,at:Date.now(),
 access:{contacts:true,repairs:true,orders:true,products:true,agenda:true,dashboard:true},
 clients:[{id_cliente:2,nombre_completo:'Álvaro',cedula:'9898'},{id_cliente:1,nombre_completo:'Cliente visible'}],
 repairs:[{id_arreglo:5,id_cliente:2,nombre_estado:'Pendiente',descripcion:'Ajuste nuevo',nombre_completo:'Álvaro',fecha_ingreso:'2026-12-09',fecha_entrega:'2026-12-11',saldo_pendiente:'120.03'}],
 payments:[{id_pago:1,id_arreglo:5,monto:'30.00',tipo_pago:'Efectivo'}],
 orders:[{id:'3',numero:'9',cliente_id:2,cliente:'Álvaro',producto:'Prenda',talla:'Sobre medidas',modalidad:'a_medida',estado:'Listo',prevista:'2026-12-11',hora:'17:30',valor:'200.00',descuento:'30.01',saldo_verificable:1,documento:'1'}],
 documents:[{id:'1',id_cliente:2,tipo:'remision'}],orderPayments:[{id:'1',pedido:'3',monto:'20.03'}],
 measurements:[{id:'8',id_cliente:2,dimensiones:'{"cintura":"78"}'}],products:[{id:'1',nombre:'Producto',activo:1,precio:'100.00'}],
 stock:[{id:'1',talla:'M',cantidad:3}]};
describe('Copia operativa sin visitas previas',()=>{
 it('busca por nombre o documento, pagina y calcula historiales',()=>{
  expect(readOperationalCopy(copy,'/clientes?pagina=1&porPagina=1&buscar=alvaro')).toMatchObject({items:[{id_cliente:2}],paginacion:{totalRegistros:1}});
  expect(readOperationalCopy(copy,'/clientes/2')).toMatchObject({nombre_completo:'Álvaro'});
  expect(readOperationalCopy(copy,'/arreglos?pagina=1&porPagina=5&id_cliente=2&vista=activos-cliente')).toMatchObject({items:[{id_arreglo:5,ultimo_metodo:'Efectivo'}]});
  expect(readOperationalCopy(copy,'/arreglos?pagina=1&id_cliente=2&vista=resumen-cliente')).toMatchObject({resumen:{pendiente:'120.03'}});
  expect(readOperationalCopy(copy,'/ventas-productos/clientes/2?paginaDocumentos=1')).toMatchObject({totalDocumentos:1,saldoVentas:{pendiente:'149.96'}});
 });
 it('devuelve agenda, medidas y existencias sin llamar al servidor',()=>{
  expect(readOperationalCopy(copy,'/agenda-entregas?desde=2026-12-11&hasta=2026-12-11')).toMatchObject({eventos:[{pedidoId:'3',tipo:'confeccion'}],arreglos:[{id_arreglo:5}]});
  expect(readOperationalCopy(copy,'/medidas-clientes/2')).toMatchObject({medidas:[{dimensiones:{cintura:'78'}}]});
  expect(readOperationalCopy(copy,'/ventas-productos/catalogo')).toMatchObject([{stock:[{talla:'M',cantidad:3}]}]);
 });
 it('no proyecta cuentas ni permisos ajenos',()=>{
  const agenda={...copy,access:{contacts:false,repairs:false,orders:false,products:false,agenda:true,dashboard:false}};
  expect(readOperationalCopy(agenda,'/clientes/2')).toBeUndefined();
  expect(readOperationalCopy(agenda,'/pedidos-productos?pagina=1')).toBeUndefined();
  for(const path of ['/auth/me','/usuarios','/roles','/configuracion/correo'])expect(readOperationalCopy(copy,path)).toBeUndefined();
 });
});

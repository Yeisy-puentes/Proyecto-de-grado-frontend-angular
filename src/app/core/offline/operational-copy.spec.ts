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
 it('conserva pedidos antiguos sin documento y sus abonos sin fecha en la copia operativa',()=>{
  const historical:OperationalCopy={...copy,
   orders:[{id:'71',numero:'2864',cliente_id:2,producto:'Producto histórico ficticio',
    modalidad:'a_medida',estado:'Entregado',documento:null,ingreso:'2016-02-26',
    valor:'200.00',descuento:'0.00',saldo_verificable:1}],
   documents:[],orderPayments:[{id:'8',pedido:'71',clase:'abono',monto:'200.00',fecha:null,metodo:null}]};
  expect(readOperationalCopy(historical,'/ventas-productos/clientes/2?paginaAnteriores=1')).toMatchObject({
   totalAnteriores:1,totalConfecciones:0,totalDocumentos:0,
   saldoVentas:{pendiente:'0.00',cantidad:0},
   anteriores:[{id:'71',numero:'2864',fecha:'2016-02-26',pagado:'200.00',saldo:'0.00'}],
  });
  expect(readOperationalCopy(historical,'/pedidos-productos/clientes/2?pedido=71')).toMatchObject({
   pedidos:[{id:'71',pagos:[{id:'8',monto:'200.00',fecha:null,metodo:null}]}],
  });
 });
 it('no proyecta cuentas ni permisos ajenos',()=>{
  const agenda={...copy,access:{contacts:false,repairs:false,orders:false,products:false,agenda:true,dashboard:false}};
  expect(readOperationalCopy(agenda,'/clientes/2')).toBeUndefined();
  expect(readOperationalCopy(agenda,'/pedidos-productos?pagina=1')).toBeUndefined();
  for(const path of ['/auth/me','/usuarios','/roles','/configuracion/correo'])expect(readOperationalCopy(copy,path)).toBeUndefined();
 });
});

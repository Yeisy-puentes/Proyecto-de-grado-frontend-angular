import {describe,expect,it} from 'vitest';
import {OperationalCopy,readOperationalCopy} from './operational-copy';
const data:OperationalCopy={version:2,at:Date.now(),
 access:{contacts:false,repairs:false,orders:false,products:false,agenda:false,dashboard:false,reports:true},
 reportRepairs:[
  {id_arreglo:8,id_cliente:9,nombre_completo:'Cliente A',descripcion:'Primer arreglo',nombre_estado:'Listo',numero_visible:'8',fecha_ingreso:'2026-12-09',valor:'50.00',pagado:'20.12',saldo_pendiente:'29.88'},
  {id_arreglo:9,id_cliente:9,nombre_completo:'Cliente A',descripcion:'Segundo arreglo',nombre_estado:'Entregado',numero_visible:'9',fecha_ingreso:'2026-11-09',valor:'100.00',pagado:'100.00',saldo_pendiente:'0.00'}],
 reportPayments:[{id_pago:1,id_arreglo:8,fecha_pago:'2026-12-09',monto:'20.12',tipo_pago:'Efectivo'},{id_pago:2,id_arreglo:9,fecha_pago:'2026-12-09',monto:'100.00',tipo_pago:'Transferencia'}],
 reportOrders:[{ingreso:'2026-12-09',producto:'Faja',cantidad:2,valor:'100.00',descuento:'10.00'}],
 reportOrderPayments:[{fecha:'2026-12-10',monto:'89.11'}],
 reportReceivables:[{id:'8',numero:'8',tipo:'arreglo',cliente:'Cliente A',saldo:'29.88',fecha:'2026-12-09',revisar:0},{id:'1',numero:'1',tipo:'pedido',cliente:'Cliente A',saldo:'0.89',fecha:'2026-12-09',revisar:1}]};
const dec='?desde=2026-12-01&hasta=2026-12-20';
describe('Primera visita de Informes sin red',()=>{
 it('separa las fechas de los ingresos de las fechas de los arreglos y respeta filtros',()=>{
  expect(readOperationalCopy(data,'/reportes/resumen'+dec)).toMatchObject({totales:{arreglos_periodo:1,cobrado:'120.12',pendiente:'29.88'}});
  expect(readOperationalCopy(data,'/reportes/ingresos'+dec+'&buscar=efectivo&agrupar=semana')).toMatchObject({
   detalle:[{id_pago:1}],totalesFiltrados:{cobrado:'20.12'},totales:{cobrado:'120.12'},porPeriodo:[{periodo:'2026-12-07'}]});
  expect(readOperationalCopy(data,'/reportes/arreglos'+dec+'&buscar=PRIMER')).toMatchObject({listado:[{id_arreglo:8}]});
  expect(readOperationalCopy(data,'/reportes/clientes'+dec)).toMatchObject({resumenPorCliente:[{id_cliente:9,total_arreglos:1,saldo:'29.88'}]});
 });
 it('calcula productos y pendientes sin abrir rutas ajenas',()=>{
  expect(readOperationalCopy(data,'/reportes/productos'+dec)).toMatchObject({totales:{vendido:'90.00',cobrado:'89.11',unidades:2}});
  expect(readOperationalCopy(data,'/reportes/por-cobrar?tipo=pedido&vista=revisar')).toMatchObject({resumen:{total:'0.89',totalRevisar:'0.89',cantidad:1}});
  for(const uri of ['/clientes/9','/arreglos/8','/configuracion/correo','/reportes/excel','/reportes/pdf'])expect(readOperationalCopy(data,uri)).toBeUndefined();
 });
});

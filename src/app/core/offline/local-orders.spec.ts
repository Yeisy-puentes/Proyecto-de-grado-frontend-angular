import { describe, expect, it } from 'vitest';
import type { Pending } from './offline-db';
import { localOrderBalance, projectLocalSales } from './local-orders';

const cliente = 'a'.repeat(32), operacion='b'.repeat(32);
const row=(path:string, body:Record<string,unknown>,issue?:string):Pending=>({
 owner:'1', key:'1:'+body['operacion'],path,body,created:'2026-12-10T05:00:00Z',title:'Prueba',issue,
});
const base={operacion,tipo:'remision',fecha:'2026-12-10',abono:{monto:'20000'},
 lineas:[{productoNombre:'Prenda sintética',precioEsperado:'24000',cantidad:2,modalidad:'a_medida',descuento:'0',prevista:'2026-12-18',hora:'17:30'}]};
describe('Proyección local de una venta',()=>{
 it('muestra el pedido en su fecha prevista y cuenta solo el saldo que falta',()=>{
  const [v]=projectLocalSales([row('/clientes',{operacion:cliente,nombre_completo:'Cliente ficticio'}),
    row('/ventas-productos/clientes/local-'+cliente,base)]);
  expect(v.lineas[0]).toMatchObject({cliente:'Cliente ficticio',numero:'',prevista:'2026-12-18',valor:'48000.00',pagado:'20000.00',saldo:'28000.00',estado:'Pendiente'});
  expect(localOrderBalance(v.lineas)).toMatchObject({cents:2800000n});
 });
 it('reparte el abono entre partidas sin contarlo dos veces y excluye conflictos del saldo',()=>{
  const body={...base,abono:{monto:'30000'},lineas:base.lineas.flatMap(l=>[{...l,cantidad:1},{...l,cantidad:1}])};
  const [v]=projectLocalSales([row('/ventas-productos/clientes/1',body)]);
  expect(v.lineas.map(p=>[p.pagado,p.saldo])).toEqual([['24000.00','0.00'],['6000.00','18000.00']]);
  expect(localOrderBalance(v.lineas).cents).toBe(1800000n);
  expect(localOrderBalance(v.lineas.map(p=>({...p,issue:'Conflicto'}))).cents).toBe(0n);
 });
});

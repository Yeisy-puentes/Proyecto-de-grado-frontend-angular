import { describe, expect, it } from 'vitest';
import { agruparEntregas, contarEntregas, type EntregaDashboard } from './entregas-dashboard';

const item = (tipo: EntregaDashboard['tipo'], id: string, fecha: string|null,
  estado: EntregaDashboard['estado'] = 'pendiente'): EntregaDashboard =>
  ({tipo,id,numero:id,fecha,estado,hora:'17:30',clienteId:1,cliente:'Cliente ficticio',detalle:null});

describe('Dashboard de entregas', () => {
  it('cuenta un arreglo y un pedido del mismo día incluso si sus IDs internos coinciden', () => {
    const rows = [item('arreglo','1','2026-12-08'), item('pedido','1','2026-12-08')];
    expect(contarEntregas(agruparEntregas(rows,'2026-12-08','2026-12-09').hoy))
      .toEqual({arreglos:1,pedidos:1});
  });
  it('separa mañana, atrasadas, próximas y listas sin fecha', () => {
    const rows = [item('arreglo','1','2026-12-07'),item('pedido','2','2026-12-09'),
      item('pedido','3','2026-12-10'),item('pedido','4',null,'listo')];
    const g = agruparEntregas(rows,'2026-12-08','2026-12-09');
    expect([g.hoy,g.atrasadas,g.manana,g.proximas,g.listos].map(x=>x.map(v=>v.id)))
      .toEqual([[],['1'],['2'],['3'],['4']]);
  });
});

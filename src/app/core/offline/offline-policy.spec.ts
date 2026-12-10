import { describe, expect, it } from 'vitest';
import { canReadOffline, isOfflinePending, offlineWrite } from './offline-policy';
describe('Límites de Interfajas sin conexión',()=>{
  it('no permite descargar todos los clientes ni cachear credenciales o configuración',()=>{
    for(const path of ['/clientes','/arreglos','/pagos','/auth/me','/configuracion/correo','/reportes/exportar','/usuarios']) expect(canReadOffline(path)).toBe(false);
    for(const path of ['/clientes?pagina=1','/clientes/22','/arreglos/3','/agenda-entregas?desde=2026-12-10','/pagos?id_arreglo=-1','/tipos-pago'])expect(canReadOffline(path)).toBe(true);
  });
  it('encola altas, abonos y movimientos de pedidos; no autoriza correos directos',()=>{
    expect(offlineWrite('/arreglos',{})).toBeTruthy();
    expect(offlineWrite('/clientes',{})).toBe('Nuevo cliente');
    expect(offlineWrite('/usuarios',{})).toBeNull();
    expect(offlineWrite('/ventas-productos/clientes/12',{})).toBeTruthy();
    expect(offlineWrite('/pedidos-productos/clientes/12/8/movimientos',{accion:'abono'})).toBeTruthy();
    expect(offlineWrite('/pedidos-productos/clientes/12/8/movimientos',{accion:'listo'})).toBe('Pedido listo');
    expect(offlineWrite('/pedidos-productos/clientes/12/8/movimientos',{accion:'entrega'})).toBe('Entrega de pedido');
    expect(offlineWrite('/arreglos/1/notificar',{})).toBe(null);
    expect(isOfflinePending({error:{codigo:'PENDIENTE_LOCAL'}})).toBe(true);
    expect(isOfflinePending({status:0})).toBe(false);
  });
});

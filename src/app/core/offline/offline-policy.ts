import { environment } from '../../../environments/environment';
export const OFFLINE_AVAILABLE = !('offline' in environment) || environment.offline !== false;
export const pendingMessage = 'Guardado correctamente.';
const prefix = 'interfajas.sin-conexion.';
export const cacheAge = 12 * 60 * 60 * 1000;
export function offlineEnabled(owner: string): boolean {
  if(!OFFLINE_AVAILABLE)return false;
  try { return localStorage.getItem(prefix + owner) === '1'; } catch { return false; }
}
export function setOfflineEnabled(owner: string, enabled: boolean): void {
  if (enabled) localStorage.setItem(prefix + owner, '1');
  else localStorage.removeItem(prefix + owner);
}
export function canReadOffline(path: string): boolean {
  if (/^\/reportes\/(?:resumen|ingresos|arreglos|clientes|productos|por-cobrar)(?:\?|$)/.test(path)) return true;
  if (/^\/pagos\?id_arreglo=-?\d+$/.test(path)) return true;
  if (/^\/(clientes|arreglos)(?:\?|$)/.test(path) && !/[?&](buscar|pagina|id_cliente|fecha_entrega)=/.test(path)) return false;
  return /^\/(?:agenda-entregas|dashboard-entregas(?:\/(?:resumen|detalle))?|recordatorios|estados|tipos-pago|clientes(?:\/\d+)?|arreglos(?:\/-?\d+)?|pedidos-productos(?:\/(?:catalogo|clientes\/\d+))?|catalogo-productos(?:\/\d+\/inventario)?|medidas-clientes\/\d+|ventas-productos\/(?:catalogo|clientes\/\d+))(?:\?|$)/.test(path);
}
export function offlineWrite(path: string, body: Record<string,unknown>, method='POST'): string | null {
  if(method==='PUT')return /^\/clientes\/[1-9]\d{0,9}$/.test(path)&&body['base'] ? 'Editar cliente' : null;
  if(method!=='POST')return null;
  if (path === '/clientes') return 'Nuevo cliente';
  if (/^\/medidas-clientes\/(?:[1-9]\d{0,9}|local-[0-9a-f]{32})$/.test(path)) return 'Nueva toma de medidas';
  if(/^\/arreglos\/(?:[1-9]\d{0,9}|local-[0-9a-f]{32})\/estado$/.test(path))return 'Estado de arreglo';
  if (path === '/arreglos') return 'Nuevo arreglo';
  if (path === '/pagos') return 'Abono de arreglo';
  if (/^\/ventas-productos\/clientes\/(?:\d+|local-[0-9a-f]{32})$/.test(path)) return 'Nueva venta';
  if (/^\/pedidos-productos\/clientes\/\d+\/\d+\/movimientos$/.test(path)) {
    const names:Record<string,string>={abono:'Abono de pedido',confeccion:'Pedido en confección',listo:'Pedido listo',entrega:'Entrega de pedido'};
    const action=body['accion'];
    return typeof action==='string'&&Object.hasOwn(names,action)?names[action]:null;
  }
  return null;
}
export function isOfflinePending(e: unknown): boolean {
  return typeof e === 'object' && e !== null && 'error' in e &&
    (e.error as {codigo?:string}|null)?.codigo === 'PENDIENTE_LOCAL';
}

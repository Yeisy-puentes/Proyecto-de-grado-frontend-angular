export type GrupoEntrega = 'hoy' | 'manana' | 'listos' | 'atrasadas';
export type TipoEntrega = 'arreglo' | 'pedido';
export type EntregaDashboard = {
  tipo: TipoEntrega; id: string; numero: string;
  clienteId: number; cliente: string; detalle: string | null;
  fecha: string | null; hora: string | null; estado: 'pendiente' | 'en_proceso' | 'listo';
};

export function agruparEntregas(items: EntregaDashboard[], hoy: string, manana: string) {
  const ordenados = [...items].sort((a,b) =>
    (a.fecha ?? '9999').localeCompare(b.fecha ?? '9999') ||
    (a.hora ?? '99:99').localeCompare(b.hora ?? '99:99'));
  return {
    hoy: ordenados.filter(e=>e.fecha===hoy),
    manana: ordenados.filter(e=>e.fecha===manana),
    listos: ordenados.filter(e=>e.estado==='listo').sort((a,b)=>(b.fecha??'').localeCompare(a.fecha??'')||(b.hora??'').localeCompare(a.hora??'')),
    atrasadas: ordenados.filter(e=>!!e.fecha && e.fecha<hoy),
    proximas: ordenados.filter(e=>!!e.fecha && e.fecha>manana),
  };
}

export function contarEntregas(items: EntregaDashboard[]) {
  const arreglos = items.filter(e=>e.tipo==='arreglo').length;
  return { arreglos, pedidos: items.length-arreglos };
}

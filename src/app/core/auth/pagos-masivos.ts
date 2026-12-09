export const puedeRegistrarPagosMasivos = (rol: string | null | undefined): boolean =>
  rol === 'Superadministrador' || rol === 'Administrador';

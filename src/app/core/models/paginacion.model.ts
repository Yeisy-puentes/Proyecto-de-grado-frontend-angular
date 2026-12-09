export interface Paginacion {
  totalRegistros: number;
  registrosEnPagina: number;
  registrosPorPagina: number;
  totalPaginas: number;
  paginaActual: number;
  numerosDePagina: number[];
  tienePaginaPrevia: boolean;
  tienePaginaSiguiente: boolean;
  paginaPrevia: number | null;
  paginaSiguiente: number | null;
}
export interface Pagina<T> { items: T[]; paginacion: Paginacion; }

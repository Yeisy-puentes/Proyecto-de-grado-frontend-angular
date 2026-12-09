import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';
import {
  ApiReporteArreglosPaginado,
  ApiReporteClientesPaginado,
  ApiReporteIngresosPaginado,
  ApiReporteResumen,
  ApiReporteProductos,
  ReportGrouping,
  ReportType,
} from '../models/api.model';

export interface DateRange {
  desde?: string;
  hasta?: string;
  /** Agrupación de gráficas y tablas por período (por defecto mes). */
  agrupar?: ReportGrouping;
}

export interface DetallePaginado {
  pagina: number;
  porPagina: number;
  buscar: string;
}

/** Consume /api/reportes (datos y exportación a Excel / PDF). */
@Injectable({ providedIn: 'root' })
export class ReportService {
  private readonly http = inject(HttpClient);
  private readonly url = `${environment.apiUrl}/reportes`;

  getResumen(range: DateRange): Promise<ApiReporteResumen> {
    return firstValueFrom(this.http.get<ApiReporteResumen>(`${this.url}/resumen`, { params: this.params(range) }));
  }

  getIngresos(range: DateRange, detalle: DetallePaginado): Promise<ApiReporteIngresosPaginado> {
    return firstValueFrom(this.http.get<ApiReporteIngresosPaginado>(`${this.url}/ingresos`, { params: this.params(range, detalle) }));
  }

  getArreglos(range: DateRange, detalle: DetallePaginado): Promise<ApiReporteArreglosPaginado> {
    return firstValueFrom(this.http.get<ApiReporteArreglosPaginado>(`${this.url}/arreglos`, { params: this.params(range, detalle) }));
  }

  getClientes(range: DateRange, detalle: DetallePaginado): Promise<ApiReporteClientesPaginado> {
    return firstValueFrom(this.http.get<ApiReporteClientesPaginado>(`${this.url}/clientes`, { params: this.params(range, detalle) }));
  }

  getProductos(range: DateRange): Promise<ApiReporteProductos> {
    return firstValueFrom(this.http.get<ApiReporteProductos>(`${this.url}/productos`, { params: this.params(range) }));
  }

  /** Descarga el reporte generado por el backend (el token va en el header, por eso no se usa un <a href>). */
  async download(format: 'excel' | 'pdf', tipo: ReportType, range: DateRange): Promise<void> {
    const params = this.params(range).set('tipo', tipo);
    const blob = await firstValueFrom(this.http.get(`${this.url}/${format}`, { params, responseType: 'blob' }));
    const extension = format === 'excel' ? 'xlsx' : 'pdf';
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `reporte-${tipo}-${range.desde ?? 'inicio'}_a_${range.hasta ?? 'hoy'}.${extension}`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }

  private params(range: DateRange, detalle?: DetallePaginado): HttpParams {
    let params = new HttpParams();
    if (range.desde) params = params.set('desde', range.desde);
    if (range.hasta) params = params.set('hasta', range.hasta);
    if (range.agrupar) params = params.set('agrupar', range.agrupar);
    if (detalle) {
      params = params.set('pagina', detalle.pagina).set('porPagina', detalle.porPagina);
      if (detalle.buscar) params = params.set('buscar', detalle.buscar);
    }
    return params;
  }
}

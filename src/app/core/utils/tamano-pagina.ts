import { computed, inject, signal } from '@angular/core';
import { AuthService } from '../auth/auth.service';
import { ToastService } from '../services/toast.service';

export const TAMANOS_PAGINA = [5, 10, 20, 50] as const;
export const MEDIA_PAGINA_MOVIL = '(max-width: 767px)';
const esTamano = (valor: unknown): valor is number => TAMANOS_PAGINA.some(n => n === valor);
export function tamanoPorDefecto(): number {
  return globalThis.matchMedia?.(MEDIA_PAGINA_MOVIL)?.matches ? 10 : 20;
}

/** Se sincroniza por cuenta a través de /auth/me; el valor del dispositivo solo es el predeterminado. */
export function preferenciaTamanoPagina(vista: string) {
  const auth = inject(AuthService);
  const toast = inject(ToastService);
  const inicial = tamanoPorDefecto();
  const pendiente = signal<{usuario:number;valor:number}|null>(null);
  let intento = 0;
  return {
    tamano: computed(() => {
      const usuario = auth.user?.();
      const temporal = pendiente();
      if (temporal && temporal.usuario === usuario?.sub) return temporal.valor;
      const guardado = usuario?.preferenciasPaginacion?.[vista];
      return esTamano(guardado) ? guardado : inicial;
    }),
    elegir(n: number): void {
      const usuario = auth.user?.()?.sub;
      if (!esTamano(n) || usuario == null) return;
      pendiente.set({usuario,valor:n});
      const actual = ++intento;
      void auth.guardarTamanoPagina(vista,n).then(ok => {
        if (actual !== intento) return;
        pendiente.set(null);
        if (auth.user?.()?.sub !== usuario) return;
        if (ok === 'sin-conexion') toast.warning('Esta opción no está disponible sin conexión.');
        else if (!ok) toast.error('No se pudo guardar el tamaño de página.');
      });
    },
  };
}

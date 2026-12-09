import { HttpClient } from '@angular/common/http';
import { Component, computed, ElementRef, inject, input, output, signal, viewChild } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../../environments/environment';
import { AuthService } from '../../../core/auth/auth.service';
import { apiErrorMessage } from '../../../core/utils/http-error';

@Component({
  selector: 'app-editar-precio',
  template: `
    @if (permitido()) {
      <button class="btn precio-trigger" type="button"
        aria-haspopup="dialog" (click)="abrir()">
        <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none"
          stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
          <path d="m15 5 4 4M4 20l4.5-1 11-11a2.8 2.8 0 0 0-4-4l-11 11L4 20Z"/>
        </svg>
        Editar precio
      </button>
      <dialog #editor class="precio-modal" aria-label="Editar precio" (cancel)="alCancelar($event)" (keydown.escape)="$event.stopPropagation()">
        @if (abierto()) {
          <form class="precio-panel u-stack-3" (submit)="$event.preventDefault(); guardar()">
            <h3 class="u-font-bold u-text-navy">Editar precio @if (etiqueta()) { · {{etiqueta()}} }</h3>
            <label class="field">
              <span>{{tipo() === 'pedido' ? 'Nuevo precio unitario ($)' : 'Nuevo precio total ($)'}}</span>
              <input #campo class="input" inputmode="decimal" [value]="precio()" (input)="precio.set(campo.value)"
                placeholder="Ej. 45000" maxlength="15" required [disabled]="guardando()" />
            </label>
            <p class="u-text-sm u-text-muted">Los pagos registrados no cambian.</p>
            @if (error()) { <p role="alert">{{error()}}</p> }
            <div class="price-actions">
              <button class="btn btn--ghost" type="button" [disabled]="guardando()" (click)="cerrar()">Cancelar</button>
              <button class="btn btn--primary" type="submit" [disabled]="guardando()">{{guardando() ? 'Guardando…' : 'Guardar precio'}}</button>
            </div>
          </form>
        }
      </dialog>
    }
    @if (confirmado()) { <p role="status" class="u-text-sm">Precio actualizado.</p> }
  `,
  styleUrl: './editar-precio.css',
})
export class EditarPrecio {
  private readonly auth = inject(AuthService);
  private readonly http = inject(HttpClient);
  readonly tipo = input.required<'arreglo' | 'pedido'>();
  readonly referencia = input.required<string | number>();
  readonly actual = input<string | number | null | undefined>();
  readonly activo = input.required<boolean>();
  readonly etiqueta = input('');
  private readonly editor = viewChild<ElementRef<HTMLDialogElement>>('editor');
  private readonly campo = viewChild<ElementRef<HTMLInputElement>>('campo');
  readonly aplicado = output<void>();
  protected readonly permitido = computed(() => {
    const rol = this.auth.user?.()?.nombre_rol;
    return this.activo() && (rol === 'Administrador' || rol === 'Superadministrador')
      && this.auth.canManage(this.tipo() === 'arreglo' ? 'arreglos' : 'pedidos');
  });
  protected readonly abierto = signal(false);
  protected readonly guardando = signal(false);
  protected readonly precio = signal('');
  protected readonly error = signal('');
  protected readonly confirmado = signal(false);

  protected abrir(): void {
    this.precio.set(String(this.actual() ?? ''));
    this.error.set('');
    this.confirmado.set(false);
    this.abierto.set(true);
    this.editor()?.nativeElement.showModal();
    requestAnimationFrame(() => this.campo()?.nativeElement.focus());
  }

  protected cerrar(): void {
    this.editor()?.nativeElement.close();
    this.abierto.set(false);
  }

  protected alCancelar(event: Event): void {
    event.preventDefault();
    event.stopPropagation();
    if (!this.guardando()) this.cerrar();
  }

  protected async guardar(): Promise<void> {
    if (!this.permitido() || this.guardando()) return;
    const precio = this.precio().trim().replace(',', '.');
    if (!/^(?:0|[1-9]\d{0,11})(?:\.\d{1,2})?$/.test(precio)) {
      this.error.set('Ingresa el valor sin separador de miles y con hasta dos decimales.');
      return;
    }
    this.guardando.set(true);
    this.error.set('');
    try {
      const ruta = this.tipo() === 'arreglo' ? 'arreglos' : 'pedidos';
      await firstValueFrom(this.http.patch(environment.apiUrl + '/precios-trabajos/' + ruta + '/' + this.referencia(), { precio }));
      this.cerrar();
      this.confirmado.set(true);
      this.aplicado.emit();
    } catch (error) {
      this.error.set(apiErrorMessage(error, 'No se pudo actualizar el precio.'));
    } finally {
      this.guardando.set(false);
    }
  }
}

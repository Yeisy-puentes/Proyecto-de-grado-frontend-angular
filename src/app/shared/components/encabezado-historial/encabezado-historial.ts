import { Component, input } from '@angular/core';

@Component({
  selector: 'app-encabezado-historial',
  template: `
    <div class="u-flex u-items-center u-gap-3">
      <span class="history-icon"><svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/><line x1="10" y1="9" x2="8" y2="9"/></svg></span>
      <div>
        <h3 class="u-text-lg u-font-bold u-text-dark" [attr.id]="tituloId()">{{ titulo() }}</h3>
        <p class="u-text-sm u-text-muted"><ng-content /></p>
      </div>
    </div>
  `,
  styles: [`
.history-icon {
  flex: none;
  width: 2.5rem;
  height: 2.5rem;
  background: var(--color-brand-navy-dark);
  border-radius: 0.5rem;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #fff;
}
  `],
})
export class EncabezadoHistorial {
  readonly titulo = input.required<string>();
  readonly tituloId = input<string>();
}

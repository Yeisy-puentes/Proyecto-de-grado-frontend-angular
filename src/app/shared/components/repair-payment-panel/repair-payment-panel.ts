import { Component, input } from '@angular/core';
import { CopCurrencyPipe } from '../../pipes/cop-currency.pipe';

@Component({
  selector: 'app-repair-payment-panel',
  imports: [CopCurrencyPipe],
  template: `
    <section class="payment-box" aria-label="Registrar pago">
      <div class="payment-box__head">
        <div>
          <h4 class="u-font-semibold u-text-dark u-mb-1 u-flex u-items-center u-gap-2">
            <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="1" x2="12" y2="23"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></svg>
            Registrar Pago
          </h4>
          <p class="u-text-sm hint">Seleccione el método de pago</p>
        </div>
        <div class="u-text-right">
          <p class="u-text-xs u-mb-1 hint">Saldo pendiente</p>
          <p class="u-text-2xl u-font-bold u-text-orange">{{ balance() | cop }}</p>
        </div>
      </div>
      <p class="u-text-sm u-font-medium u-mb-2 label">Método de pago</p>
      <ng-content select="[payment-method]" />
      <ng-content select="[payment-extra]" />
      <div class="payment-box__actions"><ng-content select="[payment-actions]" /></div>
    </section>
  `,
  styles: [`
    :host { display: block; }
    .payment-box { background: linear-gradient(to bottom right,var(--color-orange-50),var(--color-amber-50)); border: 1px solid var(--color-orange-200); border-radius: .5rem; padding: 1.25rem; }
    .payment-box__head { display:flex; justify-content:space-between; align-items:flex-start; gap:.75rem; flex-wrap:wrap; margin-bottom:var(--space-4); }
    svg { color:var(--color-orange-600); }
    .hint { color:var(--color-slate-600); }
    .label { color:var(--color-slate-700); }
    .payment-box__actions { display:flex; justify-content:flex-end; margin-top:var(--space-4); }
    @media(max-width:600px) { .payment-box { padding:var(--space-4); } }
  `],
})
export class RepairPaymentPanel {
  readonly balance = input.required<number>();
}

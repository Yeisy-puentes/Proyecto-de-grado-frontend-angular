import { DatePipe } from '@angular/common';
import { Component, input } from '@angular/core';
import { LocalRepair } from '../../core/offline/local-repairs';
import { fromDateKey } from '../../core/utils/date.utils';
import { CopCurrencyPipe } from '../pipes/cop-currency.pipe';
import { Time12Pipe } from '../pipes/time12.pipe';

@Component({
  selector:'app-local-repair-card',
  imports:[DatePipe,CopCurrencyPipe,Time12Pipe],
  host:{class:'local-repair-card'},
  template:`
    @let r=repair();
    <div class="local-repair-card__head">
      <strong class="u-text-navy">{{r.description}}</strong>
      <span class="local-repair-chip" [class.local-repair-chip--issue]="r.issue">{{r.issue?'Requiere revisión':'Pendiente de sincronizar'}}</span>
    </div>
    <div class="u-flex u-flex-wrap u-gap-4 u-text-sm u-text-muted">
      @if(r.deliveryDate){<span>Entrega: {{ fromDateKey(r.deliveryDate) | date:'d MMM y' }} @if(r.deliveryTime){ · {{ r.deliveryTime | time12 }}}</span>}
      <span>Valor: {{r.amount | cop}}</span>
      @if(r.deposit>0){<span>Abono local: {{r.deposit | cop}}</span>}
    </div>
    @if(r.issue){<small>{{r.issue}}</small>}
  `,
})
export class LocalRepairCard {
  readonly repair=input.required<LocalRepair>();
  protected readonly fromDateKey=fromDateKey;
}

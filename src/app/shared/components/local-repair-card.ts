import { DatePipe } from '@angular/common';
import { SyncIndicator } from './sync-indicator';
import { StatusBadge } from './status-badge/status-badge';
import { Component, input } from '@angular/core';
import { LocalRepair } from '../../core/offline/local-repairs';
import { fromDateKey } from '../../core/utils/date.utils';
import { CopCurrencyPipe } from '../pipes/cop-currency.pipe';
import { Time12Pipe } from '../pipes/time12.pipe';

@Component({
  selector:'app-local-repair-card',
  imports:[DatePipe,CopCurrencyPipe,Time12Pipe,SyncIndicator,StatusBadge],
  host:{class:'local-repair-card'},
  template:`
    @let r=repair();
    <div class="local-repair-card__head">
      <strong class="u-text-navy">{{r.description}}</strong>
      <span class="u-flex u-items-center u-gap-2">@if(r.status){<app-status-badge [status]="r.status" />} <app-sync-indicator [issue]="r.issue" /></span>
    </div>
    <div class="u-flex u-flex-wrap u-gap-4 u-text-sm u-text-muted">
      @if(r.deliveryDate){<span>Entrega: {{ fromDateKey(r.deliveryDate) | date:'d MMM y' }} @if(r.deliveryTime){ · {{ r.deliveryTime | time12 }}}</span>}
      <span>Valor: {{r.amount | cop}}</span>
      @if(r.deposit>0){<span>Abono: {{r.deposit | cop}}</span>}
    </div>
  `,
})
export class LocalRepairCard {
  readonly repair=input.required<LocalRepair>();
  protected readonly fromDateKey=fromDateKey;
}

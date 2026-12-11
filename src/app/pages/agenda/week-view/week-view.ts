import type { LocalOrder } from '../../../core/offline/local-orders';
import { SyncIndicator } from '../../../shared/components/sync-indicator';
import type { MarcaDiaNoLaborable } from '../../../core/utils/calendario-colombia';
import { NgTemplateOutlet } from '@angular/common';
import { Component, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Reminder } from '../../../core/models/reminder.model';
import { Repair, STATUS_LABELS, statusClass } from '../../../core/models/repair.model';
import { Time12Pipe } from '../../../shared/pipes/time12.pipe';

/** Elemento de la agenda: entrega de un arreglo o recordatorio (ordenados por hora). */
export type AgendaEntrega = { tipo: "confeccion" | "producto"; pedidoId?: string; documentoTipo?: string|null; documentoNumero?:string|null; id: string; clienteId: number|string; local?: LocalOrder; cliente: string; fecha: string; hora: string | null; estado: string | null; detalle: string | null; referidoPor: string | null };
export type AgendaEvent = { kind: "entrega"; time: string; item: AgendaEntrega } | { kind: 'repair'; time: string; repair: Repair } | { kind: 'reminder'; time: string; reminder: Reminder };

export interface WeekDay {
  /** Fecha yyyy-MM-dd. */
  key: string;
  weekday: string;
  day: number;
  isToday: boolean;
  noLaborable?: MarcaDiaNoLaborable|null;
  events: AgendaEvent[];
}

/** Vista de semana de la agenda: 7 columnas (domingo a sábado) con tarjetas compactas. */
@Component({
  selector: 'app-week-view',
  imports: [SyncIndicator, Time12Pipe, RouterLink, NgTemplateOutlet],
  templateUrl: './week-view.html',
  styleUrl: './week-view.css',
})
export class WeekView {
  readonly days = input.required<WeekDay[]>();
  readonly verPedidos = input(false);
  readonly verClientes = input(false);
  /** Clic en el encabezado de un día (o en un recordatorio): ir a la vista de día. */
  readonly dayClick = output<string>();
  /** Clic en una tarjeta de arreglo: abrir su detalle en la vista de día. */
  readonly repairClick = output<{ key: string; repairId: number }>();

  protected readonly statusClass = statusClass;
  protected readonly statusLabels = STATUS_LABELS;
}

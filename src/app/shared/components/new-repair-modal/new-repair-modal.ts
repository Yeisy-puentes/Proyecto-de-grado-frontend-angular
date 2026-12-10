import { isOfflinePending, pendingMessage } from '../../../core/offline/offline-policy';
import { HORA_ENTREGA_SUGERIDA, siguienteDiaHabil } from '../../../core/utils/calendario-colombia';
import { DateHolidaysDirective } from '../date-picker-dialog/date-holidays.directive';
import { Component, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Client } from '../../../core/models/client.model';
import { DEFAULT_PAYMENT_METHOD, PaymentMethod, Repair } from '../../../core/models/repair.model';
import { PaymentService } from '../../../core/services/payment.service';
import { RepairService } from '../../../core/services/repair.service';
import { ToastService } from '../../../core/services/toast.service';
import { apiErrorMessage } from '../../../core/utils/http-error';
import { FieldError } from '../../forms/field-error/field-error';
import { FormValidation } from '../../forms/form-validation.directive';
import { PaymentMethodSelector } from '../payment-method-selector/payment-method-selector';

/** Hora de entrega que se propone por defecto (5:30 p. m.), igual que en Arreglos. */

/**
 * Modal para registrar un arreglo nuevo de un cliente ya conocido (detalle del cliente).
 * Mismos campos y validaciones que "Nuevo Arreglo" en Arreglos, sin la búsqueda de cliente.
 */
import { MoneyInput } from '../../forms/money-input.directive';

@Component({
  selector: 'app-new-repair-modal',
  imports: [DateHolidaysDirective, FormsModule, FieldError, FormValidation, MoneyInput, PaymentMethodSelector],
  templateUrl: './new-repair-modal.html',
  styleUrl: './new-repair-modal.css',
})
export class NewRepairModal {
  private readonly repairService = inject(RepairService);
  private readonly paymentService = inject(PaymentService);
  private readonly toast = inject(ToastService);

  readonly client = input.required<Client>();
  readonly created = output<Repair>();
  readonly queued = output<string | undefined>();
  readonly close = output<void>();

  protected readonly saving = signal(false);
  protected form = {
    description: '',
    deliveryDate: siguienteDiaHabil(),
    deliveryTime: HORA_ENTREGA_SUGERIDA,
    cost: 0,
    initialPayment: 0,
    paymentMethod: DEFAULT_PAYMENT_METHOD as PaymentMethod | null,
  };

  protected async submit(): Promise<void> {
    const f = this.form;
    if (!f.deliveryDate || !f.deliveryTime) {
      this.toast.error('Ingresa la fecha y la hora estimadas de entrega.');
      return;
    }
    const initialPayment = Number(f.initialPayment) || 0;
    if (initialPayment > 0) {
      if (!f.paymentMethod) {
        this.toast.error('Selecciona el método de pago del abono.');
        return;
      }
      if (initialPayment > Number(f.cost)) {
        this.toast.error('El abono no puede ser mayor al costo total.');
        return;
      }
    }

    this.saving.set(true);
    try {
      // Al crear, el arreglo siempre empieza "Pendiente". El abono se guarda junto con el arreglo.
      const abono = initialPayment > 0 && f.paymentMethod ? { amount: initialPayment, method: f.paymentMethod } : null;
      const repair = await this.repairService.create({
        clientId: this.client().id,
        clientOperation: this.client().operacionLocal,
        description: f.description,
        status: 'pendiente',
        deliveryDate: f.deliveryDate,
        deliveryTime: f.deliveryTime,
        cost: Number(f.cost) || 0,
      }, abono, this.client().name);
      if (abono) await this.paymentService.syncRepair(repair.id);
      this.toast.success(`Arreglo ${repair.code} registrado.`);
      this.created.emit(repair);
    } catch (err) {
      if (isOfflinePending(err)) { this.toast.success(pendingMessage); const operacion=(err as {error?:{operacion?:unknown}}).error?.operacion; this.queued.emit(typeof operacion==='string'?operacion:undefined); this.close.emit(); return; }
      this.toast.error(apiErrorMessage(err, 'No se pudo guardar el arreglo'));
    } finally {
      this.saving.set(false);
    }
  }
}

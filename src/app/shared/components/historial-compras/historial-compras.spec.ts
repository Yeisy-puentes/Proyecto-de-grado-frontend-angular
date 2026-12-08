import { provideHttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, describe, expect, it } from 'vitest';
import { AuthService } from '../../../core/auth/auth.service';
import { HistorialCompras } from './historial-compras';

describe('Historial de ventas', () => {
  afterEach(() => TestBed.resetTestingModule());
  it('permite consultar el saldo desde la ficha antes de vincular el cliente', () => {
    TestBed.configureTestingModule({ providers: [
      provideRouter([]), provideHttpClient(), { provide: AuthService, useValue: {} },
    ]});
    const f=TestBed.createComponent(HistorialCompras);
    expect(f.componentInstance.saldoVentas()).toBeNull();
  });
});

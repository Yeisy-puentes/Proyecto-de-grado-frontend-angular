import { registerLocaleData } from '@angular/common';
import localeEs from '@angular/common/locales/es';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { DatePickerDialog } from './date-picker-dialog';

registerLocaleData(localeEs);
describe('Fechas disponibles en el calendario', () => {
  it('permite elegir la fecha cuando el input refleja un límite ausente como "null"', () => {
    const f = TestBed.createComponent(DatePickerDialog);
    f.componentRef.setInput('centered', true);
    f.componentRef.setInput('value', '2026-12-11');
    f.componentRef.setInput('min', 'null');
    f.componentRef.setInput('max', '2026-02-31');
    const select = vi.fn();
    f.componentInstance.dateSelected.subscribe(select);
    f.detectChanges();
    const day = f.nativeElement.querySelector('[data-key="2026-12-12"]') as HTMLButtonElement;
    expect(day.getAttribute('aria-disabled')).toBeNull();
    day.click();
    expect(select).toHaveBeenCalledWith('2026-12-12');
  });

  it('respeta los límites válidos del formulario', () => {
    const f = TestBed.createComponent(DatePickerDialog);
    f.componentRef.setInput('centered', true);
    f.componentRef.setInput('value', '2026-12-11');
    f.componentRef.setInput('min', '2026-12-11');
    f.componentRef.setInput('max', '2026-12-14');
    const select = vi.fn();
    f.componentInstance.dateSelected.subscribe(select);
    f.detectChanges();
    for (const key of ['2026-12-10', '2026-12-15']) {
      const day = f.nativeElement.querySelector('[data-key="' + key + '"]') as HTMLButtonElement;
      expect(day.getAttribute('aria-disabled')).toBe('true');
      day.click();
    }
    expect(select).not.toHaveBeenCalled();
  });
});

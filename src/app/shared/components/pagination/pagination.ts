import { TAMANOS_PAGINA } from '../../../core/utils/tamano-pagina';
import { Component, ElementRef, computed, inject, input, model, output } from '@angular/core';

/** Registros por página en las listas paginadas. */
export const PAGE_SIZE = 20;

/** Espacio que queda sobre el inicio de la lista al subir. */
const SCROLL_MARGIN = 16;

/** Contenedor con scroll más cercano (en el layout es .page-content, no window). */
function scrollParent(el: HTMLElement): HTMLElement {
  for (let node = el.parentElement; node; node = node.parentElement) {
    const { overflowY } = getComputedStyle(node);
    if ((overflowY === 'auto' || overflowY === 'scroll') && node.scrollHeight > node.clientHeight) return node;
  }
  return (document.scrollingElement as HTMLElement | null) ?? document.documentElement;
}

/** Cantidad máxima de números de página visibles a la vez. */
const MAX_VISIBLE_PAGES = 10;

/** En celular solo se muestran 5 números (la actual y 2 a cada lado). */
const COMPACT_VISIBLE_PAGES = 5;

export function totalPagesFor(total: number, pageSize = PAGE_SIZE): number {
  return Math.max(1, Math.ceil(total / pageSize));
}

/** Página válida dentro del rango (por si la lista se acorta, p. ej. al eliminar un registro). */
export function clampPage(page: number, total: number, pageSize = PAGE_SIZE): number {
  return Math.min(Math.max(1, page), totalPagesFor(total, pageSize));
}

/** Porción de la lista que corresponde a la página indicada. */
export function paginate<T>(items: readonly T[], page: number, pageSize = PAGE_SIZE): T[] {
  const start = (clampPage(page, items.length, pageSize) - 1) * pageSize;
  return items.slice(start, start + pageSize);
}

/**
 * Filas vacías que faltan para completar la página, para que una tabla mantenga siempre el mismo alto.
 * Sin resultados devuelve [] (el mensaje de "sin resultados" ocupa ese espacio).
 */
export function fillerRows(visible: number, pageSize = PAGE_SIZE): number[] {
  if (visible === 0) return [];
  return Array.from({ length: Math.max(0, pageSize - visible) }, (_, i) => i);
}

@Component({
  selector: 'app-pagination',
  templateUrl: './pagination.html',
  styleUrl: './pagination.css',
})
export class Pagination {
  readonly total = input.required<number>();
  readonly pageSize = input(PAGE_SIZE);
  readonly page = model(1);
  readonly elegirTamano = input(false);
  readonly pageSizeChange = output<number>();
  protected readonly tamanos: readonly number[] = TAMANOS_PAGINA;

  protected cambiarTamano(event: Event): void {
    const select=event.target as HTMLSelectElement;
    const n=Number(select.value);
    select.value=String(this.pageSize());
    if(this.elegirTamano() && this.tamanos.includes(n) && n!==this.pageSize()) this.pageSizeChange.emit(n);
  }
  /** Inicio de la lista al que se sube al cambiar de página (por defecto, el contenedor de la paginación). */
  readonly scrollAnchor = input<HTMLElement>();

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  protected readonly totalPages = computed(() => totalPagesFor(this.total(), this.pageSize()));
  protected readonly current = computed(() => clampPage(this.page(), this.total(), this.pageSize()));
  protected readonly isFirst = computed(() => this.current() === 1);
  protected readonly isLast = computed(() => this.current() === this.totalPages());

  /** Ventana de hasta 10 números que se desplaza para mantener centrada la página actual. */
  protected readonly pages = computed(() => {
    const totalPages = this.totalPages();
    const count = Math.min(MAX_VISIBLE_PAGES, totalPages);
    const start = Math.min(Math.max(1, this.current() - Math.floor(count / 2)), totalPages - count + 1);
    return Array.from({ length: count }, (_, i) => start + i);
  });

  /** Números que se ocultan en la vista compacta (celular), manteniendo siempre 5 visibles. */
  protected isFar(page: number): boolean {
    const pages = this.pages();
    const count = Math.min(COMPACT_VISIBLE_PAGES, pages.length);
    const first = pages[0];
    const last = pages[pages.length - 1];
    const start = Math.min(Math.max(first, this.current() - Math.floor(count / 2)), last - count + 1);
    return page < start || page >= start + count;
  }

  protected readonly from = computed(() => (this.total() === 0 ? 0 : (this.current() - 1) * this.pageSize() + 1));
  protected readonly to = computed(() => Math.min(this.current() * this.pageSize(), this.total()));

  protected goTo(page: number): void {
    const target = clampPage(page, this.total(), this.pageSize());
    if (target === this.current()) return;
    this.page.set(target);
    this.scrollToListStart();
  }

  /**
   * Solo al cambiar de página con los botones (no al restaurarla desde la URL): si el inicio de la lista
   * quedó por encima de lo visible, sube suavemente hasta él para leer la nueva página desde arriba.
   */
  private scrollToListStart(): void {
    const anchor = this.scrollAnchor() ?? this.host.nativeElement.parentElement;
    if (!anchor) return;
    const container = scrollParent(anchor);
    const isRoot = container === document.scrollingElement || container === document.documentElement;
    const viewTop = isRoot ? 0 : container.getBoundingClientRect().top;
    const offset = anchor.getBoundingClientRect().top - viewTop - SCROLL_MARGIN;
    if (offset < 0) container.scrollTo({ top: Math.max(0, container.scrollTop + offset), behavior: 'smooth' });
  }
}

import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, expect, it, vi } from 'vitest';
import { AuthService } from '../auth/auth.service';
import { ToastService } from '../services/toast.service';
import { MEDIA_PAGINA_MOVIL, preferenciaTamanoPagina, tamanoPorDefecto } from './tamano-pagina';

afterEach(() => { TestBed.resetTestingModule(); vi.unstubAllGlobals(); });

it('usa 10 en móvil y 20 en escritorio si la cuenta no ha elegido', () => {
  const media = vi.fn().mockReturnValue({ matches: true });
  vi.stubGlobal('matchMedia', media);
  expect(tamanoPorDefecto()).toBe(10);
  expect(media).toHaveBeenCalledWith(MEDIA_PAGINA_MOVIL);
  media.mockReturnValue({ matches: false });
  expect(tamanoPorDefecto()).toBe(20);
});

it('usa la preferencia de la cuenta por vista y no la hereda al cambiar de usuario', async () => {
  vi.stubGlobal('matchMedia', () => ({matches:true}));
  const user=signal<{ sub:number; preferenciasPaginacion?:Record<string,number> }>({sub:1,preferenciasPaginacion:{pedidos:50}});
  const error=vi.fn();
  const guardarTamanoPagina=vi.fn().mockResolvedValue(false);
  TestBed.configureTestingModule({providers:[
    {provide:AuthService,useValue:{user,guardarTamanoPagina}},
    {provide:ToastService,useValue:{error}},
  ]});
  const pedidos=TestBed.runInInjectionContext(()=>preferenciaTamanoPagina('pedidos'));
  const clientes=TestBed.runInInjectionContext(()=>preferenciaTamanoPagina('clientes'));
  expect(pedidos.tamano()).toBe(50);
  expect(clientes.tamano()).toBe(10);
  pedidos.elegir(5);
  expect(pedidos.tamano()).toBe(5);
  expect(guardarTamanoPagina).toHaveBeenCalledWith('pedidos',5);
  await Promise.resolve();
  expect(pedidos.tamano()).toBe(50);
  expect(error).toHaveBeenCalledOnce();
  user.set({sub:2});
  expect(pedidos.tamano()).toBe(10);
});

it('avisa en vez de mostrar error al perder la conexión y conserva la preferencia', async () => {
  const user=signal({sub:1,preferenciasPaginacion:{clientes:20}});
  const toast={warning:vi.fn(),error:vi.fn()};
  const guardarTamanoPagina=vi.fn().mockResolvedValue('sin-conexion');
  TestBed.configureTestingModule({providers:[
    {provide:AuthService,useValue:{user,guardarTamanoPagina}},
    {provide:ToastService,useValue:toast},
  ]});
  const clientes=TestBed.runInInjectionContext(()=>preferenciaTamanoPagina('clientes'));
  clientes.elegir(50);
  await Promise.resolve();
  expect(clientes.tamano()).toBe(20);
  expect(toast.warning).toHaveBeenCalledWith('Esta opción no está disponible sin conexión.');
  expect(toast.error).not.toHaveBeenCalled();
});

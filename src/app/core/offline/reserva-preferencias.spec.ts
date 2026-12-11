import {describe,expect,it} from 'vitest';
import {cantidadReservaValida,guardarObjetivos,leerObjetivos} from './reserva-preferencias';
describe('Preferencias locales de números',()=>{
 it('inicia en 40 y 20 y guarda objetivos por cuenta',()=>{
  const m=new Map<string,string>(), storage={getItem:(k:string)=>m.get(k)??null,setItem:(k:string,v:string)=>{m.set(k,v);}};
  expect(leerObjetivos('1',storage)).toEqual({arreglo:40,pedido:20});
  guardarObjetivos('1',{arreglo:15,pedido:32},storage);
  expect(leerObjetivos('1',storage)).toEqual({arreglo:15,pedido:32});
  expect(leerObjetivos('2',storage)).toEqual({arreglo:40,pedido:20});
  expect(()=>guardarObjetivos('1',{arreglo:4,pedido:90},storage)).toThrow();
  expect(leerObjetivos('1',storage)).toEqual({arreglo:15,pedido:32});
  expect(cantidadReservaValida(100)).toBe(true);
  expect([NaN,3,101,5.5,'40'].every(n=>!cantidadReservaValida(n))).toBe(true);
 });
});

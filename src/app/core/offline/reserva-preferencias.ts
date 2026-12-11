import type { TipoNumero } from './offline-db';

export type ObjetivosReserva=Record<TipoNumero,number>;
export const reservaDefecto:Readonly<ObjetivosReserva>={arreglo:40,pedido:20};
export const minimoReserva=5;
export const maximoReserva=100;
export const cantidadReservaValida=(n:unknown):n is number=>
  typeof n==='number'&&Number.isInteger(n)&&n>=minimoReserva&&n<=maximoReserva;
const key=(owner:string)=>'interfajas.reserva-numeros.'+owner;
export function leerObjetivos(owner:string,storage?:Pick<Storage,'getItem'>):ObjetivosReserva{
  try{
    const guardado=JSON.parse((storage??localStorage).getItem(key(owner))??'null') as Partial<ObjetivosReserva>|null;
    return {arreglo:cantidadReservaValida(guardado?.arreglo)?guardado.arreglo:reservaDefecto.arreglo,
      pedido:cantidadReservaValida(guardado?.pedido)?guardado.pedido:reservaDefecto.pedido};
  }catch{return {...reservaDefecto};}
}
export function guardarObjetivos(owner:string,objetivos:ObjetivosReserva,storage?:Pick<Storage,'setItem'>):void{
  if(!cantidadReservaValida(objetivos.arreglo)||!cantidadReservaValida(objetivos.pedido))throw new Error('Ingresa cantidades enteras entre 5 y 100.');
  (storage??localStorage).setItem(key(owner),JSON.stringify(objetivos));
}

import {describe,expect,it} from 'vitest';
import {COPY_IDLE_MS,shouldCheckCopy} from './activity-window';
describe('Comprobaciones según uso de la aplicación',()=>{
 it('se pausa al ocultar la app o al llegar a cinco minutos de inactividad',()=>{
   expect(shouldCheckCopy(true,1,1+COPY_IDLE_MS-1)).toBe(true);
   expect(shouldCheckCopy(true,1,1+COPY_IDLE_MS)).toBe(false);
   expect(shouldCheckCopy(false,1000,2000)).toBe(false);
 });
 it('vuelve a quedar activa después de una nueva interacción',()=>{
   const now=1+COPY_IDLE_MS*2;
   expect(shouldCheckCopy(true,1,now)).toBe(false);
   expect(shouldCheckCopy(true,now,now)).toBe(true);
 });
});

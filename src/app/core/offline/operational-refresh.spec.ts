import {describe,expect,it} from 'vitest';
import {mergeCopy,CopyResponse} from './operational-refresh';
const a='a'.repeat(20), b='b'.repeat(20), c='c'.repeat(20);
const full:CopyResponse={version:2,at:20,partial:false,access:{contacts:true,repairs:true,orders:false,products:false,agenda:false,dashboard:false},
 manifest:{scope:a,tables:{clients:a,repairs:b}},clients:[{id_cliente:19}],repairs:[{id_arreglo:42}]};
describe('Actualización por proyecciones',()=>{
 it('conserva las secciones que no cambiaron y aplica eliminaciones enviadas como lista vacía',()=>{
  const {copy}=mergeCopy(undefined,full);
  const update=mergeCopy(copy,{version:2,at:21,partial:true,access:full.access,manifest:{scope:a,tables:{clients:a,repairs:c}},repairs:[]});
  expect(update.copy.clients).toBe(copy.clients);
  expect(update.copy.repairs).toEqual([]);
 });
 it('no vuelve a guardar la copia si no cambiaron datos y rechaza una base incompatible',()=>{
  const {copy}=mergeCopy(undefined,full);
  const unchanged={version:2 as const,at:21,partial:true,access:full.access,manifest:full.manifest};
  expect(mergeCopy(copy,unchanged)).toEqual({copy,changed:false});
  expect(()=>mergeCopy(copy,{...unchanged,manifest:{...full.manifest,scope:c}})).toThrow();
  expect(()=>mergeCopy(copy,{...unchanged,manifest:{scope:a,tables:{clients:c,repairs:b}}})).toThrow();
 });
});

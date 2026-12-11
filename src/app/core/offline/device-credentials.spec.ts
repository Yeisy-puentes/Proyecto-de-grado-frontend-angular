import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { challengeTranscript, enrollmentTranscript, type DeviceChallenge } from './device-credentials';
import type { Envelope } from './offline-crypto';

describe('contrato de registro y reto del equipo', () => {
  const device='a'.repeat(32), operation='b'.repeat(32);
  const issuedAt=1796954400;
  it('vincula el registro a la cuenta y a ambas claves públicas',()=>{
    expect(enrollmentTranscript(device,'15',issuedAt,'instalación','cuenta')).toEqual(
      ['interfajas-device-enrollment',1,device,'15',issuedAt,'instalación','cuenta'],
    );
  });
  it('coincide con el resumen del servidor y distingue un sobre modificado',async()=>{
    const challenge:DeviceChallenge={device,operation,issuedAt,owner:'15',uploader:'20',nonce:'c'.repeat(64)};
    const envelope:Envelope={v:1,device,operation,owner:'15',keyId:'fixture-v1',wrapped:'w',iv:'i',data:'d',signature:'s'};
    const digest=createHash('sha256').update(JSON.stringify([1,'15',device,operation,'fixture-v1','w','i','d','s'])).digest('hex');
    const transcript=await challengeTranscript(challenge,envelope);
    expect(transcript).toEqual(['interfajas-device-proof',1,challenge.nonce,issuedAt,device,'20','15',operation,digest]);
    expect(await challengeTranscript(challenge,{...envelope,data:'changed'})).not.toEqual(transcript);
  });
});

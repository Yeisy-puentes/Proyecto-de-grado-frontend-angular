import { describe, expect, it } from 'vitest';
import { newVault, openRecord, sealRecord, unlockVault } from './offline-crypto';

describe('cifrado de la copia operativa', () => {
  const identity = { owner: '12', device: 'equipo-a' };
  const password = 'Frase de prueba, no real';
  it('recupera la clave y la operación después de recrear la sesión', async () => {
    const vault = await newVault(identity, password);
    const record = await sealRecord(vault.key, identity, 'pending', '1', { detalle: 'ficticio' });
    expect(vault.key.extractable).toBe(false);
    expect(new TextDecoder().decode(record.data)).not.toContain('ficticio');
    const restored = await unlockVault(identity, password, structuredClone(vault.wrapped));
    await expect(openRecord(restored, identity, 'pending', '1', record)).resolves.toEqual({ detalle: 'ficticio' });
  });
  it('rechaza contraseña, cuenta o equipos incorrectos', async () => {
    const { wrapped } = await newVault(identity, password);
    await expect(unlockVault(identity, 'otra contraseña', wrapped)).rejects.toThrow();
    await expect(unlockVault({ ...identity, owner: '34' }, password, wrapped)).rejects.toThrow();
    await expect(unlockVault({ ...identity, device: 'equipo-b' }, password, wrapped)).rejects.toThrow();
  });
  it('no admite mover datos entre registros ni modificar el cifrado', async () => {
    const { key } = await newVault(identity, password);
    const record = await sealRecord(key, identity, 'pending', '1', { valor: 100 });
    await expect(openRecord(key, identity, 'snapshots', '1', record)).rejects.toThrow();
    await expect(openRecord(key, identity, 'pending', '2', record)).rejects.toThrow();
    new Uint8Array(record.data)[0] ^= 1;
    await expect(openRecord(key, identity, 'pending', '1', record)).rejects.toThrow();
  });
});

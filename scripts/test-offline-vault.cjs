// Manual Chromium integration test. Requires Playwright; set PLAYWRIGHT_MODULE
// if installed outside this checkout. Uses temporary browser profiles and fake data.
'use strict';

const assert = require('node:assert/strict');
const { createServer } = require('node:http');
const { mkdtemp, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');
const { build } = require('esbuild');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

const fixture = {
  identity: { owner: '8', device: 'sintetico' },
  password: 'Contraseña ficticia de prueba',
  wallet: { store: 'reservation', record: 'arreglos' },
  pending1: { store: 'pending', record: 'a' },
  pending2: { store: 'pending', record: 'b' },
  marker: 'Cliente ficticio: acento y pago $14.000',
};

async function main() {
  const result = await build({
    stdin: {
      contents: `import * as crypto from './src/app/core/offline/offline-crypto';
        import * as store from './src/app/core/offline/vault-store';

        import * as session from './src/app/core/offline/vault-session';
        import * as operational from './src/app/core/offline/operational-store';
        import * as snapshots from './src/app/core/offline/offline-db';
        Object.assign(window, {vaultTest:{...crypto,...store,...session,...operational,...snapshots}});`,
      resolveDir: resolve(__dirname, '..'),
    },
    bundle:true, write:false, platform:'browser',
  });
  const bundle = result.outputFiles[0].text;
  const server = createServer((req, res) => {
    if (req.url === '/bundle.js') {
      res.setHeader('Content-Type','text/javascript');
      return res.end(bundle);
    }
    res.setHeader('Content-Type','text/html');
    res.end('<!doctype html><script src="/bundle.js"></script>');
  });
  const directory = await mkdtemp(join(tmpdir(), 'interfajas-vault-test-'));
  let context;
  try {
    await new Promise((resolve,reject) => server.listen(0,'127.0.0.1',resolve).once('error',reject));
    const url = 'http://127.0.0.1:' + server.address().port;
    const options = { channel: 'chrome', headless: true };
    context = await chromium.launchPersistentContext(directory,options);
    const a = context.pages()[0], b = await context.newPage();
    await Promise.all([a.goto(url),b.goto(url)]);
    const wrapped = await a.evaluate(async ({ identity, password, wallet }) => {
      const t = window.vaultTest;
      const {key,wrapped} = await t.newVault(identity,password);
      await t.changeVaultRecords(key,identity,[{address:wallet,expected:null,value:['R26008']}]);
      // The descriptor serialized here is fixture transport only, not the application's key storage.
      return {v:wrapped.v, salt:[...wrapped.salt], material:{
        v:wrapped.material.v, iv:[...wrapped.material.iv], data:[...new Uint8Array(wrapped.material.data)],
      }};
    },fixture);

    async function begin(page) {
      return page.evaluate(async ({identity,password,wallet,wrapped}) => {
        const t = window.vaultTest;
        window.key = await t.unlockVault(identity,password,{...wrapped,salt:Uint8Array.from(wrapped.salt),
          material:{...wrapped.material,iv:Uint8Array.from(wrapped.material.iv),data:Uint8Array.from(wrapped.material.data).buffer}});
        window.read = await t.readVaultRecord(window.key,identity,wallet);
        return window.read.value[0];
      },{...fixture,wrapped});
    }
    assert.deepEqual(await Promise.all([begin(a),begin(b)]), ['R26008','R26008']);
    async function attempt(page, pending) {
      return page.evaluate(async ({identity,wallet,pending,marker}) => {
        try {
          await window.vaultTest.changeVaultRecords(window.key,identity,[
            {address:wallet,expected:window.read.version,value:[]},
            {address:pending,expected:null,value:{label:'R26008',description:marker}},
          ]);
          return 'ok';
        } catch(e) { return e.constructor.name; }
      },{...fixture,pending});
    }
    const results = await Promise.all([attempt(a,fixture.pending1),attempt(b,fixture.pending2)]);
    assert.deepEqual(results.slice().sort(), ['VaultWriteConflict','ok']);
    const winner = results.indexOf('ok') === 0 ? fixture.pending1 : fixture.pending2;
    const loser = results.indexOf('ok') === 1 ? fixture.pending1 : fixture.pending2;
    await context.close();

    context = await chromium.launchPersistentContext(directory,options);
    const reopened = context.pages()[0];
    await reopened.goto(url);
    await context.setOffline(true); // JS already loaded; key must be recreated while offline.
    await begin(reopened);
    const records = await reopened.evaluate(async ({identity,wallet,winner,loser,marker}) => {
      const t = window.vaultTest;
      const reservations = await t.readVaultRecord(window.key,identity,wallet);
      const accepted = await t.readVaultRecord(window.key,identity,winner);
      const rejected = await t.readVaultRecord(window.key,identity,loser);
      window.key = undefined;
      window.read = undefined;
      const rows = await new Promise((resolve,reject) => {
        const req = indexedDB.open('interfajas-local-vault-v1');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction('sealed-records','readonly');
          const get = tx.objectStore('sealed-records').getAll();
          tx.oncomplete = () => { db.close(); resolve(get.result); };
          tx.onabort = () => { db.close(); reject(tx.error); };
        };
      });
      const serialized = new TextDecoder().decode(new Uint8Array(rows.flatMap(row=>[...new Uint8Array(row.sealed.data)])));
      return {reservations:reservations.value,accepted:accepted.value,rejected:!!rejected,rowCount:rows.length,
        shape:rows.every(row => Object.keys(row).sort().join(',') === 'id,sealed,version'),
        leaked:serialized.includes(marker) || serialized.includes('R26008')};
    },{...fixture,winner,loser});
    assert.deepEqual(records,{reservations:[],accepted:{label:'R26008',description:fixture.marker},rejected:false,
      rowCount:2,shape:true,leaked:false});
    const protectedState = await reopened.evaluate(async ({identity,password,marker}) => {
      const t = window.vaultTest;
      const scope = 'scope-A';
      const device = 'a'.repeat(32);
      const owner = identity.owner;
      const copy = {version:2,at:1,manifest:{scope,tables:{clients:'rev1'}},clients:[{nombre_completo:marker}]};
      await t.openVaultSession(owner,password,device);
      await t.saveOperational(owner,scope,copy,10);
      await t.markOperationalVerified(owner,scope,copy,11);
      const wrongScope = await t.loadOperational(owner,'scope-B');
      const initial = await t.loadOperational(owner,scope);
      const savedPath=JSON.stringify([owner,scope,'/clientes?buscar=ficticio']);
      await t.cacheSnapshot({key:savedPath,owner,at:15,body:[marker]});
      const page=(await t.getSnapshot(owner,savedPath))?.body[0];
      const fallback=(await t.getSnapshots(owner)).length;
      const draft={owner,key:owner+':client1',path:'/clientes',body:{operacion:'client1',nombre_completo:marker,cedula:'test-only'},
        title:'Nuevo cliente',created:'2026-12-10T00:00:00Z'};
      await t.queueOperation(draft);
      await t.queueOperation(draft);
      const edited=await t.editUnsentClient(owner,'client1',{nombre_completo:marker+' actualizado'});
      const reservation=await t.solicitudNumeros(owner,'arreglo',1,1);
      await t.guardarNumeros(owner,reservation,[{dispositivo:device,token:'d'.repeat(32),numero:'26009'}]);
      t.lockVaultSession();
      const locked = await t.loadOperational(owner,scope).then(()=>false,e=>e.constructor.name==='VaultLocked');
      const refused = await t.openVaultSession(owner,'otra contraseña').then(()=>false,()=>true);
      const legacyCopies = (await indexedDB.databases()).filter(db=>['interfajas-copia-operativa-v1','interfajas-local-v1'].includes(db.name)).length;
      return {wrongScope:!!wrongScope, marker:initial.clients[0].nombre_completo, verifiedAt:initial.verifiedAt, locked, refused,legacyCopies,page,fallback,edited:edited.body.nombre_completo};
    },fixture);
    assert.deepEqual(protectedState,{wrongScope:false,marker:fixture.marker,verifiedAt:11,locked:true,refused:true,legacyCopies:0,page:fixture.marker,fallback:1,edited:fixture.marker+' actualizado'});
    await context.setOffline(false);
    await reopened.evaluate(async ({identity,password})=>window.vaultTest.openVaultSession(identity.owner,password),fixture);
    const contender=await context.newPage();await contender.goto(url);
    await contender.evaluate(async ({identity,password})=>window.vaultTest.openVaultSession(identity.owner,password),fixture);
    async function reserve(page, i) {
      return page.evaluate(async ({identity,marker,i})=>{
        const t=window.vaultTest, owner=identity.owner, op='arreglo'+i;
        try {
          const saved=await t.queueOperation({owner,key:owner+':'+op,path:'/arreglos',title:'Nuevo arreglo',
            created:'2026-12-10T00:01:00Z',body:{operacion:op,descripcion:marker}},true);
          return saved.body.reserva_numero.numero;
        } catch(e) {return e.constructor.name;}
      },{...fixture,i});
    }
    const contested=await Promise.all([reserve(reopened,1),reserve(contender,2)]);
    assert.deepEqual(contested.slice().sort(),['26009','SinNumerosReservados']);
    await context.close();
    context = await chromium.launchPersistentContext(directory,options);
    const afterRestart = context.pages()[0];
    await afterRestart.goto(url);
    await context.setOffline(true);
    const unlocked = await afterRestart.evaluate(async ({identity,password}) => {
      const t=window.vaultTest;
      const owner=identity.owner;
      const startsLocked=await t.loadOperational(owner,'scope-A').then(()=>false,()=>true);
      await t.openVaultSession(owner,password);
      const journal=await t.allPending(owner);
      const repair=journal.find(row=>row.path==='/arreglos');
      const number=repair.body.reserva_numero.numero;
      const left=await t.numerosDisponibles(owner,'arreglo');
      await t.completeRepair(repair,17);
      const reference=await t.syncedRepairId(owner,repair.body.operacion);
      const remaining=(await t.allPending(owner)).map(row=>row.path);
      return {startsLocked,valid:(await t.loadOperational(owner,'scope-A'))?.verifiedAt, number, left, reference,remaining};
    },fixture);
    assert.deepEqual(unlocked,{startsLocked:true,valid:11,number:'26009',left:0,reference:17,remaining:['/clientes']});
    await afterRestart.evaluate(async ({password})=>{
      const t=window.vaultTest, owner='99', device='e'.repeat(32);
      await t.queueOperation({owner,key:owner+':old',path:'/clientes',title:'Nuevo cliente',
        created:'2026-12-10T00:00:00Z',body:{operacion:'old',cedula:'old-test',nombre_completo:'Prueba anterior'}});
      const blocked=await t.openVaultSession(owner,password,device)
        .then(()=>false,e=>e.message.includes('versión anterior'));
      if(!blocked || (await t.allPending(owner)).length!==1)throw new Error('El alta debe conservar los cambios previos.');
    },fixture);
    console.log('Chromium: reserva y cola atómicas, copia cifrada y desbloqueo tras reiniciar.');
  } finally {
    await context?.close();
    await new Promise(resolve=>server.close(resolve));
    await rm(directory,{recursive:true,force:true});
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });

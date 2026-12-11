// Full PWA test, bound to the isolated fixture on 4387; never takes a production URL.
'use strict';
const assert=require('node:assert/strict');
const {mkdtemp,rm}=require('node:fs/promises');
const {tmpdir}=require('node:os');
const {join}=require('node:path');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const url='http://127.0.0.1:4387';
const email='prueba-offline@example.test';
const password=process.env.INTERFAJAS_TEST_PASSWORD;
if(!password)throw new Error('Configura la contraseña exclusivamente ficticia de esta prueba.');
async function submit(page,pass){
  await page.locator('#input-email').fill(email);
  await page.locator('#input-password').fill(pass);
  await page.locator('button[type=submit]:visible').click();
}
async function run(){
  const profile=await mkdtemp(join(tmpdir(),'interfajas-login-test-'));
  const opt={channel:'chrome',headless:true};
  const start=Date.now();
  let context;
  try{
    context=await chromium.launchPersistentContext(profile,opt);
    let page=context.pages()[0];
    await page.goto(url+'/login');
    await submit(page,password);
    await page.waitForURL(/dashboard/);
    await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
    await page.goto(url+'/configuracion?seccion=sin-conexion');
    await page.locator('#offline-confirm-password').fill(password);
    await page.getByRole('button',{name:'Habilitar uso sin conexión',exact:true}).click();
    await page.getByRole('alertdialog').getByRole('button',{name:'Habilitar en este equipo',exact:true}).click();
    await page.getByText(/Copia operativa lista/).waitFor({timeout:25000});
    assert.equal(await page.locator('#offline-confirm-password').count(),0);
    await context.close();

    context=await chromium.launchPersistentContext(profile,opt);
    await context.setOffline(true);
    page=context.pages()[0];
    await page.clock.setFixedTime(new Date(start+15*3600_000));
    await page.goto(url+'/login');
    await submit(page,'contraseña equivocada');
    await page.getByText(/No se pudo abrir sin conexión/).waitFor();
    await submit(page,password);
    await page.waitForURL(/dashboard/);
    await page.getByRole('link',{name:'Clientes',exact:true}).first().click();
    await page.waitForURL(/clientes/);
    await page.getByRole('heading',{name:'Cartera de Clientes',exact:true}).waitFor();
    await page.locator('.client-card').first().waitFor();
    assert(await page.evaluate(()=>!localStorage.getItem('interfajas.token')));
    await context.close();

    context=await chromium.launchPersistentContext(profile,opt);
    await context.setOffline(true);
    page=context.pages()[0];
    await page.clock.setFixedTime(new Date(start+25*3600_000));
    await page.goto(url+'/login');
    await submit(page,password);
    await page.getByText(/Venció el acceso sin conexión/).waitFor();
    console.log('PWA: después de 15 horas sin red abre Clientes con la contraseña correcta; después de 25 horas exige conexión.');
  }finally{
    await context?.close();
    await rm(profile,{recursive:true,force:true});
  }
}
run().catch(error=>{console.error(error);process.exitCode=1;});

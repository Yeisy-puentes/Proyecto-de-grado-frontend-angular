import { HttpErrorResponse, HttpInterceptorFn, HttpResponse } from '@angular/common/http';
import { inject } from '@angular/core';
import { defer, filter, firstValueFrom, from } from 'rxjs';
import { environment } from '../../../environments/environment';
import { cacheSnapshot, completeClient, completeRepair, completeOperation, getSnapshot, getSnapshots, markClientUpload, markIssue, QueuedClientConflict, queueOperation, SinNumerosReservados, tipoNumeracion } from './offline-db';
import { cacheAge, canReadOffline, offlineEnabled, offlineWrite, pendingMessage } from './offline-policy';
import { readOperationalCopy } from './operational-copy';
import { loadOperational, permissionFingerprint } from './operational-store';
import { clientsFromSnapshots } from './offline-clients';
import { localRepairLabel, localRepairStatus, OfflineService, replay } from './offline.service';
import { validLocalTime } from './offline-access';
import { AuthService } from '../auth/auth.service';

export const offlineInterceptor:HttpInterceptorFn=(req,next)=>{
  const auth=inject(AuthService);
  const id=auth.user()?.sub;
  const owner=id==null?'':String(id);
  if(!req.url.startsWith(environment.apiUrl+'/')||!owner||!auth.isAuthenticated()||!offlineEnabled(owner)||req.context.get(replay))return next(req);
  const path=req.urlWithParams.slice(environment.apiUrl.length);
  const localOnly=auth.offlineSession()!==null;
  if (path.startsWith('/auth/')) return next(req);
  const noNetwork=()=>new HttpErrorResponse({status:0,error:{error:'Vuelve a iniciar sesión para conectarte al servidor.'}});
  const request=()=>localOnly?Promise.reject(noNetwork()):firstValueFrom(next(req).pipe(filter(e=>e instanceof HttpResponse)));
  const token=auth.token();
  const sameSession=()=>token===auth.token()&&String(auth.user()?.sub)===owner&&offlineEnabled(owner);
  if(req.method==='GET'&&canReadOffline(path)){
    const u=auth.user()!;
    const authz=permissionFingerprint(u);
    const key=JSON.stringify([owner,authz,path]);
    return defer(()=>from((async()=>{
      try{
        const response=await request();
        if(response instanceof HttpResponse && sameSession() && JSON.stringify(response.body)?.length<160000){
          await cacheSnapshot({key,owner,at:Date.now(),body:response.body}).catch(()=>{});
        }
        return response;
      }catch(e){
        if(!(e instanceof HttpErrorResponse)||![0,502,503,504].includes(e.status)||!sameSession())throw e;
        const copy=await loadOperational(owner,authz).catch(()=>undefined);
        if(copy&&(localOnly?validLocalTime(copy.verifiedAt??copy.at):Date.now()-(copy.verifiedAt??copy.at)<cacheAge)&&sameSession()){
          const result=readOperationalCopy(copy,path);
          if(result!==undefined)return new HttpResponse({body:result,url:req.url,status:200});
        }
        if(path.startsWith('/clientes?')){
          const local=clientsFromSnapshots(await getSnapshots(owner).catch(()=>[]),owner,authz,path);
          if(local&&sameSession())return new HttpResponse({body:local,url:req.url,status:200});
        }
        const saved=await getSnapshot(owner,key).catch(()=>undefined);
        if(!saved||Date.now()-saved.at>cacheAge||!sameSession())throw e;
        return new HttpResponse({body:saved.body,url:req.url,status:200});
      }
    })()));
  }
  const title=req.body!==null&&typeof req.body==='object' ? offlineWrite(path,req.body as Record<string,unknown>,req.method) : null;
  if(!title||(path==='/clientes'||path.startsWith('/clientes/')||path.startsWith('/medidas-clientes/'))&&!auth.canManage('clientes')||/^\/arreglos\/.+\/estado$/.test(path)&&!auth.canManage('arreglos'))return next(req);
  const queue=inject(OfflineService);
  return defer(()=>from((async()=>{
    const body=JSON.parse(JSON.stringify(req.body)) as Record<string,unknown>;
    body['operacion']??=crypto.randomUUID().replaceAll('-','');
    const created=new Date().toISOString();
    if(path==='/arreglos')body['registrado_local']=created;
    if(path.endsWith('/movimientos')&&['abono','entrega'].includes(String(body['accion']))){
      const local=new Date(Date.now()-18000000).toISOString();
      body['fecha_pago_local']=local.slice(0,10);
      if(body['accion']==='entrega')body['hora_entrega_local']=local.slice(11,16);
    }
    const key=owner+':'+body['operacion'];
    if(!sameSession())throw new HttpErrorResponse({status:401,error:{error:'La sesión cambió. Vuelve a iniciar sesión.'}});
    const tipo=tipoNumeracion(path);
    const encolar=()=>queueOperation({owner,key,path,body,created,title,method:req.method,label:req.context.get(localRepairLabel)||undefined,repairStatus:req.context.get(localRepairStatus)},!!tipo);
    const stored=await encolar().catch(async e=>{
      if(e instanceof SinNumerosReservados&&tipo&&navigator.onLine&&sameSession()){
        await queue.reponerNumeros(tipo,tipo==='arreglo'?1:Array.isArray(body['lineas'])?Math.min(30,body['lineas'].length):1).catch(()=>{});
        if(sameSession())return encolar();
      }
      throw e;
    }).catch(e=>{
      if(e instanceof SinNumerosReservados)throw new HttpErrorResponse({status:409,error:{error:e.message}});
      if(e instanceof QueuedClientConflict)throw new HttpErrorResponse({status:409,error:{error:e.message}});
      throw new HttpErrorResponse({status:507,error:{error:'No se pudo guardar en este equipo. El movimiento no se envió.'}});
    });
    const queued=()=>{
      void queue.refresh().catch(()=>{});
      return new HttpErrorResponse({status:202,error:{codigo:'PENDIENTE_LOCAL',error:pendingMessage,operacion:stored.body['operacion']}});
    };
    if(path==='/arreglos'&&body['cliente_operacion']||/^\/arreglos\/local-/.test(path)||/^\/(?:medidas-clientes|ventas-productos\/clientes)\/local-/.test(path)||path.startsWith('/ventas-productos/clientes/')&&Array.isArray(body['lineas'])&&body['lineas'].some(l=>typeof l?.medida==='string'&&l.medida.startsWith('local-'))){
      if(navigator.onLine)void queue.sync();
      throw queued();
    }
    if(stored.key!==key||!navigator.onLine||!sameSession()||req.method==='PUT'&&!queue.online())throw queued();
    try{
      const sending=path==='/clientes'?await markClientUpload(key):stored;
      if(!sending)throw queued();
      const r=await firstValueFrom(next(req.clone({body:sending.body})).pipe(filter(e=>e instanceof HttpResponse)));
      if(path==='/clientes'){
        const id=Number((r.body as { id_cliente?:number } | null)?.id_cliente);
        if(!Number.isSafeInteger(id)||id<1)throw queued();
        await completeClient(stored,id).catch(()=>{});
      }else if(path==='/arreglos'){
        const id=Number((r.body as {id_arreglo?:number}|null)?.id_arreglo);
        if(!Number.isSafeInteger(id)||id<1)throw queued();
        await completeRepair(stored,id).catch(()=>{});
      }else await completeOperation(key).catch(()=>{});
      // If local deletion fails after acknowledgement, retry uses the same operation ID.
      queue.scheduleRefresh();
      void queue.refresh().catch(()=>{});
      return r;
    }catch(e){
      if(e instanceof HttpErrorResponse && e.status>=400&&e.status<500 && ![401,408,429].includes(e.status)){
        // Definitive online validation errors remain editable in the original form.
        await completeOperation(key).catch(()=>markIssue(key,'Rechazado por el servidor; verifica antes de volver a registrar.').catch(()=>{}));
        throw e;
      }
      throw queued();
    }
  })()));
};

import { normalize } from '../../core/utils/text.utils';
import { SyncIndicator } from '../../shared/components/sync-indicator';
import { OfflineService } from '../../core/offline/offline.service';
import { isOfflinePending, pendingMessage } from '../../core/offline/offline-policy';
import { preferenciaTamanoPagina } from '../../core/utils/tamano-pagina';
import { inicialesCliente } from '../../core/utils/iniciales-cliente';
import { EditarPrecio } from '../../shared/components/editar-precio/editar-precio';
import { StatusBadge } from '../../shared/components/status-badge/status-badge';
import { RepairStatus } from '../../core/models/repair.model';
import { DateHolidaysDirective } from '../../shared/components/date-picker-dialog/date-holidays.directive';
import { Pagination } from '../../shared/components/pagination/pagination';
import { SearchBox } from '../../shared/components/search-box/search-box';
import { SelectDropdown } from '../../shared/components/select-dropdown/select-dropdown';
import { urlPage, urlParam } from '../../core/utils/url-state';
import { CAMPOS_MEDIDAS } from '../../core/models/medidas-campos';
import { Time12Pipe } from '../../shared/pipes/time12.pipe';
import { BajaTrabajo } from '../../shared/components/baja-trabajo/baja-trabajo';
import { afterNextRender, Component, computed, effect, untracked, DestroyRef, inject, Injector, signal } from '@angular/core';
import { CurrencyPipe, DatePipe, NgTemplateOutlet } from '@angular/common';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { ClientService } from '../../core/services/client.service';
import { Client } from '../../core/models/client.model';
import { ConfirmService } from '../../core/services/confirm.service';
import { AuthService } from '../../core/auth/auth.service';
import { environment } from '../../../environments/environment';
type Pago={id:string;monto:string;clase:string;fecha:string|null;metodo:string|null};
type Pedido={id:string;numero:string;cliente_id:number|string;local?:boolean;issue?:string;cliente:string;producto:string;referencia:string;talla:string;modalidad:'talla'|'a_medida'|null;medida:string|null;fecha_medida:string|null;saldo:string|null;cantidad:number;valor:string|null;descuento:string|null;bono:string|null;observaciones:string|null;referido_por:string|null;estado:string;prevista:string|null;hora:string|null;entrega:string|null;pagos:Pago[];ingreso?:string|null;hora_entrega?:string|null;precio_unitario?:string|null;documento_numero?:string|null;documento_tipo?:'factura'|'remision'|null;pagado?:string;toma?:{dimensiones:Record<string,string|number|null>;observaciones:string|null}|null};
type Producto={id:string;referencia:string;nombre:string;descripcion:string;precio:string|null};
@Component({
 imports:[SyncIndicator,EditarPrecio, RouterLink, CurrencyPipe, DatePipe,BajaTrabajo,Time12Pipe,NgTemplateOutlet,DateHolidaysDirective,Pagination,SearchBox,SelectDropdown,StatusBadge],
 templateUrl:'./pedidos.html',styleUrl:'./pedidos.css',
 host:{'(document:click)':'cerrarMenuEstado()', '(window:resize)':'cerrarMenuEstado()'}
})
export class Pedidos {
 protected readonly auth=inject(AuthService);
 private readonly route=inject(ActivatedRoute);
 protected readonly id=this.route.snapshot.paramMap.get('id');
 protected readonly nuevo=this.route.snapshot.queryParamMap.get('nuevo')==='1';
 protected readonly enfocado=signal(this.route.snapshot.queryParamMap.get('pedido'));
 private readonly http=inject(HttpClient);
 private readonly offline=inject(OfflineService);
 private readonly clientes=inject(ClientService);
 private readonly confirmar=inject(ConfirmService);
 private readonly base=environment.apiUrl+'/pedidos-productos';
 private readonly endpoint=this.id?this.base+'/clientes/'+this.id:this.base;
 protected readonly modalidad=signal<'talla'|'a_medida'>('talla');
 protected readonly medidas=signal<{id:string;fecha:string|null}[]>([]);
 protected readonly preferenciaPagina = preferenciaTamanoPagina('pedidos');
  protected readonly pageSize = this.preferenciaPagina.tamano;
 protected readonly pagina=this.id?signal(1):urlPage('pagina');
 protected readonly estadoFiltro=this.id?signal(''):urlParam('estado','',['','Pendiente','En confección','Listo','Entregado','Archivado','Dado de baja']);
 protected readonly consulta=this.id?signal(''):urlParam('buscar','');
 protected readonly fechaFiltro=this.id?signal(''):urlParam('fecha','');
 protected readonly total=signal(0);
 protected readonly conteos=signal<{estado:string;cantidad:number}[]>([]);
 private readonly pedidosLocalesCoincidentes=computed(()=>{
  const term=normalize(this.consulta()),fecha=this.fechaFiltro(),pedido=this.enfocado();
  return this.offline.pendingOrders().filter(p=>(!this.id||p.cliente_id===this.id)&&(!pedido||pedido===p.id)&&
    (!fecha||p.prevista===fecha)&&(!term||normalize([p.cliente,p.producto,p.referencia,p.documento_tipo,p.numero,"#"+p.numero].join(' ')).includes(term)));
 });
 private readonly pedidosLocalesFiltrados=computed(()=>this.estadoFiltro()&&this.estadoFiltro()!=='Pendiente'?[]:this.pedidosLocalesCoincidentes());
 protected readonly totalVisible=computed(()=>this.total()+this.pedidosLocalesFiltrados().length);
 protected readonly opcionesEstado=computed(()=>[
  {value:'',label:'Todos',count:this.conteos().reduce((n,x)=>n+Number(x.cantidad),0)+this.pedidosLocalesCoincidentes().length},
  ...['Pendiente','En confección','Listo','Entregado','Archivado','Dado de baja'].map(value=>({value,label:value,count:Number(this.conteos().find(x=>x.estado===value)?.cantidad??0)+(value==='Pendiente'?this.pedidosLocalesCoincidentes().length:0)}))
 ]);
 protected readonly pedidoAbierto=signal<string|null>(null);
 protected readonly nuevoPedidoAbierto=signal(false);
 protected readonly menuEstado=signal<{pedido:Pedido;top:number;left:number;ancla:HTMLElement}|null>(null);
 private readonly injector=inject(Injector);
 private esperaBusqueda?:ReturnType<typeof setTimeout>;
 private solicitud=0;

 protected puedeEditarPrecio(p:Pedido){return !p.local && !p.entrega && ['Pendiente','En confección','Listo'].includes(p.estado);}
 protected readonly inicialesCliente=inicialesCliente;
 protected readonly detalleActivo=computed(()=>this.pedidos().find(p=>p.id===this.pedidoAbierto())??null);
 private anclaDetalle:HTMLElement|null=null;
 protected abrirDetalle(p:Pedido,event?:Event,enfocarCerrar=true){
  this.anclaDetalle=(event?.currentTarget as HTMLElement|null)??(document.activeElement as HTMLElement|null);
  this.pedidoAbierto.set(p.id);
  if(enfocarCerrar)afterNextRender(()=>document.getElementById('cerrar-detalle-pedido')?.focus(),{injector:this.injector});
 }
 protected cerrarDetalle(){
  this.pedidoAbierto.set(null);
  this.anclaDetalle?.focus();
  this.anclaDetalle=null;
 }

 protected estiloEstado(estado:string):RepairStatus|null{
  switch(estado){
   case 'Pendiente': return 'pendiente';
   case 'En confección': return 'en_proceso';
   case 'Listo': return 'listo';
   case 'Entregado': return 'entregado';
   case 'Dado de baja': return 'dado_de_baja';
   default: return null;
  }
 }
 protected puedeCambiarEstado(p:Pedido):boolean{
  return !p.local&&this.auth.canManage('pedidos')&&(this.puedeMarcarListo(p)||p.estado==='Listo'&&p.saldo!==null);
 }
 protected puedeMarcarListo(p:Pedido):boolean{return ['Pendiente','En confección'].includes(p.estado);}
 protected abrirMenuEstado(p:Pedido,event:MouseEvent):void{
  event.stopPropagation();
  if(this.menuEstado()?.pedido.id===p.id){this.cerrarMenuEstado(true);return;}
  if(!this.puedeCambiarEstado(p)||this.guardando())return;
  const ancla=event.currentTarget as HTMLElement;
  const rect=ancla.getBoundingClientRect();
  const ancho=240,alto=142;
  this.menuEstado.set({pedido:p,ancla,
   top:Math.max(8,rect.bottom+alto+8<=window.innerHeight?rect.bottom+6:rect.top-alto-6),
   left:Math.max(8,Math.min(rect.left,window.innerWidth-ancho-8))});
  afterNextRender(()=>document.querySelector<HTMLElement>('#pedido-menu-estado button')?.focus(),{injector:this.injector});
 }
 protected cerrarMenuEstado(devolverFoco=false):void{
  const menu=this.menuEstado();
  if(menu){this.menuEstado.set(null);if(devolverFoco)menu.ancla.focus();}
 }
 protected tecladoEstado(event:KeyboardEvent):void{
  if(event.key==='Escape'){event.preventDefault();this.cerrarMenuEstado(true);return;}
  if(event.key==='Tab'){this.cerrarMenuEstado(true);return;}
  if(!['ArrowUp','ArrowDown','Home','End'].includes(event.key))return;
  event.preventDefault();
  const botones=Array.from((event.currentTarget as HTMLElement).querySelectorAll<HTMLButtonElement>('button:not(:disabled)'));
  const actual=botones.indexOf(document.activeElement as HTMLButtonElement);
  if(botones.length)botones[event.key==='Home'?0:event.key==='End'?botones.length-1:(actual+(event.key==='ArrowDown'?1:-1)+botones.length)%botones.length]?.focus();
 }
 protected async elegirEstadoFila(p:Pedido,accion:'confeccion'|'listo'|'entrega'):Promise<void>{
  this.cerrarMenuEstado(true);
  if(!this.puedeCambiarEstado(p)||this.guardando())return;
  if(accion==='entrega'){
   if(p.estado==='Listo' && p.saldo!==null)this.abrirMovimientoFila(p,'entrega');
   return;
  }
  if(accion==='confeccion' && p.estado!=='Pendiente')return;
  if(accion==='listo' && (!this.puedeMarcarListo(p) || !await this.confirmarListo()))return;
  this.enviarMovimiento(p,accion,'0','',null);
 }
 private confirmarListo(){
  return this.confirmar.ask({title:'Marcar pedido como listo',message:'El pedido quedará listo para recoger y se notificará al correo del cliente si está registrado y los envíos están activos.',confirmLabel:'Marcar como listo',tone:'warning'});
 }
 protected abrirMovimientoFila(p:Pedido,accion:'abono'|'entrega'):void{
  this.elegirAccion(p,accion);
  this.abrirDetalle(p,undefined,false);
  const enfocar=()=>{
   const panel=document.getElementById('movimiento-pedido-'+p.id) as HTMLDetailsElement|null;
   if(!panel)return;
   panel.open=true;
   const foco=panel.querySelector<HTMLElement>('.movimiento-monto input')??panel.querySelector<HTMLElement>('summary');
   foco?.focus();
  };
  afterNextRender(enfocar,{injector:this.injector});
 }
 protected cambiarConsulta(value:string){
  this.consulta.set(value.slice(0,100));
  clearTimeout(this.esperaBusqueda);
  this.esperaBusqueda=setTimeout(()=>this.aplicarFiltros(),200);
 }
 protected cambiarEstado(estado:string){this.estadoFiltro.set(estado);this.aplicarFiltros();}
 protected cambiarFecha(fecha:string){this.fechaFiltro.set(fecha);this.aplicarFiltros();}
 protected limpiarFiltros(){
  this.consulta.set('');this.estadoFiltro.set('');this.fechaFiltro.set('');this.aplicarFiltros();
 }
 private aplicarFiltros(){clearTimeout(this.esperaBusqueda);this.cambiarPagina(1);}
 protected cambiarPagina(pagina:number){this.pagina.set(pagina);this.pedidoAbierto.set(null);this.cargar();}
 protected readonly coincidencias=signal<Client[]>([]);
 protected readonly mensajeClientes=signal('');
 private clientSearch=0;
 protected readonly nombre=signal('');
 protected readonly productos=signal<Producto[]>([]);
 protected readonly tipos=signal<{id:string;nombre:string}[]>([]);
 protected estiloMetodo(nombre:string){
  const clave=nombre.trim().toLowerCase();
  return ['efectivo','tarjeta','transferencia','nequi','daviplata'].includes(clave)?clave:'otro';
 }
 protected elegirAccion(p:Pedido,accion:string){
  if(this.borradorMovimiento(p).accion!==accion)this.cambiarMovimiento(p,{accion,monto:'',metodo:''});
 }
 private readonly movimientos=signal<Record<string,{accion:string;metodo:string;monto:string}>>({});
 protected opcionesMovimiento(p:Pedido){
  return [
   ...((this.saldo(p)??0)>0?[{value:'abono',label:'Registrar abono'}]:[]),
   ...(p.estado==='Pendiente'?[{value:'confeccion',label:'Pasar a confección'}]:[]),
   ...(this.puedeMarcarListo(p)?[{value:'listo',label:'Marcar como listo'}]:[]),
   ...(p.estado==='Listo'&&p.saldo!==null?[{value:'entrega',label:'Registrar entrega'}]:[])
  ];
 }
 protected borradorMovimiento(p:Pedido){
  const actual=this.movimientos()[p.id], opciones=this.opcionesMovimiento(p);
  return actual&&opciones.some(o=>o.value===actual.accion)?actual:{accion:opciones[0]?.value??'',metodo:'',monto:''};
 }
 protected cambiarMovimiento(p:Pedido,cambio:Partial<{accion:string;metodo:string;monto:string}>){
  const actual=this.borradorMovimiento(p);
  this.movimientos.update(m=>({...m,[p.id]:{...actual,...cambio}}));
 }
 protected tituloMovimiento(accion:string){
  return accion==='confeccion'?'Pasar a confección':accion==='listo'?'Marcar como listo':accion==='entrega'?'Registrar entrega':'Registrar abono';
 }
 private readonly pedidosServidor=signal<Pedido[]>([]);
 protected readonly pedidos=computed(()=>{
  const rows=this.offline.pending().filter(r=>!r.issue&&r.path.endsWith('/movimientos'));
  const local=this.pagina()===1?this.pedidosLocalesFiltrados():[];
  return [...local,...this.pedidosServidor().map(p=>{
   let view=p;
   for(const row of rows){
    if(!row.path.endsWith('/'+p.id+'/movimientos'))continue;
    const action=row.body['accion'];
    const estado=action==='confeccion'?'En confección':action==='listo'?'Listo':action==='entrega'?'Entregado':view.estado;
    const paid=Number(row.body['monto']??0);
    const saldo=paid>0&&view.saldo!==null?(Math.max(0,Number(view.saldo)-paid)).toFixed(2):view.saldo;
    view={...view,estado,saldo,...(action==='entrega'?{entrega:String(row.body['fecha_pago_local']??'')}:{} )};
   }
   return view;
  })];
 });
 protected readonly siguiente=signal<string|null>(null);
 protected readonly error=signal('');
 protected readonly errorCarga=signal(false);
 protected readonly estado=signal('');
 protected readonly avisoCorreo=signal('');
 protected readonly cargando=signal(false);
 protected readonly guardando=signal(false);
 protected readonly producto=signal<Producto|null>(null);
 private readonly claves=new Map<string,string>();
 constructor(){
  inject(DestroyRef).onDestroy(()=>{clearTimeout(this.esperaBusqueda);this.solicitud++;});
  this.cargar();
  let sales=this.offline.saleSync();
  effect(()=>{const n=this.offline.saleSync();if(n!==sales){sales=n;untracked(()=>this.cargar());}});
  let synced=this.offline.orderSync();
  effect(()=>{const n=this.offline.orderSync();if(n!==synced){synced=n;untracked(()=>this.cargar());}});
  if(this.id && !this.id.startsWith('local-') && this.auth.canManage('pedidos')){
   this.http.get<{medidas:{id:string;fecha:string|null}[]}>(environment.apiUrl+'/medidas-clientes/'+this.id).subscribe({next:r=>this.medidas.set(r.medidas),error:()=>this.error.set('No se pudieron consultar las medidas del cliente.')});
  }
  this.http.get<{productos:Producto[];tipos:{id:string;nombre:string}[]}>(this.base+'/catalogo').subscribe({next:r=>{this.productos.set(r.productos);this.tipos.set(r.tipos);},error:()=>this.error.set('No se pudo consultar el catálogo.')});
 }
 protected seleccionar(id:string){this.producto.set(this.productos().find(p=>p.id===id)||null);}
 protected saldo(p:Pedido){return p.saldo===null?null:Number(p.saldo);}
 protected medidasRegistradas(p:Pedido){
  return CAMPOS_MEDIDAS.flatMap(([clave,label])=>{
   const valor=p.toma?.dimensiones?.[clave];
   return valor==null||!String(valor).trim()?[]:[{clave,label,valor}];
  });
 }
 protected aMedida(p:Pedido){return p.modalidad==='a_medida'||/^sobre medidas?$/i.test(p.talla?.trim()||'');}
 protected puedeMover(p:Pedido){return !p.local&&(this.puedeMarcarListo(p)||p.estado==='Listo'&&p.saldo!==null||p.estado==='Entregado'&&(this.saldo(p)??0)>0);}
 protected async buscarClientes(term:string){
  const seq=++this.clientSearch;
  this.coincidencias.set([]);this.mensajeClientes.set('');
  if(term.trim().length<2)return;
  try{
   const r=(await this.clientes.search(term.trim())).filter(c=>c.id>0);
   if(seq===this.clientSearch){this.coincidencias.set(r.slice(0,8));if(!r.length)this.mensajeClientes.set('No se encontraron clientes.');}
  }catch{if(seq===this.clientSearch)this.mensajeClientes.set('No se pudieron buscar clientes.');}
 }
 protected verTodos(){this.enfocado.set(null);this.cargar();}
 protected cargar(desde:string|null=null){
  this.cerrarMenuEstado();
  const solicitud=++this.solicitud;
  this.cargando.set(true);
  this.errorCarga.set(false);
  this.error.set('');
  const params:Record<string,string>={};
  if(!this.id){params['pagina']=String(this.pagina());params['porPagina']=String(this.pageSize());}
  if(desde)params['desde']=desde;
  if(this.fechaFiltro())params['fecha']=this.fechaFiltro();
  const pedido=this.enfocado();
  if(this.id?.startsWith('local-')||pedido?.startsWith('local-')){
   this.nombre.set(this.pedidosLocalesFiltrados()[0]?.cliente??'');
   this.pedidosServidor.set([]);this.cargando.set(false);this.siguiente.set(null);return;
  }
  if(pedido)params['pedido']=pedido;
  if(this.consulta().trim())params['buscar']=this.consulta().trim();
  if(this.estadoFiltro())params['estado']=this.estadoFiltro();
  this.http.get<{cliente:string|null;pedidos:Pedido[];siguiente:string|null;total?:number;pagina?:number;conteos?:{estado:string;cantidad:number}[]}>(this.endpoint,{params}).subscribe({
   next:r=>{if(solicitud!==this.solicitud)return;this.total.set(r.total??0);this.conteos.set(r.conteos??[]);if(r.pagina)this.pagina.set(r.pagina);this.nombre.set(r.cliente||'');this.pedidosServidor.set(desde?[...this.pedidosServidor(),...r.pedidos]:r.pedidos);this.siguiente.set(r.siguiente);this.cargando.set(false);},
   error:()=>{if(solicitud!==this.solicitud)return;this.errorCarga.set(true);this.error.set('No se pudieron consultar los pedidos.');this.cargando.set(false);}
  });
 }
 private enviar(url:string,form:HTMLFormElement|null,data:object,msg:string,alGuardar?:()=>void){
  if(this.guardando())return;
  this.error.set('');this.estado.set('');this.avisoCorreo.set('');
  const clave=url+JSON.stringify(data);
  const operacion=this.claves.get(clave)||Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');
  this.claves.set(clave,operacion);this.guardando.set(true);
  this.http.post<{notificacion?:{enviado:boolean;motivo?:string}}>(url,{...data,operacion}).subscribe({
   next:r=>{this.claves.delete(clave);form?.reset();alGuardar?.();if(url===this.endpoint){this.producto.set(null);this.modalidad.set('talla');}this.guardando.set(false);this.estado.set(msg+(r.notificacion?.enviado?' Correo enviado al cliente.':''));
    this.avisoCorreo.set(r.notificacion?.enviado===false?r.notificacion.motivo??'No se pudo enviar el correo.':'');this.cargar();},
   error:(e:HttpErrorResponse)=>{this.guardando.set(false);if(isOfflinePending(e)){this.claves.delete(clave);form?.reset();alGuardar?.();this.estado.set(pendingMessage);return;}if(e.status>=400&&e.status<500)this.claves.delete(clave);this.error.set(typeof e.error?.error==='string'?e.error.error:'No se pudo confirmar. Revisa el pedido antes de repetir.');}
  });
 }
 protected guardar(form:HTMLFormElement){
  const f=new FormData(form);
  this.enviar(this.endpoint,form,{producto:f.get('producto'),cantidad:Number(f.get('cantidad')),talla:this.modalidad()==='a_medida'?'Sobre medidas':f.get('talla'),modalidad:this.modalidad(),medida:f.get('medida')||undefined,prevista:f.get('prevista'),hora:f.get('hora'),bono:f.get('bono'),descuento:f.get('descuento')||'0',abono:f.get('abono')||'0',metodo:f.get('metodo')||undefined,observaciones:f.get('observaciones')},'Pedido guardado.');
 }
 protected async movimiento(form:HTMLFormElement,pedido:Pedido){
  if(this.guardando())return;
  const {accion,metodo,monto:valor}=this.borradorMovimiento(pedido);
  if(!accion)return;
  if(accion==='listo'&&!await this.confirmarListo())return;
  const monto=['listo','confeccion'].includes(accion)?'0':valor||'0';
  if(Number(monto)>0&&!metodo){
   this.error.set('Selecciona el método de pago.');
   form.querySelector<HTMLElement>('.movimiento-metodos button:not(:disabled)')?.focus();
   return;
  }
  if(accion==='entrega'){
   const restante=(this.saldo(pedido)??0)-Number(monto);
   const aviso=restante>0?' La entrega quedará con saldo pendiente.':'';
   if(!await this.confirmar.ask({title:'Confirmar entrega',message:'Confirma solo si ya entregaste el producto al cliente.'+aviso,confirmLabel:'Confirmar entrega',tone:'warning'}))return;
  }
  this.enviarMovimiento(pedido,accion,monto,metodo,form);
 }

 private enviarMovimiento(pedido:Pedido,accion:string,monto:string,metodo:string,form:HTMLFormElement|null):void{
  this.enviar(this.base+'/clientes/'+pedido.cliente_id+'/'+pedido.id+'/movimientos',form,
   {accion,monto,estado_esperado:pedido.estado,metodo:Number(monto)>0?metodo:undefined,...(Number(monto)>0&&this.saldo(pedido)!==null?{saldo_esperado:this.saldo(pedido)!.toFixed(2)}:{})},accion==='listo'?'Pedido marcado como listo.':accion==='confeccion'?'Pedido en confección.':'Pedido actualizado.',
   ()=>this.movimientos.update(m=>{const copia={...m};delete copia[pedido.id];return copia;}));
 }
}

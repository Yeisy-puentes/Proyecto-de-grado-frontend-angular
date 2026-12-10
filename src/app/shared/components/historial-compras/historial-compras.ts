import { localDecimal, localOrderBalance } from '../../../core/offline/local-orders';
import { OfflineService } from '../../../core/offline/offline.service';
import { SyncIndicator } from '../sync-indicator';
import { isOfflinePending, pendingMessage } from '../../../core/offline/offline-policy';
import { Paginacion } from '../../../core/models/paginacion.model';
import { preferenciaTamanoPagina } from '../../../core/utils/tamano-pagina';
import { EncabezadoHistorial } from '../encabezado-historial/encabezado-historial';
import { HORA_ENTREGA_SUGERIDA, hoyColombia, siguienteDiaHabil } from '../../../core/utils/calendario-colombia';
import { DateHolidaysDirective } from '../date-picker-dialog/date-holidays.directive';
import { NgTemplateOutlet } from '@angular/common';
import { CatalogService } from '../../../core/services/catalog.service';
import { DEFAULT_PAYMENT_METHOD, PaymentMethod } from '../../../core/models/repair.model';
import { PaymentMethodSelector } from '../payment-method-selector/payment-method-selector';
import { SelectWithSearch } from '../select-with-search/select-with-search';
import { CAMPOS_MEDIDAS } from '../../../core/models/medidas-campos';
import { Time12Pipe } from '../../pipes/time12.pipe';
import { Pagination } from '../pagination/pagination';
import { afterNextRender, Component, computed, effect, ElementRef, inject, Injector, input, output, signal, untracked, viewChild } from '@angular/core';
import { CurrencyPipe, DatePipe } from '@angular/common';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../../../core/auth/auth.service';
import { ConfirmService } from '../../../core/services/confirm.service';
import { environment } from '../../../../environments/environment';
import { paginate } from '../pagination/pagination';
type Linea={id:string;documento:string|null;documentoTipo:string|null;documentoNumero:string|null;hora:string|null;observaciones:string|null;numero:string;producto:string|null;cantidad:number|null;talla:string|null;modalidad:'talla'|'a_medida'|null;estado:string|null;fecha:string|null;prevista:string|null;medida:string|null;valor:string|null;descuento:string|null;precio_unitario:string|null;pagado?:string;saldo_verificable?:number|boolean};
type Documento={local?:true;issue?:string;id:string;tipo:'factura'|'remision';numero:string;fecha:string;observaciones:string|null;resolucion:string|null;lineas:Linea[]};
type PedidoConSaldo={id:string;numero:string;producto:string|null;estado:string|null;fecha:string|null;
  documentoTipo:'factura'|'remision'|null;documentoNumero:string|null;saldo:string};
type SaldoVentas={pendiente:string;cantidad?:number;porConciliar:number;detalle?:PedidoConSaldo[]};
type Historial={paginacion?:Record<'documentos'|'anteriores'|'confecciones',Paginacion>;saldoVentas?:SaldoVentas;confecciones:Linea[];totalConfecciones:number;totalDocumentos:number;totalAnteriores:number;documentos:Documento[];siguiente:string|null;anteriores:Linea[];siguienteAnterior:string|null};
type Producto={id:string;nombre:string;referencia:string;precio:string;stock:{talla:string;cantidad:number}[]};
type Borrador={id:number;producto:string;cantidad:number;modalidad:'talla'|'a_medida';talla:string;medida:string;prevista:string;hora:string;observaciones:string;descuento:string};

function centavos(valor:string):bigint|null{
 const limpio=valor.trim().replace(',','.');
 if(!limpio)return 0n;
 if(!/^\d{1,12}(?:\.\d{1,2})?$/.test(limpio))return null;
 const [entero,dec='']=limpio.split('.');
 return BigInt(entero)*100n+BigInt(dec.padEnd(2,'0'));
}
const decimal=(n:bigint)=>String(n/100n)+'.'+String(n%100n).padStart(2,'0');

@Component({selector:'app-historial-compras',imports:[SyncIndicator,EncabezadoHistorial,DateHolidaysDirective, CurrencyPipe,DatePipe,RouterLink,Pagination,NgTemplateOutlet,Time12Pipe,SelectWithSearch,PaymentMethodSelector],templateUrl:'./historial-compras.html',styleUrl:'./historial-compras.css'})
export class HistorialCompras{
 readonly mostrarEncabezado = input(true);
 readonly detalleAbierto = input(true);
 protected readonly preferenciaPagina = preferenciaTamanoPagina('historial-ventas');
 protected readonly pageSize = this.preferenciaPagina.tamano;
 readonly ventaRegistrada = output<void>();
 readonly cliente=input<number|string>(0);
 readonly clienteNombre=input('');
 private readonly offline=inject(OfflineService);
 readonly pedidoSaldo=input<string|null>(null);
 protected readonly auth=inject(AuthService);
 private readonly http=inject(HttpClient);
 private readonly confirm=inject(ConfirmService);
 private readonly metodos=inject(CatalogService);
 private readonly base=environment.apiUrl+'/ventas-productos';
 private get url(){return this.base+'/clientes/'+this.cliente();}
 protected readonly paginaDocumentos=signal(1);
 protected readonly paginaConfecciones=signal(1);
 protected readonly paginaAnteriores=signal(1);
 protected readonly listado=signal<Historial|null>(null);
 private readonly saldoCliente=signal<{id:number|string;saldo:SaldoVentas}|null>(null);
 readonly saldoVentas=computed(()=>{
  if(!this.cliente())return null;
  const resumen=this.saldoCliente();
  const base=resumen?.id===this.cliente()?resumen.saldo:null;
  const {debidos,cents}=localOrderBalance(this.ventasLocales().flatMap(s=>s.lineas));
  if(!base&&!debidos.length)return null;
  const previo=centavos(base?.pendiente??'0')??0n;
  return {pendiente:localDecimal(previo+cents),cantidad:(base?.cantidad??0)+debidos.length,porConciliar:base?.porConciliar??0,
   detalle:[...debidos.map(p=>({id:p.id,numero:'',producto:p.producto,estado:p.estado,fecha:p.ingreso,documentoTipo:p.documento_tipo,documentoNumero:null,saldo:p.saldo})),...(base?.detalle??[])]};
 });
 readonly cargandoSaldoVentas=computed(()=>this.cargando());
 protected readonly catalogo=signal<Producto[]>([]);
 private readonly medidasConfirmadas=signal<{id:string;fecha:string|null}[]>([]);
 protected readonly medidas=computed(()=>[...this.medidasLocales(),...this.medidasConfirmadas()]);
 private medidasLocales(){
  return this.offline.pending().filter(r=>r.path==='/medidas-clientes/'+this.cliente()&&!r.issue)
   .map(r=>({id:'local-'+String(r.body['operacion']),fecha:String(r.body['fecha']??'')??null})).reverse();
 }
 protected readonly ventasLocales=computed(()=>this.offline.pendingSales().filter(s=>s.clienteId===String(this.cliente())));
 protected readonly documentosVisibles=computed(()=>{
  const oficiales=this.listado()?.documentos??[];
  if(this.paginaDocumentos()!==1)return oficiales;
  const locales=this.ventasLocales().map(s=>({id:s.id,tipo:s.tipo,numero:'',fecha:s.fecha,observaciones:null,resolucion:null,local:true,issue:s.issue,
   lineas:s.lineas.map(p=>({...p,documento:null,documentoTipo:null,documentoNumero:null,fecha:p.ingreso,saldo_verificable:true})),
  } satisfies Documento));
  return [...locales,...oficiales];
 });
 protected readonly camposMedidas=CAMPOS_MEDIDAS;
 protected readonly opcionesDocumento=[{value:'remision',label:'Remisión'},{value:'factura',label:'Factura'}];
 protected readonly opcionesModalidad=[{value:'talla',label:'Por talla o presentación'},{value:'a_medida',label:'Por confeccionar, sobre medidas'}];
 protected readonly tipoVenta=signal('remision');
 protected readonly tipoVinculo=signal('factura');
 protected readonly tomandoMedidas=signal<number|null>(null);
 protected readonly guardandoMedidas=signal(false);
 protected readonly cargandoMedidas=signal(false);
 protected readonly errorMedidas=signal('');
 protected readonly avisoMedidas=signal('');
 private medidasConsulta=0;
 private readonly fechaMedida=new Intl.DateTimeFormat('es-CO',{dateStyle:'medium',timeZone:'UTC'});
 protected readonly opcionesProductos=computed(()=>this.catalogo().map(p=>({value:p.id,label:p.referencia+' · '+p.nombre})));
 protected readonly opcionesMedidas=computed(()=>this.medidas().map((m,i)=>({value:m.id,
  label:(m.fecha?this.fechaMedida.format(new Date(m.fecha+'T00:00:00Z')):'Sin fecha registrada')+(m.id.startsWith('local-')?'':' · N.º '+m.id)+(i===0&&m.fecha?' · Más reciente':''),
  searchText:m.fecha??''
 })));
 protected readonly opcionesTallas=computed(()=>new Map(this.catalogo().map(p=>[p.id,p.stock.map(t=>({value:t.talla,label:t.talla+' · '+t.cantidad+' disponibles'}))])));
 protected readonly error=signal('');
 protected readonly estado=signal('');
 protected readonly ocupado=signal(false);
 protected readonly cargando=signal(false);
 protected readonly nueva=signal(false);
 // Oculto por ahora; los pedidos históricos siguen disponibles en Gestión de pedidos.
 protected readonly mostrarPedidosSinDocumento=false;
 protected readonly vincular=signal<string|null>(null);
 protected get fechaHoy(){return hoyColombia();}
 protected readonly borrador=signal<Borrador[]>([]);
 protected readonly abono=signal('');
 protected readonly metodoAbono=signal<PaymentMethod|null>(DEFAULT_PAYMENT_METHOD);
 protected readonly importes=computed(()=>new Map(this.borrador().map(l=>{
  const producto=this.producto(l.producto);
  const unitario=producto ? centavos(producto.precio) : null;
  const descuento=centavos(l.descuento);
  const bruto=unitario!==null&&Number.isInteger(l.cantidad)&&l.cantidad>0&&l.cantidad<=999
      ?unitario*BigInt(l.cantidad):null;
  const invalido=descuento===null||bruto!==null&&(descuento>bruto||bruto>99999999999999n);
  return [l.id,{unitario,bruto,descuento,invalido,neto:bruto!==null&&!invalido?bruto-descuento!:null}] as const;
 })));
 protected readonly resumen=computed(()=>{
  const lineas=[...this.importes().values()];
  const bruto=lineas.reduce((n,l)=>n+(l.bruto??0n),0n);
  const rebaja=lineas.reduce((n,l)=>n+(l.invalido?0n:l.descuento??0n),0n);
  const total=bruto-rebaja, abono=centavos(this.abono());
  const completo=lineas.length>0&&lineas.every(l=>l.neto!==null);
  return {bruto,rebaja,total,completo,abono,errorAbono:abono===null||completo&&abono>total, saldo:abono!==null&&abono<=total?total-abono:null};
 });
 protected readonly controlInvalido=signal('');
 protected readonly modoHistorial=signal<'todas'|'pendientes'>('todas');
 protected readonly paginaSaldos=signal(1);
 protected readonly porPaginaSaldo=10;
 protected readonly pendientes=computed(()=>this.saldoVentas()?.detalle ?? []);
 protected readonly saldosVisibles=computed(()=>paginate(this.pendientes(),this.paginaSaldos(),this.porPaginaSaldo));
 protected readonly cobro=signal<PedidoConSaldo|null>(null);
 protected readonly montoCobro=signal('');
 protected readonly metodoCobro=signal<PaymentMethod|null>(DEFAULT_PAYMENT_METHOD);
 protected readonly guardandoCobro=signal(false);
 protected readonly errorCobro=signal('');
 protected readonly pendienteVerificacion=signal(false);
 private movimiento: {pedido:string; monto:string; metodo:string; saldo:string; operacion:string}|null=null;
 private secuencia=0;
 private pedidoClave='';
 private consulta=0;
 constructor(){effect(()=>{const id=this.cliente();this.listado.set(null);this.paginaDocumentos.set(1);this.paginaAnteriores.set(1);this.paginaConfecciones.set(1);this.nueva.set(false);this.vincular.set(null);this.medidasConfirmadas.set([]);this.tomandoMedidas.set(null);this.avisoMedidas.set('');this.pedidoClave='';this.modoHistorial.set('todas');this.paginaSaldos.set(1);
  this.cobro.set(null);this.pendienteVerificacion.set(false);this.movimiento=null;
  });
  effect(()=>{
   const id=this.cliente(),abierto=this.detalleAbierto(),tamano=this.pageSize();
   this.offline.saleSync();
   untracked(()=>{
    if(abierto&&this.listado()?.paginacion?.documentos.registrosPorPagina!==tamano) {
     this.paginaDocumentos.set(1);this.paginaConfecciones.set(1);this.paginaAnteriores.set(1);
    }
    void this.cargar(id,abierto);
   });
  });
  effect(()=>{
   const pedido=this.pedidoSaldo();
   if(!pedido)return;
   const indice=this.pendientes().findIndex(p=>p.id===pedido);
   if(indice<0)return;
   this.modoHistorial.set('pendientes');
   this.paginaSaldos.set(Math.floor(indice/this.porPaginaSaldo)+1);
   afterNextRender(()=>{
    const fila=document.getElementById('saldo-pedido-'+pedido);
    fila?.focus({preventScroll:true});
    fila?.scrollIntoView({block:'center'});
   },{injector:this.injector});
  });
 }
 private mensaje(e:unknown){this.error.set(e instanceof HttpErrorResponse&&typeof e.error?.error==='string'?e.error.error:'No se pudo completar la operación.');}
 protected cambiarPagina(tipo:'documentos'|'anteriores'|'confecciones',pagina:number){
  (tipo==='documentos'?this.paginaDocumentos:tipo==='confecciones'?this.paginaConfecciones:this.paginaAnteriores).set(pagina);
  void this.cargar();
 }
 protected async cargar(id=this.cliente(),abierto=this.detalleAbierto()){
  if(!id)return;
  const sec=++this.consulta;
  const params:Record<string,string|number>=abierto?{paginaDocumentos:this.paginaDocumentos(),paginaAnteriores:this.paginaAnteriores(),paginaConfecciones:this.paginaConfecciones(),porPagina:this.pageSize()}:{soloResumen:'1'};
  this.cargando.set(true);
  try{
   const r:Historial=String(id).startsWith('local-') ?
    {saldoVentas:{pendiente:'0',cantidad:0,porConciliar:0},documentos:[],confecciones:[],anteriores:[],totalDocumentos:0,totalConfecciones:0,totalAnteriores:0,siguiente:null,siguienteAnterior:null}
    : await firstValueFrom(this.http.get<Historial>(this.base+'/clientes/'+id,{params}));
   if(sec!==this.consulta)return;
   if(abierto)this.listado.set(r);
   this.saldoCliente.set(r.saldoVentas?{id,saldo:r.saldoVentas}:null);
   if(abierto&&r.paginacion){
    this.paginaDocumentos.set(r.paginacion.documentos.paginaActual);
    this.paginaConfecciones.set(r.paginacion.confecciones.paginaActual);
    this.paginaAnteriores.set(r.paginacion.anteriores.paginaActual);
   }
  }catch(e){if(sec===this.consulta){this.saldoCliente.set(null);this.mensaje(e);}}finally{if(sec===this.consulta)this.cargando.set(false);}
 }
 private readonly injector=inject(Injector);
 private readonly saldosVentas=viewChild<ElementRef<HTMLElement>>('saldosVentas');
 verPendientes():void{
  this.modoHistorial.set('pendientes');
  afterNextRender(()=>this.saldosVentas()?.nativeElement.scrollIntoView({block:'start'}),{injector:this.injector});
 }
 protected readonly saldoPorPedido=computed(()=>new Map(this.pendientes().map(p=>[p.id,p])));
 protected seleccionarCobro(p:PedidoConSaldo):void {
  if(p.id.startsWith('local-')||this.guardandoCobro()||this.pendienteVerificacion())return;
  const indice=this.pendientes().findIndex(x=>x.id===p.id);
  if(indice<0)return;
  this.paginaSaldos.set(Math.floor(indice/this.porPaginaSaldo)+1);
  this.modoHistorial.set('pendientes');
  this.prepararCobro(p);
  afterNextRender(()=>document.getElementById('saldo-pedido-'+p.id)?.scrollIntoView({block:'center'}),
    {injector:this.injector});
 }
 protected puedeCobrar(p:PedidoConSaldo):boolean{
  if(p.id.startsWith('local-'))return false;
  return this.auth.canManage('pedidos') &&
    ['pedido','pendiente','en confección','listo','terminado','termidado','entregado'].includes(p.estado?.trim().toLowerCase()??'');
 }
 protected prepararCobro(p:PedidoConSaldo):void{
  if(!this.puedeCobrar(p)||this.guardandoCobro()||this.pendienteVerificacion())return;
  this.cobro.set(p);this.montoCobro.set(p.saldo);this.metodoCobro.set(DEFAULT_PAYMENT_METHOD);
  this.errorCobro.set('');this.estado.set('');this.movimiento=null;
 }
 protected async registrarCobro():Promise<void>{
  const p=this.cobro(), metodo=this.metodoCobro();
  if(!p||!metodo||this.guardandoCobro()||!this.puedeCobrar(p))return;
  const monto=centavos(this.montoCobro()), saldo=centavos(p.saldo);
  if(monto===null||saldo===null||monto<=0n||monto>saldo){
   this.errorCobro.set('Ingresa un monto mayor a cero y no superior al saldo del pedido.');return;
  }
  const cliente=this.cliente();
  this.errorCobro.set('');this.guardandoCobro.set(true);
  try{
   if(!this.movimiento){
    const aprobado=await this.confirm.ask({title:'Registrar pago del pedido #'+p.numero,
     message:'Confirma que recibiste '+new Intl.NumberFormat('es-CO',{style:'currency',currency:'COP'}).format(Number(monto)/100)+' para este pedido. No cambia su estado de entrega.',
     confirmLabel:'Registrar pago',tone:'warning'});
    if(!aprobado||cliente!==this.cliente())return;
    const tipo=String(await this.metodos.methodId(metodo));
    this.movimiento={pedido:p.id,monto:decimal(monto),metodo:tipo,saldo:decimal(saldo),operacion:crypto.randomUUID().replaceAll('-','')};
   }
   const {pedido,monto:valor,metodo:tipo,operacion,saldo:saldoEsperado}=this.movimiento;
   await firstValueFrom(this.http.post(environment.apiUrl+'/pedidos-productos/clientes/'+cliente+'/'+pedido+'/movimientos',
    {accion:'abono',monto:valor,metodo:tipo,operacion,saldo_esperado:saldoEsperado}));
   if(cliente!==this.cliente())return;
   this.movimiento=null;this.cobro.set(null);this.pendienteVerificacion.set(false);
   this.estado.set('Pago registrado para el pedido #'+p.numero+'.');
   await this.cargar(cliente);
   this.paginaSaldos.update(n=>Math.min(n,Math.max(1,Math.ceil(this.pendientes().length/this.porPaginaSaldo))));
  }catch(e){
   if(cliente!==this.cliente())return;
   if(isOfflinePending(e)){this.movimiento=null;this.cobro.set(null);this.pendienteVerificacion.set(false);this.estado.set(pendingMessage);return;}
   if(this.movimiento && (!(e instanceof HttpErrorResponse)||e.status===0||e.status>=500)){
    this.pendienteVerificacion.set(true);
    this.errorCobro.set('No se pudo confirmar el pago. Reintenta el mismo registro para evitar duplicarlo.');
   }else{
    this.movimiento=null;this.pendienteVerificacion.set(false);
    this.errorCobro.set(e instanceof HttpErrorResponse && typeof e.error?.error==='string'?e.error.error:'No se pudo registrar el pago.');
    if(e instanceof HttpErrorResponse && (e.status===400 || e.status===409)) await this.cargar(cliente);
   }
  }finally{this.guardandoCobro.set(false);}
 }
 private readonly tituloVenta=viewChild<ElementRef<HTMLElement>>('tituloVenta');

 abrirVenta():void{
  if(!this.auth.canManage('pedidos'))return;
  const enfocar=()=>{
   const titulo=this.tituloVenta()?.nativeElement;
   titulo?.scrollIntoView({block:'center'});
   titulo?.focus({preventScroll:true});
  };
  if(this.nueva()){enfocar();return;}
  void this.iniciar();
  afterNextRender(enfocar,{injector:this.injector});
 }

 private async iniciar(){
  this.tipoVenta.set('remision');this.abono.set('');this.metodoAbono.set(DEFAULT_PAYMENT_METHOD);this.error.set('');this.estado.set('');this.errorMedidas.set('');this.avisoMedidas.set('');this.tomandoMedidas.set(null);this.controlInvalido.set('');this.borrador.set([]);this.agregar();this.nueva.set(true);
  try{
   const [p]=await Promise.all([firstValueFrom(this.http.get<Producto[]>(this.base+'/catalogo')),this.recargarMedidas()]);
   this.catalogo.set(p);
  }catch(e){this.mensaje(e);}
 }
 private async recargarMedidas(){
  const cliente=this.cliente(), consulta=++this.medidasConsulta;
  this.cargandoMedidas.set(true);
  this.errorMedidas.set('');
  try{
   const r=String(cliente).startsWith('local-') ? {medidas:[]} : await firstValueFrom(this.http.get<{medidas:{id:string;fecha:string|null}[]}>(environment.apiUrl+'/medidas-clientes/'+cliente));
   if(this.cliente()===cliente&&consulta===this.medidasConsulta)this.medidasConfirmadas.set(r.medidas);
  }catch{
   if(this.cliente()===cliente&&consulta===this.medidasConsulta)this.errorMedidas.set('No se pudieron consultar las medidas. Inténtalo de nuevo.');
  }finally{if(consulta===this.medidasConsulta)this.cargandoMedidas.set(false);}
 }
 protected reintentarMedidas(){void this.recargarMedidas();}
 protected abrirMedidas(linea:number){
  if(this.tomandoMedidas()!==null||this.guardandoMedidas())return;
  this.errorMedidas.set('');this.avisoMedidas.set('');this.tomandoMedidas.set(linea);
 }
 protected cerrarMedidas(){this.tomandoMedidas.set(null);this.errorMedidas.set('');}
 protected async registrarMedidas(toma:HTMLFieldSetElement,linea:number){
  if(this.guardandoMedidas()||this.tomandoMedidas()!==linea)return;
  const datos=new Map<string,string>();
  for(const campo of toma.querySelectorAll<HTMLInputElement|HTMLTextAreaElement>('input,textarea')){
   if(!campo.reportValidity())return;
   datos.set(campo.dataset['campo']??'',campo.value.trim());
  }
  const fecha=datos.get('fecha')??'';
  const dimensiones=Object.fromEntries(this.camposMedidas.map(([key])=>[key,datos.get(key)??'']).filter(([,v])=>v));
  if(!Object.keys(dimensiones).length){this.errorMedidas.set('Ingresa al menos una medida.');return;}
  this.errorMedidas.set('');this.guardandoMedidas.set(true);
  const cliente=this.cliente();
  try{
   const r=await firstValueFrom(this.http.post<{id:string}>(environment.apiUrl+'/medidas-clientes/'+cliente,{fecha,dimensiones,observaciones:datos.get('nota')??''}));
   if(this.cliente()!==cliente)return;
   this.medidasConfirmadas.update(rows=>[{id:r.id,fecha},...rows.filter(m=>m.id!==r.id)]);
   this.cambiar(linea,{medida:r.id});
   this.cerrarMedidas();this.avisoMedidas.set('Medidas guardadas y seleccionadas para el producto.');
   await this.recargarMedidas();
  }catch(e){
   if(this.cliente()===cliente&&isOfflinePending(e)){
    const op=(e as HttpErrorResponse).error.operacion;
    if(typeof op==='string'){this.cambiar(linea,{medida:'local-'+op});this.cerrarMedidas();this.avisoMedidas.set('Medidas guardadas y seleccionadas para el producto.');return;}
   }
   if(this.cliente()===cliente)this.errorMedidas.set(e instanceof HttpErrorResponse && typeof e.error?.error==='string'? e.error.error:'No se pudieron guardar las medidas.');
  }finally{this.guardandoMedidas.set(false);}
 }
 protected agregar(){this.borrador.update(b=>[...b,{id:++this.secuencia,producto:'',cantidad:1,modalidad:'talla',talla:'',medida:'',prevista:siguienteDiaHabil(),hora:HORA_ENTREGA_SUGERIDA,observaciones:'',descuento:''}]);}
 protected cambiar(id:number,c:Partial<Borrador>){if(this.controlInvalido().endsWith('-'+id))this.controlInvalido.set('');this.borrador.update(b=>b.map(l=>l.id===id?{...l,...c}:l));}
 protected cambiarModalidad(id:number,modalidad:string){
  if(modalidad!=='talla'&&modalidad!=='a_medida')return;
  this.cambiar(id,{modalidad,talla:'',medida:''});
  if(this.tomandoMedidas()===id)this.cerrarMedidas();
 }
 protected iniciarVinculo(id:string){this.tipoVinculo.set('factura');this.vincular.set(id);}
 protected quitar(id:number){if(this.tomandoMedidas()===id)this.cerrarMedidas();this.borrador.update(b=>b.filter(l=>l.id!==id));}
 protected producto(id:string){return this.catalogo().find(p=>p.id===id);}
 protected pesos(importe:bigint|null){return importe===null?null:Number(importe)/100;}
 protected resumenDocumento(doc:Documento){
  let total=0n,pagado=0n,verificado=doc.lineas.length>0;
  for(const p of doc.lineas){
   const valor=p.valor===null?null:centavos(p.valor),descuento=centavos(p.descuento??'0');
   if(valor===null||descuento===null||descuento>valor)return {total:null,pagado:null,saldo:null};
   const pago=centavos(p.pagado??'0');
   total+=valor-descuento;pagado+=pago??0n;
   if(!p.saldo_verificable||pago===null||pago>valor-descuento)verificado=false;
  }
  return {total:this.pesos(total),pagado:this.pesos(pagado),saldo:verificado?this.pesos(total-pagado):null};
 }
 protected faseConfeccion(estado:string|null){
  const e=estado?.trim().toLowerCase();
  if(e==='listo'||e==='terminado'||e==='termidado')return 'Listo';
  if(e==='en confección'||e==='en proceso'||e==='en taller'||e==='confeccion'||e==='confección')return 'En confección';
  return 'Pendiente';
 }
 protected nombreDocumento(tipo:string){return tipo==='factura'?'Factura':'Remisión';}
 protected async guardar(form:HTMLFormElement){
  if(this.ocupado()||this.tomandoMedidas()!==null)return;
  for(const l of this.borrador()){
   const control=!this.producto(l.producto)?'compra-prod-'+l.id
    :l.modalidad==='a_medida'&&!this.medidas().some(m=>m.id===l.medida)?'compra-medida-'+l.id
    :l.modalidad==='talla'&&!this.opcionesTallas().get(l.producto)?.some(t=>t.value===l.talla)?'compra-talla-'+l.id:null;
   if(control){
    this.controlInvalido.set(control);
    form.querySelector<HTMLElement>('#'+control)?.focus();
    return;
   }
  }
  this.controlInvalido.set('');
  const resumen=this.resumen(), metodo=this.metodoAbono();
  if(!resumen.completo||resumen.errorAbono||resumen.abono===null||resumen.abono>0n&&!metodo){
   this.error.set('Revisa los valores: el descuento no puede superar el subtotal ni el abono superar el total.');
   return;
  }
  const data=Object.fromEntries(new FormData(form)), cliente=this.cliente();
  const lineas=this.borrador().map(l=>({...l,
   descuento:decimal(centavos(l.descuento)!),
   precioEsperado:this.producto(l.producto)!.precio,
   productoReferencia:this.producto(l.producto)!.referencia,
   productoNombre:this.producto(l.producto)!.nombre,
   observaciones:l.modalidad==='a_medida'?l.observaciones.trim():undefined
  }));
  this.error.set('');this.ocupado.set(true);
  try{
   const mensaje=resumen.abono>0n
    ?'Se registrará el abono junto con la venta. Las prendas por talla se descontarán del inventario.'
    :'Las prendas por talla se descontarán del inventario. Las prendas a confeccionar no descontarán existencias.';
   if(!await this.confirm.ask({title:'Registrar venta',message:mensaje,confirmLabel:'Registrar venta',tone:'warning'}))return;
   const abono=resumen.abono>0n&&metodo ? {monto:decimal(resumen.abono),metodo:String(await this.metodos.methodId(metodo))} : undefined;
   if(!this.pedidoClave)this.pedidoClave=Array.from(crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,'0')).join('');
   const r=await firstValueFrom(this.http.post<{id:string;numero:string}>(this.base+'/clientes/'+cliente,{...data,lineas,abono,operacion:this.pedidoClave,clienteNombre:this.clienteNombre()}));
   this.ventaRegistrada.emit();this.pedidoClave='';this.nueva.set(false);this.estado.set('Venta registrada: '+this.nombreDocumento(String(data['tipo']))+' '+r.numero+'.');this.paginaDocumentos.set(1);await this.cargar(cliente);
  }catch(e){if(isOfflinePending(e)){this.pedidoClave='';this.nueva.set(false);this.estado.set(pendingMessage);return;}if(e instanceof HttpErrorResponse&&e.status>=400&&e.status<500)this.pedidoClave='';this.mensaje(e);}finally{this.ocupado.set(false);}
 }
 protected async asociar(form:HTMLFormElement,pedido:string){
  if(this.ocupado())return;
  this.ocupado.set(true);this.error.set('');
  try{await firstValueFrom(this.http.post(this.url+'/vincular',{...Object.fromEntries(new FormData(form)),pedido}));this.vincular.set(null);this.estado.set('Documento asociado sin modificar el inventario.');this.paginaDocumentos.set(1);await this.cargar();}
  catch(e){this.mensaje(e);}finally{this.ocupado.set(false);}
 }
}

import { AuthService } from '../../core/auth/auth.service';
import { DateHolidaysDirective } from '../../shared/components/date-picker-dialog/date-holidays.directive';
import { DatePipe } from '@angular/common';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, ElementRef, Injector, afterNextRender, computed, inject, signal, viewChild } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';

type Tipo = 'factura' | 'remision';
type Serie = {id:number; tipo:Tipo; prefijo:string; resolucion:string|null; desde:string; hasta:string; inicial:string; final:string; digitos:number; siguiente:string};
type Parametros = {series:Serie[]; base:{tipo:Tipo;prefijo:string;siguiente:string}[];hoy:string};

@Component({
  selector: 'app-series-documentos',
  imports:[DateHolidaysDirective, DatePipe],
  templateUrl:'./series-documentos.html',
  styleUrl:'./series-documentos.css'
})
export class SeriesDocumentos {
  private readonly http=inject(HttpClient);
 protected readonly auth=inject(AuthService);
  private readonly injector=inject(Injector);
  private readonly editorTitle=viewChild<ElementRef<HTMLElement>>('editorTitle');
  private readonly url=environment.apiUrl+'/series-documentos';
  protected readonly data=signal<Parametros|null>(null);
  protected readonly tipo=signal<Tipo>('factura');
  protected readonly abiertas=computed(()=>this.data()?.series.filter(s=>s.tipo===this.tipo())??[]);
  protected readonly base=computed(()=>this.data()?.base.find(s=>s.tipo===this.tipo()));
  protected readonly apertura=signal(false);
  protected readonly editando=signal<Serie|null>(null);
  protected readonly conDocumentos=computed(()=>{
    const serie=this.editando();
    return !!serie&&BigInt(serie.siguiente)>BigInt(serie.inicial);
  });
  protected readonly cargando=signal(false);
  protected readonly guardando=signal(false);
  protected readonly error=signal('');
  protected readonly confirmacion=signal('');
  protected readonly ejemplo=signal('');
  constructor(){void this.cargar();}
  protected async cargar(){
    this.cargando.set(true);
    try{this.data.set(await firstValueFrom(this.http.get<Parametros>(this.url)));}
    catch(err){this.fallo(err);}
    finally{this.cargando.set(false);}
  }
  protected cambiarTipo(tipo:Tipo){
    if(this.guardando())return;
    this.tipo.set(tipo);this.cancelar();this.confirmacion.set('');
  }
  protected abrir(){
    this.error.set('');this.confirmacion.set('');this.editando.set(null);this.apertura.set(true);
    this.ejemplo.set(this.numero(this.base()?.prefijo??'',this.base()?.siguiente??'1',6));
    this.enfocarEditor();
  }
  protected editar(s:Serie){
    this.error.set('');this.confirmacion.set('');this.apertura.set(false);this.editando.set(s);
    this.ejemplo.set(this.numero(s.prefijo,s.inicial,s.digitos));
    this.enfocarEditor();
  }
  private enfocarEditor(){
    afterNextRender(()=>{
      const titulo=this.editorTitle()?.nativeElement;
      titulo?.scrollIntoView({block:'nearest'});
      titulo?.focus({preventScroll:true});
    },{injector:this.injector});
  }
  protected cancelar(){this.apertura.set(false);this.editando.set(null);this.error.set('');}
  protected numero(prefijo:string,n:string,digitos:number){return prefijo+String(n).padStart(digitos,'0');}
  protected actualizarEjemplo(form:HTMLFormElement){
    const d=new FormData(form), n=String(d.get('inicial')??''), p=String(d.get('prefijo')??'').trim().toUpperCase(), w=Number(d.get('digitos'));
    this.ejemplo.set(/^[1-9]\d{0,11}$/.test(n)&&Number.isInteger(w)&&w>=1&&w<=12&&p ? this.numero(p,n,w):'');
  }
  protected estado(s:Serie){
    const hoy=this.data()?.hoy??'';
    return s.desde>hoy?'Programada':s.hasta!==null&&s.hasta<hoy?'Vencida':BigInt(s.siguiente)>BigInt(s.final)?'Agotada':'Vigente';
  }
  protected async guardar(form:HTMLFormElement){
    if(this.guardando())return;
    const campos=Object.fromEntries(new FormData(form)), edicion=this.editando();
    const cambios={...campos,hasta:campos['hasta']||null,digitos:Number(campos['digitos'])};
    this.guardando.set(true);this.error.set('');this.confirmacion.set('');
    try{
      await firstValueFrom(edicion
        ?this.http.patch(this.url+'/'+edicion.id,cambios)
        :this.http.post(this.url,{...cambios,tipo:this.tipo()}));
      this.cancelar();this.confirmacion.set(edicion?'Cambios guardados.':'Período registrado.');
      await this.cargar();
    }catch(err){this.fallo(err);}
    finally{this.guardando.set(false);}
  }
  private fallo(err:unknown){
    this.error.set(err instanceof HttpErrorResponse && typeof err.error?.error==='string' ? err.error.error:'No se pudo completar la operación.');
  }
}

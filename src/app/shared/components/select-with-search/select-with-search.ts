import { Component, ElementRef, Injector, afterNextRender, computed, inject, input, model, signal, viewChild } from '@angular/core';

type Opcion = {value:string;label:string;searchText?:string};
const normalizar = (s:string) => s.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();

@Component({
  selector:'app-select-with-search',
  templateUrl:'./select-with-search.html',
  styleUrl:'./select-with-search.css',
  host:{'(document:click)':'fuera($event)','(focusout)':'perderFoco($event)'}
})
export class SelectWithSearch {
  readonly controlId=input.required<string>();
  readonly options=input.required<Opcion[]>();
  readonly value=model.required<string>();
  readonly searchLabel=input('Buscar');
  readonly placeholder=input('Seleccionar');
  readonly alwaysSearch=input(false);
  readonly invalid=input(false);
  readonly disabled=input(false);
  protected readonly conBusqueda=computed(()=>this.alwaysSearch()||this.options().length>8);
  protected readonly abierto=signal(false);
  protected readonly query=signal('');
  protected readonly activo=signal(-1);
  protected readonly seleccionado=computed(()=>this.options().find(o=>o.value===this.value()));
  protected readonly listaId=computed(()=>this.controlId()+'-opciones');
  private readonly host=inject(ElementRef<HTMLElement>);
  private readonly injector=inject(Injector);
  private readonly boton=viewChild<ElementRef<HTMLButtonElement>>('boton');
  private readonly entrada=viewChild<ElementRef<HTMLInputElement>>('entrada');
  private readonly lista=viewChild<ElementRef<HTMLElement>>('lista');
  protected readonly idActivo=computed(()=>this.resultados()[this.activo()] ? this.listaId()+'-'+this.activo() : null);
  protected readonly resultados=computed(()=>{
    const tokens=normalizar(this.query()).split(/\s+/).filter(Boolean);
    return this.options().filter(o=>tokens.every(t=>normalizar(o.label+' '+(o.searchText??'')).includes(t)));
  });

  protected abrirOCerrar(){
    if(this.disabled())return;
    if(this.abierto()){this.cerrar();return;}
    this.query.set('');
    const i=this.options().findIndex(o=>o.value===this.value());
    this.activo.set(i<0&&this.options().length?0:i);
    this.abierto.set(true);
    afterNextRender(()=>{
      if(!this.abierto())return;
      (this.entrada()?.nativeElement ?? this.lista()?.nativeElement)?.focus({preventScroll:true});
      this.mostrarActivo();
    },{injector:this.injector});
  }
  protected filtrar(texto:string){this.query.set(texto);this.activo.set(this.resultados().length?0:-1);}
  protected seleccionar(opcion:Opcion){
    if(opcion.value!==this.value())this.value.set(opcion.value);
    this.cerrar(true);
  }
  protected teclas(e:KeyboardEvent){
    if(e.isComposing || (e.key===' '&&this.conBusqueda()))return;
    switch(e.key){
      case 'ArrowDown': case 'ArrowUp':{
        e.preventDefault();
        const ultima=this.resultados().length-1;
        if(ultima<0)return;
        const paso=e.key==='ArrowDown'?1:-1;
        this.activo.update(i=>Math.min(ultima,Math.max(0,i+paso)));
        this.mostrarActivo();
        break;
      }
      case 'Home': case 'End':
        if(this.conBusqueda())return;
        e.preventDefault();this.activo.set(e.key==='Home'?0:this.resultados().length-1);this.mostrarActivo();break;
      case ' ': case 'Enter':{
        e.preventDefault();
        const opcion=this.resultados()[this.activo()];
        if(opcion)this.seleccionar(opcion);
        break;
      }
      case 'Escape':
        e.preventDefault();e.stopPropagation();this.cerrar(true);
        break;
    }
  }
  protected teclaActivar(e:KeyboardEvent){
    if(e.key!=='ArrowDown'&&e.key!=='ArrowUp')return;
    e.preventDefault();if(!this.abierto())this.abrirOCerrar();
  }
  protected fuera(e:MouseEvent){if(this.abierto()&&!this.host.nativeElement.contains(e.target as Node))this.cerrar();}
  protected perderFoco(e:FocusEvent){if(this.abierto()&&!this.host.nativeElement.contains(e.relatedTarget as Node|null))this.cerrar();}
  private mostrarActivo(){
    const elemento=this.host.nativeElement.ownerDocument.getElementById(this.listaId()+'-'+this.activo());
    elemento?.scrollIntoView({block:'nearest',inline:'nearest'});
  }
  private cerrar(volver=false){
    if(volver)this.boton()?.nativeElement.focus({preventScroll:true});
    this.abierto.set(false);this.query.set('');
  }
}

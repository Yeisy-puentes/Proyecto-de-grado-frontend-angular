import { ApplicationRef, ComponentRef, Directive, ElementRef, EnvironmentInjector, OnDestroy, createComponent, inject } from '@angular/core';
import { DatePickerDialog } from './date-picker-dialog';

@Directive({
  selector:'input[type=date][appFestivos]',
  host:{
    'class':'date-con-festivos',
    'aria-haspopup':'dialog',
    '(click)':'abrir($event)',
    '(keydown)':'teclado($event)'
  }
})
export class DateHolidaysDirective implements OnDestroy {
  private readonly app=inject(ApplicationRef);
  private readonly env=inject(EnvironmentInjector);
  private readonly campo=inject<ElementRef<HTMLInputElement>>(ElementRef).nativeElement;
  private calendario?:ComponentRef<DatePickerDialog>;

  protected teclado(event:KeyboardEvent){
    if((event.altKey&&event.key==='ArrowDown')||event.key==='F4'){
      this.abrir(event);
    }
  }
  protected abrir(event:Event){
    if(this.campo.disabled||this.campo.readOnly||this.calendario)return;
    if(event instanceof MouseEvent && event.detail>0){
      const view=this.campo.ownerDocument.defaultView, rect=this.campo.getBoundingClientRect();
      // Con puntero fino, el icono abre el calendario y el resto deja editar la fecha con el teclado.
      if(view?.matchMedia('(pointer: fine)').matches && event.clientX<rect.right-44)return;
    }
    event.preventDefault();
    const doc=this.campo.ownerDocument;
    const host=doc.createElement('app-date-picker-dialog');
    doc.body.append(host);
    this.campo.focus({preventScroll:true});
    const picker=createComponent(DatePickerDialog,{environmentInjector:this.env,hostElement:host});
    this.calendario=picker;
    picker.setInput('value',this.campo.value||null);
    picker.setInput('min',this.campo.min||null);
    picker.setInput('max',this.campo.max||null);
    picker.setInput('centered',true);
    picker.setInput('allowClear',!this.campo.required);
    picker.instance.dateSelected.subscribe(v=>this.elegir(v));
    picker.instance.cleared.subscribe(()=>this.elegir(''));
    picker.instance.closed.subscribe(()=>this.cerrar());
    this.app.attachView(picker.hostView);
    picker.changeDetectorRef.detectChanges();
  }
  private elegir(value:string){
    if(!this.campo.disabled&&!this.campo.readOnly){
      this.campo.value=value;
      this.campo.dispatchEvent(new Event('input',{bubbles:true}));
      this.campo.dispatchEvent(new Event('change',{bubbles:true}));
    }
    this.cerrar();
  }
  private cerrar(){
    const ref=this.calendario;
    if(!ref)return;
    this.calendario=undefined;
    const host=ref.location.nativeElement as HTMLElement;
    this.app.detachView(ref.hostView);
    ref.destroy();
    host.remove();
  }
  ngOnDestroy(){this.cerrar();}
}

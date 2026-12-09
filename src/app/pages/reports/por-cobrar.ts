import { preferenciaTamanoPagina } from '../../core/utils/tamano-pagina';
import { CurrencyPipe, DatePipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';
import { AuthService } from '../../core/auth/auth.service';
import { urlPage, urlParam } from '../../core/utils/url-state';
import { Pagination } from '../../shared/components/pagination/pagination';

type Tipo = 'todos'|'arreglo'|'pedido';
type Vista = 'todos'|'saldo'|'revisar';
type Fila = {tipo:Exclude<Tipo,'todos'>;id:string;numero:string;clienteId:number;cliente:string;
  detalle:string|null;estado:string|null;fecha:string|null;saldo:string;revisar:number};
type Datos = {resumen:{cantidad:number;total:string;arreglos:number;pedidos:number;revisar:number;totalRevisar:string};
  pagina:number;pageSize:number;items:Fila[]};

@Component({
  selector:'app-por-cobrar',
  imports:[CurrencyPipe,DatePipe,RouterLink,Pagination],
  templateUrl:'./por-cobrar.html', styleUrl:'./por-cobrar.css'
})
export class PorCobrar {
  private readonly http=inject(HttpClient);
  protected readonly acceso=inject(AuthService);
  protected readonly tipo=urlParam<Tipo>('tipoCobro','todos',['todos','arreglo','pedido']);
  protected readonly vista=urlParam<Vista>('vistaCobro','todos',['todos','saldo','revisar']);
  protected readonly q=urlParam('buscarCobro','');
  protected readonly pagina=urlPage('paginaCobro',()=>[this.tipo(),this.vista(),this.q()]);
  protected readonly preferenciaPagina = preferenciaTamanoPagina('por-cobrar');
  protected readonly pageSize = this.preferenciaPagina.tamano;
  protected readonly filtro=computed(()=>({tipo:this.tipo(),vista:this.vista(),q:this.q(),pagina:this.pagina(),porPagina:this.pageSize()}));
  protected readonly tipos=[{id:'todos',label:'Todos'},{id:'arreglo',label:'Arreglos'},{id:'pedido',label:'Pedidos'}] as const;
  protected readonly datos=signal<Datos|null>(null);
  protected readonly cargando=signal(false);
  protected readonly error=signal(false);
  private peticion=0;

  constructor() {
    effect(()=>{const filtro=this.filtro();untracked(()=>void this.cargar(filtro));});
  }
  protected buscar(e:Event) {
    const form=e.currentTarget as HTMLFormElement;
    this.q.set(String(new FormData(form).get('q') ?? '').trim());
  }
  protected async cargar(filtro=this.filtro()) {
    const id=++this.peticion;
    this.cargando.set(true);
    this.error.set(false);
    this.datos.set(null);
    try{
      const respuesta=await firstValueFrom(this.http.get<Datos>(environment.apiUrl+'/reportes/por-cobrar',{params:filtro}));
      if(id!==this.peticion)return;
      if(respuesta.pagina!==this.pagina()){this.pagina.set(respuesta.pagina);return;}
      this.datos.set(respuesta);
    }catch{if(id===this.peticion)this.error.set(true);}
    finally{if(id===this.peticion)this.cargando.set(false);}
  }
  protected puedeAbrir(fila:Fila) {
    return this.acceso.canView('clientes') && (fila.tipo==='arreglo'||this.acceso.canView('pedidos'));
  }
}

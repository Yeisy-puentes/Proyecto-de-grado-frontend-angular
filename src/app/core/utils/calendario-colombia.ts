const fechaColombia = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit',
});
const utc = (year:number, month:number, day:number) => new Date(Date.UTC(year, month-1, day));
const clave = (date:Date) => date.toISOString().slice(0,10);
const sumar = (date:Date, days:number) => utc(date.getUTCFullYear(),date.getUTCMonth()+1,date.getUTCDate()+days);
const alLunes = (date:Date) => sumar(date,(8-date.getUTCDay())%7);

export function hoyColombia(ahora = new Date()): string {
  const parts = Object.fromEntries(fechaColombia.formatToParts(ahora).map(p=>[p.type,p.value]));
  return parts['year']+'-'+parts['month']+'-'+parts['day'];
}

/** Pascua gregoriana: algoritmo Meeus/Jones/Butcher. */
function pascua(year:number): Date {
  const a=year%19, b=Math.floor(year/100), c=year%100, d=Math.floor(b/4), e=b%4;
  const f=Math.floor((b+8)/25), g=Math.floor((b-f+1)/3), h=(19*a+b-d-g+15)%30;
  const i=Math.floor(c/4), k=c%4, l=(32+2*e+2*i-h-k)%7, m=Math.floor((a+11*h+22*l)/451);
  const n=h+l-7*m+114;
  return utc(year,Math.floor(n/31),n%31+1);
}

const cache=new Map<number,Map<string,string[]>>();
/** Festivos nacionales de Colombia: Ley 51 de 1983, artículo 1. */
function festivos(year:number){
  const previo=cache.get(year);
  if(previo)return previo;
  const resultado=new Map<string,string[]>();
  const poner=(date:Date,nombre:string)=>{
    const key=clave(date);
    resultado.set(key,[...(resultado.get(key)??[]),nombre]);
  };
  for(const [mes,dia,nombre] of [
    [1,1,'Año Nuevo'],[5,1,'Día del Trabajo'],[7,20,'Independencia de Colombia'],
    [8,7,'Batalla de Boyacá'],[12,8,'Inmaculada Concepción'],[12,25,'Navidad'],
  ] as const)poner(utc(year,mes,dia),nombre);
  for(const [mes,dia,nombre] of [
    [1,6,'Reyes Magos'],[3,19,'San José'],[6,29,'San Pedro y San Pablo'],
    [8,15,'Asunción de la Virgen'],[10,12,'Día de la Diversidad Étnica y Cultural'],
    [11,1,'Todos los Santos'],[11,11,'Independencia de Cartagena'],
  ] as const)poner(alLunes(utc(year,mes,dia)),nombre);
  const domingo=pascua(year);
  poner(sumar(domingo,-3),'Jueves Santo');
  poner(sumar(domingo,-2),'Viernes Santo');
  poner(alLunes(sumar(domingo,39)),'Ascensión del Señor');
  poner(alLunes(sumar(domingo,60)),'Corpus Christi');
  poner(alLunes(sumar(domingo,68)),'Sagrado Corazón de Jesús');
  cache.set(year,resultado);
  return resultado;
}

export function nombreFestivo(key:string):string|null{
  const year=Number(key.slice(0,4));
  if(!/^\d{4}-\d{2}-\d{2}$/.test(key)||year<1583||year>9999)return null;
  return festivos(year).get(key)?.join(' · ')??null;
}

export type MarcaDiaNoLaborable = { etiqueta: 'Festivo' | 'No laborable'; descripcion: string };

/** Marca visual; no cambia las fechas que el usuario puede seleccionar. */
export function marcaDiaNoLaborable(key:string):MarcaDiaNoLaborable|null{
  if(!/^\d{4}-\d{2}-\d{2}$/.test(key))return null;
  const date=new Date(key+'T00:00:00Z');
  if(!Number.isFinite(+date)||clave(date)!==key)return null;
  const festivo=nombreFestivo(key);
  const domingo=date.getUTCDay()===0;
  if(festivo)return {etiqueta:'Festivo',descripcion:'Festivo: '+festivo+(domingo?' · Domingo no laborable':'')};
  return domingo?{etiqueta:'No laborable',descripcion:'Domingo no laborable'}:null;
}

/** La sugerencia de entrega omite sábados, domingos y festivos nacionales. */
export function siguienteDiaHabil(desde=hoyColombia()):string{
  const [year,month,day]=desde.split('-').map(Number);
  let date=sumar(utc(year,month,day),1);
  while(date.getUTCDay()===0||date.getUTCDay()===6||nombreFestivo(clave(date)))date=sumar(date,1);
  return clave(date);
}
export const HORA_ENTREGA_SUGERIDA='17:30';

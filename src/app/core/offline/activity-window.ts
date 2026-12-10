export const COPY_REFRESH_MS=45_000;
export const COPY_IDLE_MS=5*60_000;
export const CONNECTION_PROBE_MS=15_000;
export function shouldCheckCopy(visible:boolean,lastUse:number,now=Date.now()):boolean{
  return visible&&now-lastUse<COPY_IDLE_MS;
}

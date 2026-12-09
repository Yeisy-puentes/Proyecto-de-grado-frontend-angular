const particulas = new Set(['de', 'del', 'la', 'las', 'los', 'y', 'da', 'do']);
const palabras = (valor: string) => valor.match(/\p{L}[\p{L}\p{M}'’\-]*/gu) ?? [];
const inicial = (palabra?: string) => palabra ? Array.from(palabra.normalize('NFC'))[0] ?? '' : '';

/** Los clientes guardan un solo nombre completo; se infiere el apellido cuando no viene separado. */
export function inicialesCliente(nombre: string): string {
  const [primeraParte, nombres] = nombre.split(',', 2);
  const partes = palabras(primeraParte);
  if (nombres && palabras(nombres).length && partes.length) {
    return (inicial(palabras(nombres)[0]) + inicial(partes.find(p => !particulas.has(p.toLowerCase())) ?? partes[0])).toLocaleUpperCase('es-CO');
  }
  const resto = partes.slice(1).filter(p => !particulas.has(p.toLowerCase()));
  // En nombres de uso colombiano, si hay varios componentes se toman los dos últimos como apellidos.
  const apellido = resto[Math.max(0, resto.length - 2)];
  return (inicial(partes[0]) + inicial(apellido)).toLocaleUpperCase('es-CO') || '?';
}

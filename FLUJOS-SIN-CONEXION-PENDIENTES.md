# Interfajas: flujos operativos sin conexión
Configuración se mantiene visible en el menú (ícono y explicación sin conexión), pero sus controles, credenciales, cuentas, roles y permisos nunca se guardan ni se modifican localmente. El encabezado indica cuándo no hay conexión con el servidor. Mantener el banco sintético; no activar en datos reales antes de cifrar la copia local y la cola con recuperación verificada.

## Implementado
- Navegación y consultas de las pantallas operativas sobre copia preparada con la sesión del rol, incluidos clientes no visitados e Informes.
- Cliente nuevo, arreglo nuevo (incluido el de un cliente aún pendiente), venta y abonos con cola de reintentos. Los cambios de estado y la entrega de Pedidos pasan por su operación transaccional existente y comparan estado y saldo; los envíos directos necesitan servidor.
- La misma tarjeta y ficha de Cartera abre al cliente nuevo antes de sincronizar. Permite editar su alta si aún no se ha intentado enviar y registrar un arreglo desde la misma ficha. Al reconectar se conserva el enlace, se cambia a la referencia definitiva y se asocia el arreglo sin duplicar. Probado en Chrome ficticio, incluidos recarga sin red y reconexión.

- Edición de clientes existentes desde el mismo formulario: la copia local conserva el cambio al recargar; al reconectar se compara con la ficha anterior y un conflicto no sobrescribe datos del servidor.
- La ficha de Medidas permite registrar una toma para un cliente nuevo o existente. La venta a medida puede usar la toma guardada en ese mismo equipo. Chrome verificó el recorrido completo sin conexión y, al reconectar, la venta quedó vinculada al ID real de la toma. Los reintentos no duplican datos. Las ventas sin confirmar aparecen en el historial con un icono y sin numeración oficial.

- Los pedidos de una venta sin conexión se consultan en Trabajos activos, saldos, agenda de confecciones (día, semana y mes), e historial y Gestión de pedidos. Se usa la misma proyección y se reparte el abono una sola vez. Chrome verificó una venta de 48.000 con abono de 20.000 y saldo de 28.000 antes de reconectar; luego quedó una sola venta vinculada a su toma. La ficha provisional del pedido sirve para consultar; las modificaciones dependientes del pedido nuevo aún no están implementadas.

## Criterio de aceptación: mismo flujo con o sin conexión
- Usar las mismas pantallas, acciones, filtros y navegación. Guardar localmente y sincronizar en segundo plano; no exigir un paso manual. Mantener el aviso de conexión en el encabezado. Si un registro espera sincronización, el estado operativo se mantiene y solo se añade un icono discreto con texto accesible y tooltip. No presentar como confirmado un pago o envío aún no confirmado.
- Regresión observada al crear un arreglo sin conexión: aparece como tarjeta separada en la ficha, pero el contador de Trabajos activos sigue en 0 y la agenda no lo muestra en su fecha de entrega. Debe aparecer y contar una sola vez en Trabajos activos, Historial, Arreglos y Agenda (día, semana y mes), respetando filtros, estado de trabajo y permisos, sin numeración oficial inventada. Tras sincronizar debe conservarse un solo registro, ahora con la referencia oficial.
- La excepción acordada es Configuración: visible en el menú con una explicación, solo operable con conexión.

- Verificado en Chrome aislado: el arreglo aún no enviado aparece con su estado normal, icono, detalle, contador y agenda de día y semana. El mes usa la misma lista; queda verificarlo por separado y repetir la prueba de reconexión sin duplicados para este cambio.
- La vista de detalle del arreglo aún no confirmado permite consultar. También permite pasar a Taller y marcar Listo desde la agenda, incluso para un arreglo aún no sincronizado. Quedan edición, baja, entrega y pagos adicionales de arreglos nuevos.

- Historial de ventas muestra los pedidos sin factura o remisión en su paginado normal. Chrome abrió una sola vez un pedido ficticio entregado de 2016 y su detalle con el servidor detenido. La prueba unitaria conserva el abono sin inventar fecha ni método. No se cambió el entorno real de pruebas.

## Números definitivos para etiquetas
- Al habilitar el equipo, se reservan por defecto 40 números de arreglo y 20 de pedido por cuenta en ese navegador; administradores pueden ajustar entre 5 y 100 por tipo. La preparación repone cuando quedan menos de cinco; una venta con varias líneas requiere un número por pedido.
- Se descuenta el número en la misma transacción de IndexedDB que guarda la operación. El servidor verifica cuenta, dispositivo, tipo y reserva, y consume el número en la misma transacción del alta. No reciclar números reservados: pueden existir etiquetas impresas. Puede haber saltos y el orden entre dispositivos no es necesariamente cronológico.
- Si se agotan sin conexión, se pide reconectar antes de registrar, sin crear un número improvisado. Registros locales antiguos que nunca tuvieron número mantienen su comportamiento anterior al sincronizar. Facturas y remisiones reciben folio solo en el servidor al confirmar la venta.
- Verificado en MariaDB y dos perfiles de Chrome ficticios, con caída real del servidor, recarga y reconexión invertida. La migración de backend está aplicada únicamente al contenedor sintético; no publicar ni activar sobre datos reales sin un plan de capacidad, restauración de contador/reservas y cifrado del dispositivo.

## Pruebas de recuperación
- Pasó en Chrome con el servidor aislado realmente detenido y `navigator.onLine` en `true`: registrar 48.000 COP con abono de 20.000 COP, ver el saldo de 28.000 COP, cerrar y reabrir Chrome. Al restaurar solo el servidor se sincronizó sin evento `online`: un documento, un pedido y un abono. Guion: `pruebas/recuperacion-api.cjs`. Solo usa la base sintética y un puerto temporal.
- Pendiente en iPhone real: instalar en la pantalla de inicio, activar el modo y esperar la copia dentro de la app instalada, cerrar y reabrir sin conexión, registrar una operación de prueba y reabrir con conexión. Verificar que se sincroniza sin depender de Background Sync ni de almacenamiento que pudiera tener Safari fuera de la app instalada.

## Pendiente antes de decir «todos los flujos»
- Altas de clientes con resultado incierto; editar tomas de medidas; visibilidad provisional de ventas, confecciones y movimientos en tablero e informes; aplicar movimientos a pedidos nuevos aún no confirmados.
- Edición de arreglos, cambios de estado distintos de Taller/Listo, ajustes de precio, baja y entrega cuando no pasan por un pago; edición/anulación de pagos, de precios y reservas de pedidos; creación/edición/baja de productos e inventario; altas/ediciones/bajas de recordatorios; asociación de documentos.
- Exportes locales (Excel/PDF) y cola de comunicaciones. Los correos solo se entregan tras la reconexión; nunca presentar un envío como confirmado si todavía está pendiente.
- Para cada operación: confirmar permisos en el servidor, evitar duplicados con recibos transaccionales, no sobrescribir un cambio de otro dispositivo y resolver conflictos de forma visible. No encolar a ciegas acciones destructivas o que descuenten stock. Probar cada pantalla con un perfil nuevo, servidor realmente apagado, reintentos, reinicio del navegador y dos sesiones modificando el mismo registro. Probar iPhone y Android antes de publicar.

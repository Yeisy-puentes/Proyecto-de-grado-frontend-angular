# Interfajas: flujos operativos sin conexión
Configuración se mantiene visible en el menú (ícono y explicación sin conexión), pero sus controles, credenciales, cuentas, roles y permisos nunca se guardan ni se modifican localmente. El encabezado indica cuándo no hay conexión con el servidor. Mantener el banco sintético; no activar en datos reales antes de cifrar la copia local y la cola con recuperación verificada.

## Implementado
- Navegación y consultas de las pantallas operativas sobre copia preparada con la sesión del rol, incluidos clientes no visitados e Informes.
- Cliente nuevo, arreglo nuevo (incluido el de un cliente aún pendiente), venta y abonos con cola de reintentos. Los cambios de estado y la entrega de Pedidos pasan por su operación transaccional existente y comparan estado y saldo; los envíos directos necesitan servidor.
- Las fichas de clientes pendientes están visibles desde Cartera, pero sus enlaces definitivos solo aparecen cuando el servidor confirma su ID. Es posible usar ese cliente pendiente para crear un arreglo desde Gestión de Arreglos.

## Pendiente antes de decir «todos los flujos»
- Edición de ficha de clientes y de medidas; alta de medidas y dependencias (pedido con una medida nueva y venta de un cliente recién creado); visibilidad provisional de ventas y movimientos en todas las vistas vinculadas, no solo en la lista de Pedidos.
- Edición de arreglos, cambios de estado, ajustes de precio, baja y entrega cuando no pasan por un pago; edición/anulación de pagos, de precios y reservas de pedidos; creación/edición/baja de productos e inventario; altas/ediciones/bajas de recordatorios; asociación de documentos.
- Exportes locales (Excel/PDF) y cola de comunicaciones. Los correos solo se entregan tras la reconexión; nunca presentar un envío como confirmado si todavía está pendiente.
- Para cada operación: confirmar permisos en el servidor, evitar duplicados con recibos transaccionales, no sobrescribir un cambio de otro dispositivo y resolver conflictos de forma visible. No encolar a ciegas acciones destructivas o que descuenten stock. Probar cada pantalla con un perfil nuevo, servidor realmente apagado, reintentos, reinicio del navegador y dos sesiones modificando el mismo registro. Probar iPhone y Android antes de publicar.

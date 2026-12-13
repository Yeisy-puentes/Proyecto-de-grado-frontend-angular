# Interfajas — Frontend (Angular)

Aplicación web para **Interfajas**, empresa de Neiva (Huila, Colombia) que fabrica y arregla fajas posoperatorias y moldeadoras. Permite llevar en un solo lugar los clientes, los arreglos, los pagos y los reportes del negocio.

🔗 **Versión en línea:** [interfajas.sofuva.com](https://interfajas.sofuva.com)
🔗 **Backend (API REST):** [Proyecto-de-grado-backend-node](https://github.com/Yeisy-puentes/Proyecto-de-grado-backend-node)

> Proyecto de grado de Ingeniería de Software — Fundación Escuela Tecnológica de Neiva (FET), desarrollado en equipo.

## Funcionalidades

- **Inicio de sesión** con JWT, cierre automático al expirar la sesión y recuperación de contraseña por correo.
- **Dashboard** con indicadores y gráficas del negocio.
- **Arreglos**: registro, seguimiento por estados (*Pendiente → En proceso → Listo → Entregado*), abonos y aviso por correo al cliente.
- **Clientes**: búsqueda por cédula, teléfono o nombre, e historial de arreglos y pagos.
- **Agenda** semanal de entregas y recordatorios.
- **Informes** por día, semana o mes, exportables a Excel y PDF.

## Tecnologías

| Área | Herramientas |
|---|---|
| Framework | Angular 22 (componentes *standalone*, *signals*) |
| Lenguaje | TypeScript, HTML, CSS |
| Comunicación con la API | `HttpClient`, *interceptor* que agrega el token JWT |
| Seguridad | *Guard* de rutas, manejo de sesión con JWT |
| Gráficas | Componentes propios (barras, líneas, dona) |

## Estructura

```
src/app/
├── core/        # lógica compartida de la app
│   ├── auth/      # servicio de sesión, guard e interceptor JWT
│   ├── models/    # interfaces de datos (cliente, arreglo, recordatorio...)
│   ├── services/  # comunicación con la API
│   └── utils/     # fechas, textos, errores HTTP
├── layout/      # estructura general: menú lateral y barra superior
├── pages/       # una carpeta por pantalla (login, dashboard, arreglos, clientes, agenda, informes)
└── shared/      # componentes reutilizables (modales, gráficas, paginación, formularios, pipes)
```

## Cómo ejecutarlo

Requisitos: Node.js 20+ y el [backend](https://github.com/Yeisy-puentes/Proyecto-de-grado-backend-node) corriendo en el puerto 3000.

```bash
npm install
npm start          # abre http://localhost:4200
```

- **Desarrollo:** la API se toma de `src/environments/environment.development.ts` (`http://localhost:3000/api`).
- **Producción:** `npm run build` usa `src/environments/environment.ts`, donde la API está en el mismo dominio (`/api`). Para un hosting estático sin servidor Node, usa `npm run build:estatico`.

## Autores

- **Yeisy Dayana Puentes Guzman**
- **Duvan Enrique Perdomo Orjuela**

Estudiantes de Ingeniería de Software, FET.

Con la asesoría técnica de [dfVargasDev](https://github.com/dfVargasDev), ingeniero guía del proyecto.

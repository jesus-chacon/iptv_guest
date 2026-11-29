<!-- codebase-memory-mcp:start -->
For structural codebase exploration, use the installed `codebase-memory` skill.
<!-- codebase-memory-mcp:end -->

# IPTV Guest

IPTV Guest es una herramienta web para gestionar y visualizar una lista IPTV configurada en el servidor. El primer entregable es la base de desarrollo con una pantalla bilingüe que muestra el estado de la API y una conexión SQLite.

## Estructura del repositorio

- `client/` contiene Vue 3, Vue Router, Pinia, Rsbuild, TypeScript, Vue I18n y las librerías `@jcca/share_components` y `@jcca/shared_things`.
- `server/` contiene Node 24, TypeScript, Express, dotenv, `@jcca/shared_things` y SQLite mediante `node:sqlite`.
- El workspace pnpm y su lockfile son comunes. Los comandos de desarrollo y verificación se lanzan desde la raíz.

## Flujo de trabajo

1. Usa las skills del repositorio para explorar el código, diagnosticar errores y aclarar el alcance. `spec` sirve para definir la propuesta, `questions` para comprobar que esté lista y `resume` para resumir las decisiones vigentes.
2. Empieza a editar tras una invocación explícita de `implement`. Conserva las decisiones ya acordadas y limita los cambios a la tarea.
3. Antes de editar, consulta los archivos relevantes, sus convenciones y cualquier `CODE_STYLES.md` que aplique. Usa el grafo de `codebase-memory` para las consultas estructurales y comprueba la cobertura de los archivos que sustenten las conclusiones.
4. Añade tipos, servicios o estado antes de conectar las vistas cuando la funcionalidad los necesite. Incluye estados de carga, vacío y error donde correspondan.
5. Revisa el diff, contrástalo con el alcance acordado e identifica qué comprobaciones requieren ejecución.

El usuario ejecuta la instalación completa y los comandos de arranque, compilación, pruebas, lint, formato y migraciones. Indica el comando desde su directorio y qué resultado necesitas comprobar. La generación del lockfile puede resolverse sin instalar dependencias ni ejecutar scripts de paquetes.

## Cliente

El punto de entrada es `client/src/main.ts`. La estructura sigue las capas de Campanilla.

- `Router` define rutas, guardas y navegación.
- `Views` organiza las pantallas. `Components` contiene la interfaz reutilizable.
- `Modules` contiene los stores de Pinia y el estado compartido.
- `Services` se ocupa de la API y la persistencia del cliente.
- `Definitions` agrupa los tipos y contratos cuando sean necesarios. `Utils` contiene funciones auxiliares y `Plugins` centraliza la configuración transversal.

Las vistas coordinan la interfaz y delegan el acceso a la API y la lógica de dominio. Antes de añadir componentes o estilos propios, consulta las exportaciones, tipos y ejemplos de `@jcca/share_components`. Mantén los textos de la interfaz en los catálogos de Vue I18n para español e inglés.

## Servidor

El punto de entrada es `server/src/index.ts`. Mantén las rutas centradas en HTTP, las consultas SQLite en servicios y los flujos que componen varias operaciones en acciones. Añade validaciones para las entradas cuando corresponda y centraliza la comunicación con proveedores en integraciones.

La fuente IPTV se configurará con `IPTV_SOURCE_FILE`. El JSON distingue M3U y credenciales de proveedor mediante `type`. Mantén la configuración y las credenciales dentro del servidor. Guarda la configuración local sensible y la base de datos en `server/var/` o en una ruta privada configurada mediante el entorno.

## Convenciones de código

- Usa dos espacios, nombres en `camelCase` y punto y coma en TypeScript. Separa los bloques lógicos con una línea en blanco.
- Para componentes Vue nuevos, usa `<script setup lang="ts">`. Agrupa stores, estado local, propiedades calculadas, métodos, observadores y hooks en ese orden cuando existan.
- Usa `camelCase` para props y eventos Vue, conserva la sintaxis estándar de atributos como `aria-*` y separa los elementos hermanos de los templates con una línea en blanco.
- Usa BEM para clases de estilos y reutiliza los componentes y las variables de tema disponibles.

## Despliegue

Docker Compose despliega Nginx y Express en dos contenedores. Nginx sirve el cliente, reenvía `/api` a Express y se conecta a la red externa `proxy` para Nginx Proxy Manager. Consulta el [README](README.md) para el arranque y la configuración.

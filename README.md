# IPTV Guest

Monorepo para importar un catálogo IPTV, consultar sus películas y series en español e inglés y descargar archivos originales en el servidor para reproducirlos en VLC.

## Desarrollo local

Requiere Node.js 24.15 o posterior de la rama 24 y pnpm 12.23.0. El workspace comparte un lockfile y usa el registro `@jcca` configurado en `.npmrc`.

Desde la raíz del repositorio:

```sh
pnpm install --frozen-lockfile
pnpm dev
```

La interfaz está en [http://127.0.0.1:3000](http://127.0.0.1:3000). Rsbuild reenvía `/api` a Express, que escucha en `127.0.0.1:3001`. Puedes comprobar la API en [http://127.0.0.1:3001/api/health](http://127.0.0.1:3001/api/health). Con SQLite disponible responde `200` y `{"status":"ok"}`.

Para iniciar un solo proyecto, usa `pnpm --filter @iptv-guest/client dev` o `pnpm --filter @iptv-guest/server dev`. Los comandos `pnpm typecheck`, `pnpm lint`, `pnpm format:check` y `pnpm build` comprueban o compilan el workspace desde la raíz. `pnpm format` aplica el formato al código.

Para abrir la compilación local, ejecuta `pnpm --filter @iptv-guest/server start` y `pnpm --filter @iptv-guest/client preview` en terminales distintas después de compilar.

## Configuración del servidor

El servidor arranca con valores locales por defecto. Para cambiarlos, copia `server/.env.example` a `server/.env` o define las variables en el entorno del proceso.

| Variable | Valor por defecto | Uso |
| --- | --- | --- |
| `HOST` | `127.0.0.1` | Dirección de escucha de Express |
| `PORT` | `3001` | Puerto de Express |
| `DEBUG_LEVEL` | `INFO` | Nivel de los logs del servidor. Admite `NONE`, `INFO`, `WARN` y `DANGER` |
| `SQLITE_PATH` | `./var/iptv.sqlite` | Archivo SQLite |
| `IPTV_SOURCE_FILE` | Vacío | Ruta al JSON que definirá la fuente IPTV |
| `IPTV_DOWNLOAD_DIR` | `./var/contenido` | Carpeta de archivos descargados |
| `IPTV_CAST_MEDIA_ORIGIN` | Origen del catálogo | Origen alternativo para las URLs de vídeo y subtítulos de Chromecast |

Con los comandos del workspace, las rutas relativas del servidor se resuelven desde `server/`. Si cambias el puerto del servidor, adapta el destino del proxy al arrancar el cliente. Por ejemplo, `API_PROXY_TARGET=http://127.0.0.1:3002 pnpm dev` apunta al puerto 3002.

El servidor registra cada petición HTTP con método, ruta, estado y duración. Los eventos de descarga incluyen el ID del trabajo y el tipo de contenido. Una descarga completada registra también los bytes guardados y el tiempo de transferencia.

### Fuente IPTV

Guarda el JSON en una ruta privada del servidor. Puedes usar `IPTV_SOURCE_FILE=./var/iptv-source.json` para apuntar a un archivo local. Para Xtream, usa un JSON con estos campos:

```json
{
  "type": "credentials",
  "url": "https://proveedor.example/player_api.php",
  "username": "cuenta",
  "password": "contraseña"
}
```

### Importar el catálogo Xtream

Ejecuta este comando desde la raíz:

```sh
pnpm --filter @iptv-guest/server iptv:import
```

El comando importa las categorías, películas, series, temporadas y episodios disponibles para la cuenta. SQLite guarda los identificadores y los metadatos del catálogo. La importación imprime los totales de películas, series, temporadas y episodios. Las credenciales se leen del JSON privado.

Repetir la importación actualiza los registros por identificador y conserva los que hayan desaparecido del proveedor. Si falla una descarga o la escritura, SQLite conserva la última importación completada. El soporte para fuentes `m3u` está previsto para una entrega posterior.

Para comprobar la importación con respuestas de ejemplo y una base temporal, ejecuta `pnpm --filter @iptv-guest/server test:iptv`.

### Descargar películas y episodios

Pulsa **Descargar** en la ficha de una película o junto a un episodio. SQLite guarda la cola y el servidor procesa un archivo a la vez. Puedes salir de la ficha durante la descarga y volver para ver su estado. Si el proceso se reinicia, vuelve a descargar el archivo interrumpido desde el principio.

En la ficha de una serie, **Descargar serie** añade los episodios de todas sus temporadas, incluidos los especiales. **Descargar temporada** añade los de la temporada seleccionada. Cada botón indica cuántos trabajos añadirá o reintentará. La ficha muestra el progreso de la serie y de la temporada por separado.

Los archivos conservan el formato del proveedor. Las películas se guardan en `peliculas/`, y los episodios en `series/<serie>/<temporada>/`, dentro de `IPTV_DOWNLOAD_DIR`.

En la ficha y en el historial de descargas, usa **Reproducir en VLC** para ver el archivo por red o **Descargar al dispositivo** para guardar una copia con el nombre y la extensión del archivo del servidor. **Copiar URL para VLC** permite pegar el enlace en **Abrir ubicación de red** de VLC. El enlace usa la misma dirección desde la que abriste el catálogo.

Para comprobar la cola, la descarga al dispositivo y las peticiones HTTP de rango con un proveedor simulado, ejecuta `pnpm --filter @iptv-guest/server test:downloads` desde la raíz.

### Configurar «Reproducir en VLC»

Instala VLC en el equipo donde abrirás el catálogo. Ejecuta el comando de tu sistema una vez desde la raíz del repositorio. Sustituye `https://iptv.example` por el origen que ves en Chrome, incluidos el esquema y el puerto si aparece.

En macOS, ejecuta en Terminal:

```sh
bash tools/vlc/install-macos.sh https://iptv.example
```

En Windows, ejecuta en Windows PowerShell:

```powershell
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\tools\vlc\windows.ps1 install https://iptv.example
```

Si VLC se instaló fuera de `Program Files` o `Program Files (x86)`, añade la ruta a `vlc.exe` entre comillas como último argumento. El lanzador se registra para tu usuario y abre enlaces de vídeo del origen configurado. Si cambias la dirección del catálogo, vuelve a ejecutar el comando con el nuevo origen.

En Chrome, prueba **Reproducir en VLC** con una película desde su ficha y con un episodio desde el historial. Acepta la confirmación del navegador si aparece y comprueba que VLC reproduce el título seleccionado. Con **Descargar al dispositivo**, comprueba que el archivo se guarda con su nombre y extensión. Puedes usar **Copiar URL para VLC** si el lanzador todavía no está configurado.

### Reproducir en Chromecast

En Chrome, abre por HTTPS la ficha de una película o episodio con la descarga MKV o MP4 completada. Pulsa **Enviar a Chromecast**, elige la pista de audio y los subtítulos y pulsa **Reproducir en Chromecast**. Chrome y el Chromecast deben estar en la misma red local.

El servidor necesita `ffprobe` y `ffmpeg` en el PATH. Para convertir vídeo, FFmpeg debe incluir el codificador `libx264`. Cuando el original ya sirve para Cast se reutiliza. En los demás casos, el servidor prepara un MP4 con el audio elegido, convierte solo las pistas incompatibles y guarda el resultado en `IPTV_DOWNLOAD_DIR/.cast`. Los archivos preparados ocupan espacio adicional. El original sigue disponible para VLC.

Los subtítulos de texto se convierten a WebVTT y se pueden cambiar durante la reproducción. Si eliges una pista gráfica PGS o VobSub, se integra en el vídeo al prepararlo. Para cambiar el audio o cambiar o quitar una pista gráfica, elige otra pista y vuelve a enviar el vídeo.

Con Nginx Proxy Manager, comprueba que Chrome confíe en el certificado del catálogo y que el Chromecast pueda resolver el nombre local y abrir la URL del archivo. Si el Chromecast rechaza el certificado autofirmado, puedes probar un origen alternativo accesible desde la red local. Configúralo en `IPTV_CAST_MEDIA_ORIGIN` con esquema, host y puerto. El proxy de ese origen debe servir las rutas de medios `/api/downloads/<id>/cast/<clave>/video.mp4` y `/api/downloads/<id>/cast/<clave>/<pista>.vtt` con sus cabeceras CORS y peticiones de rango.

Desde la raíz, ejecuta `pnpm --filter @iptv-guest/server test:cast` con FFmpeg disponible para verificar la reproducción directa de MP4, la preparación de MKV, la selección de audio y la entrega HTTP de vídeo y subtítulos.

## Despliegue

Docker Compose arranca la web en Nginx y la API en Express. Requiere Docker Compose 2.24 o posterior, acceso al registro `@jcca` desde Docker durante la compilación y la red externa `proxy` compartida con Nginx Proxy Manager.

Desde la raíz del repositorio en el servidor, ejecuta:

```sh
docker compose up -d --build
docker compose ps
```

En Nginx Proxy Manager, configura un Proxy Host para el dominio del catálogo con esquema `http`, destino `iptv-guest-web` y puerto `80`. Activa HTTPS en ese Proxy Host para usar Chromecast. Nginx sirve la interfaz y reenvía las peticiones `/api` por la red del proyecto de Compose. Abre `/descargas` directamente y comprueba que `/api/health` devuelva `200` con `{"status":"ok"}` en el mismo dominio.

Compose monta `server/var/` en la API, donde quedan SQLite, las descargas y la caché de Chromecast al recrear el contenedor. Para usar Xtream, guarda el JSON privado en `server/var/iptv-source.json` y establece `IPTV_SOURCE_FILE=./var/iptv-source.json` en `server/.env`. Compose fija `HOST` y `PORT` para la comunicación con Nginx. Usa rutas dentro de `./var/` si personalizas la ubicación de SQLite o de las descargas.

Después de arrancar la API con la fuente configurada, importa el catálogo desde la raíz:

```sh
docker compose exec iptv-guest-api node dist/Scripts/ImportIptv.js
```

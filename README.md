# IPTV Guest

Importa un catálogo IPTV de Xtream, busca películas y series y guarda las descargas en tu servidor. Puedes ver una vista previa en el navegador o reproducir los archivos descargados en el navegador, VLC y Chromecast. La interfaz está disponible en español e inglés.

## Configurar Xtream

Desde la raíz del repositorio, prepara la configuración del servidor.

```sh
mkdir -p server/var
cp -i server/.env.example server/.env
```

Guarda los datos de tu proveedor en `server/var/iptv-source.json`. Sustituye la URL y las credenciales de ejemplo.

```json
{
  "type": "credentials",
  "url": "https://proveedor.example/player_api.php",
  "username": "tu_usuario",
  "password": "tu_contraseña"
}
```

En `server/.env`, establece esta ruta.

```dotenv
IPTV_SOURCE_FILE=./var/iptv-source.json
```

Guarda el JSON fuera del control de versiones. El importador admite cuentas Xtream con credenciales. La importación de listas M3U aún no está disponible.

## Arranque local

Necesitas Node.js 24.15 o posterior de la rama 24, pnpm 12.23.0 y acceso al registro de paquetes `@jcca` configurado en [`.npmrc`](.npmrc). Para reproducir o previsualizar en el navegador y usar Chromecast, instala `ffmpeg` y `ffprobe` en el servidor. FFmpeg debe incluir `libx264` para convertir vídeo.

Desde la raíz del repositorio, instala las dependencias, importa el catálogo y arranca la aplicación.

```sh
pnpm install --frozen-lockfile
pnpm --filter @iptv-guest/server iptv:import
pnpm dev
```

Abre [http://localhost:3002](http://localhost:3002). La API escucha en `127.0.0.1:3001` y el cliente le reenvía `/api`. Comprueba el arranque en [/api/health](http://localhost:3002/api/health). Debe devolver `{"status":"ok"}`.

Para actualizar el catálogo, repite `pnpm --filter @iptv-guest/server iptv:import`. El comando muestra el progreso y los totales importados.

## Uso

- **Buscar.** Elige Películas o Series. Puedes buscar por título, filtrar por categoría y cambiar el orden.
- **Vista previa.** En películas y episodios MP4 o MKV, pulsa **Vista previa**, elige audio y subtítulos y reproduce. Puedes saltar a cualquier punto del vídeo sin guardarlo como descarga. El proveedor debe admitir peticiones HTTP de rango.
- **Descargar.** Usa **Descargar** para un título o episodio, o **Descargar serie** y **Descargar temporada** para añadir varios episodios a la cola. En **Descargas** puedes seguir el progreso, cancelar trabajos y reintentar desde **Historial**.
- **Reproducir una descarga.** Usa **Ver en el navegador** para MP4 o MKV. Con **Descargar al dispositivo** puedes guardar una copia en el formato original.

### VLC

Pulsa **Copiar URL para VLC** y pega el enlace en **Abrir ubicación de red** de VLC. Para que **Reproducir en VLC** abra la aplicación directamente, instala VLC y registra el lanzador una vez en el equipo cliente. Sustituye `https://iptv.example` por la dirección desde la que abres el catálogo, incluido el puerto si aparece.

macOS, desde la raíz del repositorio.

```sh
bash tools/vlc/install-macos.sh https://iptv.example
```

Windows, en PowerShell desde la raíz del repositorio.

```powershell
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\tools\vlc\windows.ps1 install https://iptv.example
```

Si Windows no encuentra VLC, añade la ruta a `vlc.exe` como último argumento entre comillas.

### Chromecast

Abre el catálogo por HTTPS en Chrome y conecta el equipo y el Chromecast a la misma red. Desde la ficha de una descarga MP4 o MKV, pulsa **Enviar a Chromecast**, elige audio y subtítulos y pulsa **Reproducir en Chromecast**.

El Chromecast debe poder acceder a las URLs de vídeo y subtítulos. Si necesita otro origen de red, configúralo con `IPTV_CAST_MEDIA_ORIGIN`. El servidor prepara las pistas incompatibles y guarda los archivos resultantes en `.cast`, dentro de la carpeta de descargas.

## Docker Compose

Necesitas Docker Compose 2.24 o posterior y acceso al registro `@jcca` durante la compilación. La imagen de la API incluye FFmpeg y ffprobe.

1. Completa la configuración de Xtream. Si la red externa `proxy` todavía no existe, créala con `docker network create proxy`.
2. Revisa el montaje `/mnt/Share/iptv` en [`compose.yml`](compose.yml). Si usas un disco externo, sustituye esa ruta y define `IPTV_DOWNLOAD_DIR=./var/content` en `server/.env`. Para guardar las descargas en `server/var/contenido`, quita la línea del montaje externo y conserva el valor por defecto.
3. Arranca los servicios e importa el catálogo desde la raíz del repositorio.

```sh
docker compose up -d --build
docker compose ps
docker compose exec api node dist/Scripts/ImportIptv.js
```

Abre [http://localhost:8001](http://localhost:8001) en el servidor o usa su dirección desde otro equipo. Con Nginx Proxy Manager en la red `proxy`, configura un Proxy Host HTTPS con destino `http://iptv-guest-web:80`. La aplicación carece de autenticación integrada. Restringe el acceso al proxy y al puerto publicado si el servidor está expuesto fuera de tu red privada.

El montaje `server/var/` conserva la base SQLite y la configuración al recrear los contenedores. Las descargas y la caché quedan en el montaje correspondiente a `IPTV_DOWNLOAD_DIR`.

## Configuración adicional

Consulta [`server/.env.example`](server/.env.example) para ver todos los valores por defecto. Las rutas relativas se resuelven desde `server/`.

| Variable | Uso |
| --- | --- |
| `SQLITE_PATH` | Base SQLite. Por defecto, `./var/iptv.sqlite`. |
| `IPTV_DOWNLOAD_DIR` | Carpeta de descargas. Por defecto, `./var/contenido`. |
| `IPTV_CAST_MEDIA_ORIGIN` | Origen alternativo accesible desde Chromecast, con esquema y sin ruta. |
| `API_PROXY_TARGET` | Destino del proxy de desarrollo del cliente. Cámbialo al arrancar el cliente si cambias `PORT` en la API. |

## Desarrollo

`client/` contiene la interfaz Vue. `server/` contiene la API Express, SQLite y la integración con Xtream.

Ejecuta las comprobaciones desde la raíz del repositorio.

```sh
pnpm typecheck
pnpm lint
pnpm format:check
pnpm build
pnpm --filter @iptv-guest/server test:iptv
pnpm --filter @iptv-guest/server test:downloads
pnpm --filter @iptv-guest/server test:cast
pnpm --filter @iptv-guest/server test:preview
```

Las pruebas de Chromecast y vista previa requieren FFmpeg y ffprobe.

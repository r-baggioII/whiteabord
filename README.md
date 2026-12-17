# WhiteBoard

Pizarra infinita inspirada en Miro. Hay dos versiones con las mismas funciones y el mismo formato de archivo (`.wboard`):

- **Web** (`web/`): HTML + JavaScript puro, sin compilación. Tiene cuentas de usuario, varios tableros por persona y tableros compartidos que se editan entre varias personas en tiempo real.
- **Escritorio** (`whiteboard/`): Python + PySide6 (Qt).

## Versión web

```bash
./serve.sh               # sirve web/ en http://localhost:8765 y abre el navegador
```

- Al entrar aparece la pantalla de **login**. La primera vez, registrate con tu email y una contraseña. El ojo al lado del campo muestra la contraseña mientras la escribís, y *¿Olvidaste tu contraseña?* te manda un email para elegir una nueva.
- Después ves **tus tableros** y los que otras personas **compartieron con vos**. Cada tablero se guarda solo mientras trabajás.
- **Compartir**: dentro de un tablero, tocá *Compartir* y escribí el email de la otra persona. Puede ser alguien que todavía no tiene cuenta: va a ver el tablero cuando se registre con ese email. Todas las personas con acceso pueden editar a la vez. Se ven los cursores y las caras de quién está conectado, y cada cambio aparece en vivo para los demás. *Deshacer* deshace solo tus cambios.
- *Menú → Descargar copia* guarda un `.wboard`. *Menú → Reemplazar con un archivo* carga un `.wboard` en el tablero abierto (también los de la versión de escritorio).

### Tests

Los tests usan [Playwright](https://playwright.dev): abren la página real en modo local, sin Supabase, y prueban desde las funciones del modelo hasta los flujos completos (registrarse, dibujar, guardar, papelera).

```bash
npm install
npx playwright install chromium   # la primera vez
npm test
```

Sin instalar nada, con Docker:

```bash
docker run --rm --ipc=host -v "$PWD:/app" -w /app mcr.microsoft.com/playwright:v1.66.0-noble \
  sh -c 'npm ci && npx playwright test'
```

Con `WB_BASE_URL=https://…` los tests corren contra esa dirección en lugar de levantar un servidor local.

### Modo local y modo Supabase

- **Sin configurar nada** la app funciona en **modo local**: las cuentas y los tableros quedan guardados solo en ese navegador. La colaboración funciona entre pestañas del mismo navegador. Sirve para probar, no para usar con otras personas.
- **Con Supabase** (gratis para empezar) las cuentas y los tableros quedan en una base de datos, y se colabora entre computadoras. Supabase da el login, la base de datos y el tiempo real; Vercel solo sirve la página.

### Publicar en Vercel con Supabase

1. **Supabase.** Creá un proyecto en [supabase.com](https://supabase.com).
2. **Base de datos.** En *SQL Editor → New query*, pegá el contenido de [`supabase/schema.sql`](supabase/schema.sql) y tocá *Run*. Crea las tablas, los permisos (cada persona ve solo sus tableros y los compartidos con ella) y la autorización del tiempo real. Si actualizás la app, volvé a ejecutarlo: no borra datos y agrega lo nuevo (por ejemplo, la papelera).
3. **Confirmación de email.** En *Authentication → Sign In / Providers → Email*:
   - Para probar rápido, desactivá *Confirm email*: así se entra apenas te registrás.
   - Si la dejás activada, en *Authentication → URL Configuration* poné la dirección de tu app de Vercel como *Site URL*, para que el link del email vuelva a la app.
   - **Recuperar la contraseña** (*¿Olvidaste tu contraseña?* en el login) también manda un email con un link que vuelve a la app: configurá la *Site URL* igual, aunque no uses la confirmación. Al abrir el link aparece el formulario para elegir una contraseña nueva.
   - El servidor de email que trae Supabase de fábrica manda pocos emails por hora y solo a los miembros del equipo del proyecto. Para que les lleguen a todas las personas, configurá un SMTP propio en *Authentication → Emails → SMTP Settings*.
4. **Claves.** En *Project Settings → API Keys* (o *Data API*), copiá la **Project URL** y la clave **anon / publishable**. Esa clave es pública por diseño: lo que protege los datos son los permisos del paso 2.
5. **Vercel.** Subí esta carpeta a un repositorio de GitHub. En Vercel, elegí *Add New → Project* e importá el repositorio. El archivo `vercel.json` ya configura todo: publica `web/` y, en cada deploy, `scripts/build-config.mjs` escribe `web/js/config.js` con las claves.
6. **Variables de entorno.** En *Environment Variables* agregá `SUPABASE_URL` y `SUPABASE_ANON_KEY` con los valores del paso 4, y tocá *Deploy*. Si después las cambiás, hacé *Redeploy*.

Para probar con Supabase en tu computadora, completá a mano `supabaseUrl` y `supabaseAnonKey` en `web/js/config.js`, corré `./serve.sh` y agregá `http://localhost:8765` en *Authentication → URL Configuration → Redirect URLs*.

### Canal en vivo en Cloudflare (opcional, recomendado para varias personas)

Lo que se ve en vivo (cursores, arrastres y cambios) pasa por defecto por Supabase Realtime. El plan gratis de Supabase permite 2 millones de mensajes por mes y 100 por segundo, y cuenta cada mensaje una vez por cada persona que lo recibe: con varias personas editando juntas se agota rápido. La carpeta [`realtime/`](realtime/) tiene un servidor chico para Cloudflare (Worker + Durable Object) que hace lo mismo y en el plan gratis permite unos 2 millones de mensajes por **día**, contando solo los que entran. Los tableros, las cuentas y los permisos siguen en Supabase: Cloudflare solo reenvía los mensajes, y antes de dejar entrar a alguien le pregunta a Supabase si tiene acceso al tablero.

1. **Publicar el servidor** (una sola vez, desde una terminal):
   ```bash
   cd realtime
   npm install
   npx wrangler login     # abre el navegador para autorizar tu cuenta de Cloudflare
   npx wrangler deploy
   ```
   La primera vez, Cloudflare te pide elegir un subdominio `workers.dev`. Al terminar muestra la dirección del servidor, por ejemplo `https://whiteboard-realtime.tu-subdominio.workers.dev`. Si cambiás de proyecto de Supabase, actualizá `SUPABASE_URL` y `SUPABASE_ANON_KEY` en [`realtime/wrangler.jsonc`](realtime/wrangler.jsonc) y volvé a correr `npx wrangler deploy`.
2. **Conectar la página.** En Vercel, agregá la variable `REALTIME_URL` con esa dirección y hacé *Redeploy*. En el log del build tiene que aparecer `config.js: canal en vivo en https://…`. Sin la variable, la app vuelve a usar Supabase Realtime.

Para probarlo en tu computadora: `cd realtime && npx wrangler dev` levanta el servidor en `http://localhost:8787`; poné esa dirección en `realtimeUrl` de `web/js/config.js`.

**Límites de este prototipo**

- Si dos personas escriben en la misma figura al mismo tiempo, queda el texto de la última que termina.
- Las imágenes se guardan dentro del tablero. Muchas imágenes grandes hacen más lento el guardado.
- Todas las personas invitadas pueden editar: todavía no hay un permiso de "solo lectura".
- La versión de escritorio no tiene cuentas, pero abre los `.wboard` descargados de la web.

| Archivo | Contenido |
|---|---|
| `web/js/shell.js` | Login, lista de tableros, compartir, conexión en tiempo real |
| `web/js/backend.js` | Cuentas, tableros y tiempo real: Supabase (con Cloudflare opcional) o modo local |
| `web/js/config.js` | Datos de Supabase (vacío = modo local) |
| `web/js/util.js` | Constantes, colores, geometría |
| `web/js/icons.js` | Biblioteca de íconos por categoría (trazos SVG) |
| `web/js/model.js` | Elementos, texto, hit-testing, serialización |
| `web/js/render.js` | Dibujo en el canvas |
| `web/js/app.js` | Editor: interacción, historial, sincronización de cambios, portapapeles |
| `supabase/schema.sql` | Tablas, permisos y tiempo real para Supabase |
| `vercel.json`, `scripts/build-config.mjs` | Configuración del deploy en Vercel |
| `realtime/` | Canal en vivo en Cloudflare (opcional): Worker + Durable Object |
| `tests/`, `playwright.config.mjs` | Tests de la versión web |

## Versión de escritorio

```bash
./run.sh                 # abre la app (la primera vez crea .venv e instala PySide6)
./run.sh tablero.wboard  # abre un tablero
./install.sh             # la agrega al menú de aplicaciones
```

## Qué incluye

- **Lienzo infinito** con cuadrícula de puntos. Arrastrá el fondo con el botón izquierdo para moverte y usá la rueda del mouse para hacer zoom donde está el puntero (también Ctrl +/−). Espacio+arrastrar, el botón central y la herramienta Mano también mueven el lienzo.
- **Selección y grupos**: Shift+clic suma elementos a la selección y Shift+arrastrar el fondo los elige con un recuadro. Ctrl+G los agrupa (se seleccionan y se mueven juntos) y Ctrl+Shift+G los separa; también desde el menú flotante o el clic derecho.
- **Figuras**: rectángulo, rectángulo redondeado, elipse, rombo y triángulo. Hacé clic para crearlas con tamaño estándar o arrastrá para elegir el tamaño (Shift = proporciones iguales).
- **Notas adhesivas** (24 colores) y **texto libre**. Doble clic o Enter sobre cualquier figura para escribir; Esc o clic afuera para terminar. El cuadro de texto se agranda desde cualquier tirador, como las figuras.
- **Menú flotante del texto**: al seleccionar algo con texto aparece, encima, un menú corto con tipografía (10 a elegir), tamaño, negrita (Ctrl+B), alineación (izquierda, centro, derecha o justificado), viñetas y colores. En una lista con viñetas, Enter agrega otra y Enter en una vacía la termina. Las tipografías se cargan de Google Fonts; sin conexión se ve la de respaldo.
- **Flechas entre figuras**: arrastrá desde uno de los puntos azules de una figura, desde **cualquier punto de su borde** (el cursor cambia a una cruz y aparece un punto azul) o con la herramienta Conector. Si la soltás sobre el borde de otra figura queda enganchada en ese punto; si la soltás en el medio, sale sola del lado que mira a la otra. Una figura puede tener todas las flechas que quieras, de entrada y de salida, y varias flechas entre las mismas dos figuras se dibujan separadas. Arrastrando el extremo de una flecha la movés por el borde o la llevás a otra figura. Pueden ser **curvas**, **rectas** o **en ángulo**, continuas o **punteadas**, con el **grosor** y las puntas que quieras. Al hacer clic en una flecha aparece un **menú flotante** junto a ella para cambiar la forma, las puntas, el trazo, el grosor y el color, escribirle un **texto** (botón *T*) o borrarla. También se escribe sobre una flecha con doble clic. Para darle otro recorrido, arrastrá los **puntos de quiebre**: con la flecha seleccionada aparece un puntito en el medio de cada tramo, y al arrastrarlo la flecha se "corta" en ese lugar y pasa a tener un tramo más (curvo, recto o en ángulo, según la forma elegida). Doble clic en un punto de quiebre lo quita; clic derecho → *Quitar los puntos de quiebre* los saca todos.
- **Biblioteca de íconos** (botón del panel izquierdo o tecla I): Kubernetes, contenedores, IA/ML (con *Agent skill* para las skills de los agentes), seguridad y autenticación, nube e infraestructura, GitHub (repositorio, pull request, merge, fork, issue, Actions, release…) y desarrollo de software (con *Developer*). Buscá por nombre y hacé clic, o arrastrá el ícono al lienzo. Cada ícono es una figura con etiqueta editable, así que las flechas se enganchan igual. Son dibujos genéricos, no logos oficiales: si necesitás un logo, arrastralo como imagen.
- Las flechas curvas, en ángulo y punteadas, los puntos de quiebre, los puntos de conexión, el menú de flechas y los íconos solo existen en la versión web. En la de escritorio, esas flechas se ven rectas y los íconos como rectángulos con su etiqueta (si guardás el tablero desde ahí, quedan convertidos en rectángulos).
- **Lápiz** para dibujar a mano alzada.
- **Imágenes**: pegalas (Ctrl+V), arrastralas al lienzo o usá Insertar → Imagen.
- **Estilo**: color de relleno, color y grosor del borde, color, tamaño y negrita del texto. Sin nada seleccionado, el estilo que elijas se aplica a los elementos nuevos.
- Mover, redimensionar con tiradores, selección múltiple con recuadro, traer al frente o enviar al fondo, duplicar, copiar, cortar y pegar, y deshacer o rehacer.
- **Guardar y abrir** tableros `.wboard` (JSON con las imágenes incluidas) y **exportar a PNG**. En la web, los tableros se guardan solos en tu cuenta; en la versión de escritorio, al iniciar se reabre el último tablero.

Para ver todos los atajos andá a Ayuda → Atajos de teclado.

### Estructura (escritorio)

| Archivo | Contenido |
|---|---|
| `whiteboard/items.py` | Elementos: figuras con texto, imágenes, conectores y trazos |
| `whiteboard/scene.py` | Herramientas, creación, historial (deshacer), serialización y exportación |
| `whiteboard/view.py` | Lienzo: cuadrícula, zoom, paneo, teclado y arrastrar y soltar |
| `whiteboard/window.py` | Ventana: barras, menús, archivos y portapapeles |
| `whiteboard/widgets.py` | Íconos dibujados por código y selector de color |

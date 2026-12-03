# WhiteBoard

Pizarra infinita inspirada en Miro. Hay dos versiones con las mismas funciones y el mismo formato de archivo (`.wboard`):

- **Web** (`web/`): HTML + JavaScript puro, sin compilación. Tiene cuentas de usuario, varios tableros por persona y tableros compartidos que se editan entre varias personas en tiempo real.
- **Escritorio** (`whiteboard/`): Python + PySide6 (Qt).

## Versión web

```bash
./serve.sh               # sirve web/ en http://localhost:8765 y abre el navegador
```

- Al entrar aparece la pantalla de **login**. La primera vez, registrate con tu email y una contraseña.
- Después ves **tus tableros** y los que otras personas **compartieron con vos**. Cada tablero se guarda solo mientras trabajás.
- **Compartir**: dentro de un tablero, tocá *Compartir* y escribí el email de la otra persona. Puede ser alguien que todavía no tiene cuenta: va a ver el tablero cuando se registre con ese email. Todas las personas con acceso pueden editar a la vez. Se ven los cursores y las caras de quién está conectado, y cada cambio aparece en vivo para los demás. *Deshacer* deshace solo tus cambios.
- *Menú → Descargar copia* guarda un `.wboard`. *Menú → Reemplazar con un archivo* carga un `.wboard` en el tablero abierto (también los de la versión de escritorio).

### Modo local y modo Supabase

- **Sin configurar nada** la app funciona en **modo local**: las cuentas y los tableros quedan guardados solo en ese navegador. La colaboración funciona entre pestañas del mismo navegador. Sirve para probar, no para usar con otras personas.
- **Con Supabase** (gratis para empezar) las cuentas y los tableros quedan en una base de datos, y se colabora entre computadoras. Supabase da el login, la base de datos y el tiempo real; Vercel solo sirve la página.

### Publicar en Vercel con Supabase

1. **Supabase.** Creá un proyecto en [supabase.com](https://supabase.com).
2. **Base de datos.** En *SQL Editor → New query*, pegá el contenido de [`supabase/schema.sql`](supabase/schema.sql) y tocá *Run*. Crea las tablas, los permisos (cada persona ve solo sus tableros y los compartidos con ella) y la autorización del tiempo real.
3. **Confirmación de email.** En *Authentication → Sign In / Providers → Email*:
   - Para probar rápido, desactivá *Confirm email*: así se entra apenas te registrás.
   - Si la dejás activada, en *Authentication → URL Configuration* poné la dirección de tu app de Vercel como *Site URL*, para que el link del email vuelva a la app.
4. **Claves.** En *Project Settings → API Keys* (o *Data API*), copiá la **Project URL** y la clave **anon / publishable**. Esa clave es pública por diseño: lo que protege los datos son los permisos del paso 2.
5. **Vercel.** Subí esta carpeta a un repositorio de GitHub. En Vercel, elegí *Add New → Project* e importá el repositorio. El archivo `vercel.json` ya configura todo: publica `web/` y, en cada deploy, `scripts/build-config.mjs` escribe `web/js/config.js` con las claves.
6. **Variables de entorno.** En *Environment Variables* agregá `SUPABASE_URL` y `SUPABASE_ANON_KEY` con los valores del paso 4, y tocá *Deploy*. Si después las cambiás, hacé *Redeploy*.

Para probar con Supabase en tu computadora, completá a mano `supabaseUrl` y `supabaseAnonKey` en `web/js/config.js`, corré `./serve.sh` y agregá `http://localhost:8765` en *Authentication → URL Configuration → Redirect URLs*.

**Límites de este prototipo**

- Si dos personas escriben en la misma figura al mismo tiempo, queda el texto de la última que termina.
- Las imágenes se guardan dentro del tablero. Muchas imágenes grandes hacen más lento el guardado.
- Todas las personas invitadas pueden editar: todavía no hay un permiso de "solo lectura".
- La versión de escritorio no tiene cuentas, pero abre los `.wboard` descargados de la web.

| Archivo | Contenido |
|---|---|
| `web/js/shell.js` | Login, lista de tableros, compartir, conexión en tiempo real |
| `web/js/backend.js` | Cuentas, tableros y tiempo real: Supabase o modo local |
| `web/js/config.js` | Datos de Supabase (vacío = modo local) |
| `web/js/util.js` | Constantes, colores, geometría |
| `web/js/icons.js` | Biblioteca de íconos por categoría (trazos SVG) |
| `web/js/model.js` | Elementos, texto, hit-testing, serialización |
| `web/js/render.js` | Dibujo en el canvas |
| `web/js/app.js` | Editor: interacción, historial, sincronización de cambios, portapapeles |
| `supabase/schema.sql` | Tablas, permisos y tiempo real para Supabase |
| `vercel.json`, `scripts/build-config.mjs` | Configuración del deploy en Vercel |

## Versión de escritorio

```bash
./run.sh                 # abre la app (la primera vez crea .venv e instala PySide6)
./run.sh tablero.wboard  # abre un tablero
./install.sh             # la agrega al menú de aplicaciones
```

## Qué incluye

- **Lienzo infinito** con cuadrícula de puntos, zoom (Ctrl+rueda, Ctrl +/−) y paneo (rueda, Espacio+arrastrar, botón central o herramienta Mano).
- **Figuras**: rectángulo, rectángulo redondeado, elipse, rombo y triángulo. Hacé clic para crearlas con tamaño estándar o arrastrá para elegir el tamaño (Shift = proporciones iguales).
- **Notas adhesivas** y **texto libre**. Doble clic o Enter sobre cualquier figura para escribir; Esc o clic afuera para terminar.
- **Flechas entre figuras**: pasá el mouse sobre una figura y arrastrá desde uno de sus puntos azules (o usá la herramienta Conector). Al soltar sobre otra figura, o cerca de su borde, la flecha queda enganchada y sigue a las dos figuras cuando las movés. Pueden ser **curvas**, **rectas** o **en ángulo**, continuas o **punteadas**, con el **grosor** y las puntas que quieras. Al hacer clic en una flecha aparece un **menú flotante** junto a ella para cambiar la forma, las puntas, el trazo, el grosor y el color, o borrarla.
- **Biblioteca de íconos** (botón del panel izquierdo o tecla I): Kubernetes, contenedores, IA/ML, seguridad y autenticación, nube e infraestructura y desarrollo de software. Buscá por nombre y hacé clic, o arrastrá el ícono al lienzo. Cada ícono es una figura con etiqueta editable, así que las flechas se enganchan igual. Son dibujos genéricos, no logos oficiales: si necesitás un logo, arrastralo como imagen.
- Las flechas curvas, en ángulo y punteadas, los puntos de conexión, el menú de flechas y los íconos solo existen en la versión web. En la de escritorio, esas flechas se ven rectas y los íconos como rectángulos con su etiqueta (si guardás el tablero desde ahí, quedan convertidos en rectángulos).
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

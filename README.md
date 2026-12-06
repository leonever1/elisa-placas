# Hoja de trabajo ELISA

Aplicativo en español para registrar placas de 96 pocillos de dengue NS1 e IgM. La hoja relaciona el código de cada muestra con su pocillo, sus lecturas y las repeticiones dentro de una corrida. Se puede guardar la ficha editable y preparar la impresión o el PDF. Esta edición para compartir se basa en la versión 27 del proyecto.

## Probar la hoja

En el paquete descargable, abre **Hoja-ELISA.html** en Chrome o Edge. Puedes probar la hoja sin instalar dependencias. Elige un ensayo, introduce un código ficticio en un pocillo libre y repítelo en otro para ver cómo se muestra la repetición. Usa **Guardar ficha editable** y luego **Abrir ficha guardada** para recuperar la corrida.

## Componentes

| Carpeta | Contenido |
| --- | --- |
| web | Hoja de trabajo, bandeja de capturas, interfaz móvil y registro de kits con documentos PDF |
| extension | Extensión de Chrome que abre la hoja de una instalación |
| worker | Rutas del servidor para recibir, cotejar y gestionar fotos del lector y documentos de kits |
| scripts | Compilación, validación del archivo generado y demostración local |

## Ejecutar desde el código fuente

Se requiere Node.js 20 o posterior y Python 3 con las dependencias de requirements-build.txt. Desde la raíz del proyecto, con el entorno de Python activado, ejecuta los comandos siguientes.

```sh
python -m pip install -r requirements-build.txt
node scripts/build.mjs
node scripts/validate-artifact.mjs
node scripts/demo.mjs
```

Abre **http://localhost:8787** en la computadora. La compilación también genera la hoja independiente en `dist/Hoja-ELISA.html` y la extensión en `dist/extension-elisa.zip`. En Windows, si tu intérprete se llama `python`, ejecuta primero `$env:PYTHON="python"` en PowerShell.

## Capturas, kits y conexión desde el celular

El servidor de demostración escucha en la propia computadora. Para que el celular y la extensión apunten a otra instalación, configura `APP_ORIGIN` con su origen HTTPS antes de compilar. El enlace, el QR y la extensión empaquetada se generan con esa dirección. El QR de localhost solo sirve para identificar la configuración local.

La captura compartida y los documentos guardados necesitan el almacenamiento privado `BUCKET` de la instalación. La lectura de imágenes con IA requiere además la variable de servidor `OPENAI_API_KEY`. El Worker original recibe la identidad mediante la cabecera `oai-authenticated-user-id`. Activa `TRUSTED_IDENTITY_PROXY=true` exclusivamente en un despliegue donde un proxy autentique a cada usuario, sobrescriba esa cabecera y sea el único punto de acceso al Worker. La demo local tiene las rutas de datos deshabilitadas.

La distribución contiene código y recursos gráficos genéricos. Las corridas, fotografías del lector, firmas y documentos de kits se incorporan durante el uso. Para una demostración pública, utiliza ejemplos ficticios. El seguimiento integral desde la recepción de la muestra hasta la emisión del informe es una mejora propuesta.

## Créditos

El módulo de PDF incluye pdf-lib y su licencia MIT en `web/vendor/pdf-lib.LICENSE.md`.

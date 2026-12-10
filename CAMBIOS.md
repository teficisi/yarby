# Yarby · qué cambió y qué tienes que hacer

Versión del 10 de diciembre de 2026.

---

## 1. LA BASE DE DATOS YA ESTÁ LISTA

El SQL de `sql/01_seguridad_y_arreglos.sql` **ya se aplicó** en tu proyecto
el 10 de diciembre. Comprobado después de correrlo:

| Qué | Estado |
|---|---|
| `v_pagos` con `security_invoker=on` | ✅ |
| `anon` ya no lee `v_pagos`, `pagos` ni `perfiles` (401) | ✅ |
| Columnas `texto_crudo` y `hash_notificacion` | ✅ |
| Índices únicos contra pagos duplicados | ✅ |
| Trigger `trg_proteger_rol_y_estado` | ✅ |
| Tabla `notificaciones_descartadas` + su política | ✅ |
| Funciones `registrar_pago_noti` y `restablecer_contrasena` | ✅ |

La alerta **CRÍTICO · Vista del definidor de seguridad** desapareció sola
del panel de Supabase.

El archivo se puede volver a correr sin romper nada, por si alguna vez
tienes que rehacer el proyecto.

### Falta esto, a mano en el panel de Supabase

1. **Authentication → Providers → Email → apaga "Allow new users to sign up".**
   Hoy está encendido: cualquier persona en internet puede crearse una cuenta
   en tu proyecto sin que tú te enteres.
2. **Authentication → Providers → Email → deja "Confirm email" apagado.**
   Los correos son internos (`@example.com`) y nunca llegaría nada.

---

## 2. Lo que pediste

| Cambio | Dónde quedó |
|---|---|
| Botón **Noti** naranja | Tarjeta de pago. Abre la notificación tal como llegó del celular |
| Botón **Consultar** rojo → WhatsApp | Abre `wa.me/51919739851` con el mensaje escrito |
| Banner **Bienvenido!!** con QR | Pantalla de Pagos, en los tres roles |
| Imagen navideña de los cuatro | Login |
| Tabla **Registro de Asesores** | Pantalla de Asesores, con Editar / Eliminar / Actualizar |

### El número de WhatsApp
Está en `js/config.js`, en `WHATSAPP_CONSULTA`. Si mañana cambia, se cambia
ahí y en ningún otro sitio.

El mensaje lleva monto, canal, remitente y hora. **No lleva el código de
seguridad a propósito**: ese código es con el que se verifica al cliente, y
mandarlo por WhatsApp lo saca del sistema y lo deja en un chat.

### La columna "Contraseña" del diseño no se pudo hacer
Supabase guarda las contraseñas cifradas. Nadie puede leerlas, ni tú ni yo ni
Supabase. Para que ese ojito funcionara habría que guardar la contraseña en
texto plano, que es justo la peor idea posible en un sistema de pagos.

En su lugar la columna se llama **Acceso** y tiene un botón **Restablecer**:
genera una contraseña nueva, la muestra **una sola vez** en pantalla grande,
y la anterior deja de servir. Resuelve el caso real ("se me olvidó") sin
guardar nada en claro.

---

## 3. Lo que arreglé de los problemas que encontramos

| Problema | Qué se hizo |
|---|---|
| 🔴 `v_pagos` abierta a cualquiera sin iniciar sesión | La vista ahora va con `security_invoker = on` y se le quitó el permiso a `anon` |
| 🔴 Dos tarjetas de un mismo Yape | La vista usa `DISTINCT ON` (una fila por pago siempre) y la tabla tiene índice único por notificación |
| 🔴 Un TEAM podía cambiarse el rol | Trigger en Postgres que rechaza el cambio de rol o de estado si no lo hace FIX o MAIN |
| 🟠 Las fechas iban en UTC y descuadraban la caja | Todas las consultas van con `-05:00`, hora de Lima |
| 🟠 Notificaciones de crédito entrando como pagos | Función `registrar_pago_noti` que valida y guarda lo rechazado en `notificaciones_descartadas` |
| 🟠 Borrar dejaba la cuenta viva y el DNI ocupado | Función `borrar_persona`, que borra perfil y cuenta |
| 🟡 Filtros de actividad mentían con mucho volumen | Ahora filtran en la consulta, no en el navegador |
| 🟡 Archivos duplicados muertos en la raíz | Borrados `pagos.js`, `simulador.js`, `app.css` y la carpeta `arreglo-borrado` |
| 🟡 Fallos de la bitácora en silencio | Ahora avisan por consola |

---

## 4. Para que el lector del celular deje de meter basura

Cambia Automate para que, en vez de escribir en la tabla `pagos`, llame a
la función `registrar_pago_noti`. Así el filtro vive en el servidor y no
depende de que el flujo del celular esté bien configurado.

En el bloque *Notification Posted*, filtra por el paquete de Yape y por una
expresión regular que solo deje pasar pagos recibidos:

```
(?i)^(.+?)\s+te\s+(?:envió|yape[óo])\s+(?:un\s+pago\s+)?(?:por\s+)?S/\s*([\d,]+\.\d{2})
```

Manda siempre el texto completo de la notificación en `p_texto_crudo`:
es lo que muestra el botón **Noti** y lo que se usa para no duplicar.

Pásame el texto exacto de una notificación de pago y una de crédito y te
dejo la expresión afinada a tu versión de Yape.

---

## 5. Lo que queda pendiente

- La bitácora todavía la escribe el navegador con el rol que él mismo dice.
  Para que sea prueba de verdad tendría que escribirla un trigger.
- El panel "Personas con acceso" ahora repite lo que ya dice la tabla
  "Registro de Asesores". Dime si lo quito.
- Contraseña mínima de 6 caracteres y sin bloqueo por intentos.
- El detalle técnico de los errores se le muestra a cualquiera; debería
  verlo solo FIX.

---

# Segunda ronda · 10 de diciembre, tarde

Cambios pedidos después de ver la demo publicada.

| Cambio | Qué se hizo |
|---|---|
| El login no se ajustaba a la ventana | El marco ya no tiene ancho fijo de 1020 px: ocupa todo el espacio de donde se abra. Lo que se estira es el panel, no el texto — cada columna centra su contenido con un tope de ancho para que las líneas sigan siendo legibles. Probado en 1680, 1340 y 430 px de ancho |
| "Noti" como pastilla | Nueva pastilla naranja junto a Sin verificar / Todos / Verificados / Enviados. Muestra TODO lo que llegó del celular en el mes: en verde lo que entró como pago, en naranja lo que la base descartó, con el motivo y el texto original |
| Fuera "Lectura automática del banco" | La barra entera, su alerta y el botón "Actualizar ahora" |
| Fuera "Ticket promedio" | Con Yape personal no aporta nada |
| Contraseñas de FIX y MAIN | Columna **Contraseña** con los puntitos, y columna **Acceso** con dos botones: **Cambiar** (escribes la que quieras) y **Restablecer** (genera una y la muestra una vez) |

## Lo que sigue sin poderse, y por qué

**Ver la contraseña de alguien es imposible.** No es un permiso que falte: Supabase
no guarda la contraseña, guarda un hash irreversible. Cuando alguien entra, se
vuelve a calcular el hash y se compara. El texto original no existe en ninguna
parte. Para mostrarlo habría que guardar aparte una copia legible de cada
contraseña, y entonces cualquier fuga de la base entregaría las claves de todo
el equipo — y como la gente reutiliza contraseñas, también sus correos y bancos.

Por eso la columna muestra puntos fijos y al lado están Cambiar y Restablecer.
Si alguien olvida la suya, no se recupera: se reemplaza. Igual que en el banco.

## FALTA CORRER ESTO EN SUPABASE

El bloque 10 del archivo `sql/01_seguridad_y_arreglos.sql`, el de
`cambiar_contrasena`. Todo lo demás del archivo ya está aplicado.
Mientras no lo corras, el botón **Cambiar** dirá que falta correr el SQL.
El botón **Restablecer** sí funciona ya.


---

# Tercera ronda · Noti como acción, no como vista

Antes "Noti" solo enseñaba el texto de la notificación. Ahora es una
**acción de clasificación**, al mismo nivel que Verificar.

## Para qué sirve

Yape manda avisos de crédito que el lector no siempre distingue de un
pago: entran como un monto **sin remitente**. El asesor pulsa **Noti**,
ese movimiento sale de los pendientes y queda archivado en la pastilla
Noti — igual que al verificar, pero marcado como "no era un pago".

## Qué cambió

| Dónde | Cambio |
|---|---|
| Botón naranja **Noti** | Marca el movimiento como notificación. Pide confirmación y se puede deshacer |
| Pastilla **Noti** | Es un filtro normal: muestra los movimientos marcados así, con su tarjeta |
| Enlace **Ver notificación** | Lo que antes hacía el botón naranja: enseña el texto tal como llegó |
| Insignia de la tarjeta | "No era un pago", en naranja |
| Deshacer | En una noti dice **"Sí era un pago"** y la devuelve a pendientes |
| Botón rojo Consultar | No aparece en una noti: no hay nada que consultarle al banco |

## Lo importante: las notis NO son dinero

Un aviso de crédito de S/ 2,000 marcado como noti **deja de contar**:

- No suma al **Total del mes**
- No cuenta como **Operación**
- No aparece en **Por canal** ni en **Por asesor**
- Sí se cuenta aparte, en un indicador **Notis**

Si no fuera así, un solo aviso de crédito te inflaría el cuadre del mes
entero. Ese era justamente el problema de origen.

## En la base de datos (ya aplicado)

La tabla `verificaciones` solo aceptaba `verificado`, `enviado` y
`deshecho`. Se amplió para aceptar también `noti`.

La vista `v_pagos` **no se tocó**: no conoce el estado nuevo, así que el
estado se corrige en la aplicación leyendo la última acción de cada pago.
Se hizo así a propósito, para no rehacer una vista que hoy funciona.

---

# Cuarta ronda · dos arreglos

## 1. Fuera "Detectado por notificación, sin confirmar con el banco"

Esa línea salía en todas las tarjetas y no aportaba nada: todos los pagos
entran por notificación, así que decirlo en cada una era ruido.

## 2. El botón Noti no respondía

La causa: le había puesto una ventana de confirmación del navegador
(`confirm`). Chrome la bloquea **en silencio** si alguna vez se marcó
"no permitir más diálogos en esta página" — y cuando la bloquea,
`confirm()` devuelve "cancelar" sin preguntar nada. El botón parecía
roto y en realidad estaba obedeciendo un "no" que nadie dio.

Arreglo: **Noti es ahora de un solo clic**, sin ventana. No hace falta
confirmar porque se deshace con "Sí era un pago".

Y como el mismo problema afectaba a los otros botones, se quitaron
**todas** las ventanas del navegador. Donde sí hace falta confirmar
—Borrar persona, Restablecer contraseña, Borrar simulados— ahora sale
una ventana dentro de la propia página, con el mismo aspecto que el
resto de la aplicación. Esa no la puede bloquear Chrome.

Comprobado en navegador: al pulsar Noti, el movimiento sale de
pendientes, el Total del mes baja, Operaciones baja y el contador
Notis sube. Cero diálogos, cero errores en consola.

---

# Quinta ronda · se acabó el Ctrl+Shift+R

## El problema

Al subir una versión nueva, el navegador seguía usando los archivos
viejos que tenía guardados. Se comprobó midiendo: los tres JS llegaban
con **0 bytes transferidos**, es decir, de caché. El servidor ya tenía
lo nuevo y el navegador ni lo pedía.

Eso explica por qué un cambio "no se veía" aunque estuviera subido, y
por qué a veces la página salía a medias: HTML nuevo mezclado con JS
viejo.

## El arreglo

Cada enlace a un `.js` y a un `.css` lleva ahora una versión con la
fecha y hora, así:

    <link rel="stylesheet" href="css/app.css?v=202612101247">
    import { ... } from "./js/datos.js?v=202612101247";

Como la dirección cambia, el navegador la ve como un archivo distinto y
se lo baja. **Nadie tiene que hacer Ctrl+Shift+R nunca más.**

## Qué tienes que hacer al subir cambios

Antes de subir a GitHub, corre esto una vez en la carpeta del proyecto:

    ./version.sh

Pone la fecha y hora actual en todos los enlaces. Si se te olvida, el
equipo seguirá viendo lo viejo hasta que se les venza la caché.

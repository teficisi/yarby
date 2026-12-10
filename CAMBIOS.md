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

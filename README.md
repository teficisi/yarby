# Yarby · Control de pagos

Plataforma web para verificar los pagos que entran por Yape, Plin y
transferencias. El lector del celular detecta la notificación, la manda
a Supabase, y el equipo la verifica desde aquí.

## Roles

| Rol | Quién es | Qué ve |
|---|---|---|
| FIX | Sistemas | Todo, más Actividad y Simulación |
| MAIN | Dueño | Pagos, Asesores y Reportes |
| TEAM | Asesor | Solo sus pagos verificados y sus reportes |

Se entra con el DNI como usuario.

## Estructura

- `index.html` — login
- `app.html` — el panel
- `js/` — un archivo por responsabilidad
- `css/` — base, login y panel
- `sql/` — lo que hay que correr en Supabase

Lee `CAMBIOS.md` antes de tocar nada.

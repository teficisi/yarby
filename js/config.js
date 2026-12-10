/* ============================================================
   config.js — Datos de conexión
   Estos valores son públicos por diseño: la clave publicable
   solo sirve para hablar con Supabase, y la seguridad real
   vive en las políticas RLS de la base de datos.

   NUNCA poner aquí la service_role key ni el token del lector.
   ============================================================ */

window.CONFIG = {
  SUPABASE_URL: "https://vsaodwhezomnedguegjq.supabase.co",
  SUPABASE_KEY: "sb_publishable_VguK64kw2qg-454R6AySdQ_3yQimX9f",

  /* El usuario entra con su DNI. Supabase Auth necesita un correo,
     así que por dentro se arma <dni>@example.com */
  DOMINIO_INTERNO: "example.com",

  /* ---- Botón rojo "Consultar": a quién se le escribe por WhatsApp ----
     Solo dígitos, con código de país y sin el +.
     51 = Perú. Si mañana cambia el número, se cambia AQUÍ y en ningún
     otro sitio. */
  WHATSAPP_CONSULTA: "51919739851",

  /* El texto con el que se abre el chat. Lleva monto, canal y hora,
     pero NUNCA el código de seguridad: ese dato sale del sistema,
     se queda en el chat y es justo con el que alguien podría
     hacerse pasar por el cliente. */
  MENSAJE_CONSULTA: "Hola, por favor podría verificar este yape en su cuenta",

  /* Colores de cada rol, iguales a los de la tabla roles */
  ROLES: {
    MAIN: { nombre: "Dueño",    color: "#D4A017", clase: "rol-main" },
    FIX:  { nombre: "Sistemas", color: "#00D4FF", clase: "rol-fix"  },
    TEAM: { nombre: "Asesor",   color: "#39FF14", clase: "rol-team" }
  }
};

/* dni -> correo interno */
window.dniACorreo = function (dni) {
  return String(dni).trim() + "@" + window.CONFIG.DOMINIO_INTERNO;
};

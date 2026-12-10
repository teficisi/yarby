/* ============================================================
   pagos.js — Las tarjetas de pago y su verificación
   ============================================================ */

import { registrarVerificacion, soles, horaRelativa, fechaHora, historialDePago,
         textoCrudoDePago } from "./datos.js?v=202612101247";
import { puede, registrarActividad } from "./auth.js?v=202612101247";

/* Un pago es "nuevo" durante sus primeros 2 minutos */
const VENTANA_NUEVO = 120000;

export function esNuevo(pago) {
  return pago.estado === "pendiente" &&
         (Date.now() - new Date(pago.ocurrido_en).getTime()) < VENTANA_NUEVO;
}

/* ------------------------------------------------------------
   Dibuja una tarjeta de pago
   ------------------------------------------------------------ */
export function tarjetaDePago(pago, perfil, alCambiar) {
  const nuevo = esNuevo(pago);
  const estado = pago.estado || "pendiente";

  const caja = el("article", "pago-tarjeta pago-" + estado + (nuevo ? " pago-nuevo" : ""));

  /* --- fila de arriba: monto y estado --- */
  const arriba = el("div", "pago-arriba");
  arriba.appendChild(el("div", "pago-monto", soles(pago.monto)));

  const insignias = el("div", "pago-insignias");
  if (nuevo) insignias.appendChild(el("span", "pago-estado pago-estado-nuevo", "Nuevo"));
  /* Que nadie confunda un pago de prueba con dinero real */
  if (pago.fuente === "simulacion")
    insignias.appendChild(el("span", "pago-estado pago-estado-simulado", "SIMULADO"));
  insignias.appendChild(el("span", "pago-estado pago-estado-" + estado, {
    pendiente: "Sin verificar", verificado: "Verificado",
    enviado: "Enviado", noti: "No era un pago"
  }[estado] || estado));
  arriba.appendChild(insignias);
  caja.appendChild(arriba);

  /* --- nombre --- */
  caja.appendChild(el("div", "pago-nombre", pago.nombre_remitente || "Sin nombre"));

  /* --- código de seguridad, destacado --- */
  if (pago.cod_seguridad) {
    const cod = el("div", "pago-codigo");
    cod.appendChild(el("span", "pago-codigo-rotulo", "Código"));
    cod.appendChild(el("span", "pago-codigo-valor", pago.cod_seguridad));
    cod.appendChild(el("span", "pago-codigo-ayuda", "pídeselo al cliente"));
    caja.appendChild(cod);
  }

  /* --- canal y hora --- */
  const meta = el("div", "pago-meta");
  const pastilla = el("span", "pago-canal", pago.canal_nombre || pago.canal);
  pastilla.style.background = pago.canal_color || "#888";
  meta.appendChild(pastilla);
  meta.appendChild(el("span", null, horaRelativa(pago.ocurrido_en)));
  if (pago.cod_operacion) meta.appendChild(el("span", null, "op. " + pago.cod_operacion));
  caja.appendChild(meta);

  /* --- quién lo verificó --- */
  if (pago.verificado_por_nombre && estado !== "pendiente") {
    caja.appendChild(el("div", "pago-firma",
      "Por " + pago.verificado_por_nombre + " · " + fechaHora(pago.verificado_en)));
  }

  /* --- acciones ---
     Tres botones, siempre en el mismo orden para que el equipo
     no se equivoque de color bajo presión:
       VERDE    Verificar      · el pago está bien, sigue adelante
       NARANJA  Noti           · ver la notificación tal como llegó
       ROJO     Consultar      · escribirle por WhatsApp a quien revisa la cuenta
  */
  const acciones = el("div", "pago-acciones");

  if (puede.verificarPagos(perfil)) {
    if (estado === "pendiente") {
      acciones.appendChild(boton("Verificar", "boton boton-verificar",
        () => accion(pago, perfil, "verificado", alCambiar)));

      /* NARANJA: esto no era un pago. Un aviso de crédito de Yape
         entra como un monto sin remitente; al pulsar Noti sale de
         los pendientes y queda archivado en la pastilla Noti, sin
         sumar al total del mes. */
      /* Un solo clic, sin ventana de confirmación: Chrome bloquea en
         silencio los diálogos del navegador si alguna vez se marcó
         "no permitir más diálogos", y el botón parecía no responder.
         Además es reversible con "Sí era un pago". */
      acciones.appendChild(boton("Noti", "boton boton-noti",
        () => accion(pago, perfil, "noti", alCambiar)));

    } else if (estado === "verificado") {
      acciones.appendChild(boton("Marcar enviado", "boton boton-chico",
        () => accion(pago, perfil, "enviado", alCambiar)));
    }
  }

  /* ROJO: pedir por WhatsApp que revisen el movimiento en la cuenta */
  if (estado !== "noti") {
    acciones.appendChild(boton("Consultar ⚠", "boton boton-consultar",
      () => consultarPorWhatsapp(pago, perfil)));
  }

  if (puede.verificarPagos(perfil) && estado !== "pendiente") {
    /* Enviado vuelve a verificado; verificado y noti vuelven a pendiente. */
    const volverA = estado === "enviado" ? "verificado" : "deshecho";
    acciones.appendChild(boton(
      estado === "noti" ? "Sí era un pago" : "Deshacer",
      "boton-enlace",
      () => accion(pago, perfil, volverA, alCambiar)));
  }

  acciones.appendChild(boton("Ver notificación", "boton-enlace", () => verNotificacion(pago)));

  acciones.appendChild(boton("Historial", "boton-enlace", () => verHistorial(pago)));
  caja.appendChild(acciones);

  return caja;
}

/* ------------------------------------------------------------
   BOTÓN NARANJA · "Noti"
   Muestra la notificación tal como la leyó el celular, sin
   interpretarla. Sirve para dos cosas: comprobar que el monto
   y el nombre que ve el equipo son los que de verdad llegaron,
   y descubrir qué notificaciones raras está mandando Yape.
   ------------------------------------------------------------ */
async function verNotificacion(pago) {
  const fondo = el("div", "modal-fondo");
  const caja  = el("div", "modal-caja");

  caja.appendChild(el("h3", null, "Notificación original"));
  caja.appendChild(el("p", "tenue",
    "Esto es lo que llegó al celular. La aplicación no lo cambia ni lo corrige."));

  const hueco = el("div", "tenue", "Buscando el texto…");
  caja.appendChild(hueco);

  const datos = [
    ["Canal",              pago.canal_nombre || pago.canal],
    ["Monto",              soles(pago.monto)],
    ["Remitente",          pago.nombre_remitente || "—"],
    ["Código de seguridad", pago.cod_seguridad || "—"],
    ["Código de operación", pago.cod_operacion || "—"],
    ["Ocurrió",            fechaHora(pago.ocurrido_en)],
    ["Lo recibió el sistema", pago.recibido_en ? fechaHora(pago.recibido_en) : "—"],
    ["Origen",             pago.fuente === "simulacion" ? "Simulado a mano" : "Notificación del celular"],
    ["Confianza",          pago.confianza === "baja"
                             ? "Baja · no confirmado con el banco"
                             : (pago.confianza || "—")]
  ];

  const lista = el("div", "noti-datos");
  datos.forEach(([r, v]) => {
    const f = el("div", "noti-fila");
    f.appendChild(el("span", "noti-rotulo", r));
    f.appendChild(el("span", "noti-valor", String(v)));
    lista.appendChild(f);
  });
  caja.appendChild(lista);

  const cerrar = boton("Cerrar", "boton", () => fondo.remove());
  cerrar.style.marginTop = "14px";
  caja.appendChild(cerrar);

  fondo.appendChild(caja);
  fondo.onclick = (e) => { if (e.target === fondo) fondo.remove(); };
  document.body.appendChild(fondo);

  /* El texto se pide aparte para no cargarlo en cada recarga de la lista */
  const r = await textoCrudoDePago(pago.id);
  hueco.replaceWith(cajaDelTexto(pago, r));
}

function cajaDelTexto(pago, r) {
  if (r.error) {
    return el("div", "aviso aviso-error",
      "No se pudo leer la notificación. Si falta la columna texto_crudo, " +
      "Sistemas tiene que correr el SQL en Supabase.");
  }
  if (r.texto) return el("pre", "noti-crudo", r.texto);

  return el("div", "aviso aviso-error",
    pago.fuente === "simulacion"
      ? "Este pago es simulado: nunca existió una notificación de verdad."
      : "Este pago entró antes de que el lector guardara el texto de la notificación. " +
        "Los que entren de ahora en adelante sí lo van a tener.");
}

/* ------------------------------------------------------------
   BOTÓN ROJO · "Consultar"
   Abre WhatsApp con el mensaje ya escrito, para pedir que
   revisen el movimiento directamente en la cuenta.

   No cambia el estado del pago: el pago sigue sin verificar
   hasta que alguien lo verifique de verdad. Lo único que hace
   en la base es dejar constancia de que se consultó.

   El código de seguridad NO va en el mensaje a propósito.
   ------------------------------------------------------------ */
function consultarPorWhatsapp(pago, perfil) {
  const numero = (window.CONFIG.WHATSAPP_CONSULTA || "").replace(/\D/g, "");

  if (!numero) {
    alert("Sistemas todavía no ha puesto el número de WhatsApp en la configuración.");
    return;
  }

  const lineas = [
    window.CONFIG.MENSAJE_CONSULTA,
    "",
    "Monto: " + soles(pago.monto),
    "Canal: " + (pago.canal_nombre || pago.canal),
    "Remitente: " + (pago.nombre_remitente || "sin nombre"),
    "Fecha y hora: " + fechaHora(pago.ocurrido_en)
  ];
  if (pago.cod_operacion) lineas.push("Código de operación: " + pago.cod_operacion);
  lineas.push("", "Gracias.");

  const url = "https://wa.me/" + numero + "?text=" + encodeURIComponent(lineas.join("\n"));
  window.open(url, "_blank", "noopener");

  /* Que quede el rastro de quién consultó qué. Si falla, no pasa nada:
     el chat de WhatsApp ya se abrió y eso es lo importante. */
  if (perfil) registrarActividad(perfil, "pagos", pago.id, "consultar",
    "consultó por WhatsApp " + soles(pago.monto) +
    " de " + (pago.nombre_remitente || "sin nombre"));
}

async function accion(pago, perfil, queAccion, alCambiar) {
  const r = await registrarVerificacion(perfil, pago.id, queAccion);
  if (!r.ok) { alert(r.error); return; }
  if (alCambiar) alCambiar();
}

/* ------------------------------------------------------------
   Historial de un pago, en una ventana simple
   ------------------------------------------------------------ */
async function verHistorial(pago) {
  const filas = await historialDePago(pago.id);
  const fondo = el("div", "modal-fondo");
  const caja = el("div", "modal-caja");

  caja.appendChild(el("h3", null, "Historial de " + soles(pago.monto)));
  caja.appendChild(el("p", "tenue", (pago.nombre_remitente || "Sin nombre") +
    " · " + fechaHora(pago.ocurrido_en)));

  if (!filas.length) {
    caja.appendChild(el("p", "tenue", "Todavía nadie ha tocado este pago."));
  } else {
    const lista = el("ul", "modal-lista");
    filas.forEach(f => {
      const quien = f.perfiles
        ? f.perfiles.nombres + " " + f.perfiles.apellidos + " (" + f.perfiles.rol + ")"
        : "—";
      const li = el("li");
      li.appendChild(el("strong", null, {
        verificado: "Verificado", enviado: "Marcado enviado", deshecho: "Deshecho"
      }[f.accion] || f.accion));
      li.appendChild(el("span", "mini", " · " + quien + " · " + fechaHora(f.creado_en)));
      if (f.nota) li.appendChild(el("div", "tenue", f.nota));
      lista.appendChild(li);
    });
    caja.appendChild(lista);
  }

  const cerrar = boton("Cerrar", "boton", () => fondo.remove());
  cerrar.style.marginTop = "14px";
  caja.appendChild(cerrar);

  fondo.appendChild(caja);
  fondo.onclick = (e) => { if (e.target === fondo) fondo.remove(); };
  document.body.appendChild(fondo);
}

/* ------------------------------------------------------------
   Filtra la lista según estado, canal y búsqueda
   ------------------------------------------------------------ */
export function filtrar(pagos, { estado, canal, texto, soloMios, perfilId }) {
  const q = (texto || "").trim().toLowerCase();
  return pagos.filter(p => {
    if (estado && estado !== "todos" && p.estado !== estado) return false;
    if (canal && p.canal !== canal) return false;
    if (soloMios && p.verificado_por !== perfilId) return false;
    if (q) {
      const heno = [
        p.nombre_remitente, p.cod_seguridad, p.cod_operacion,
        p.verificado_por_nombre, String(p.monto), Number(p.monto).toFixed(2)
      ].join(" ").toLowerCase();
      if (heno.indexOf(q) < 0) return false;
    }
    return true;
  });
}

/* ------------------------------------------------------------
   Ayudantes
   ------------------------------------------------------------ */
function el(etiqueta, clase, texto) {
  const n = document.createElement(etiqueta);
  if (clase) n.className = clase;
  if (texto !== undefined && texto !== null) n.textContent = String(texto);
  return n;
}

function boton(texto, clase, alHacerClic) {
  const b = document.createElement("button");
  b.className = clase;
  b.type = "button";
  b.textContent = texto;
  b.onclick = alHacerClic;
  return b;
}

/* ------------------------------------------------------------
   Confirmación dentro de la página.

   No se usa confirm() del navegador: Chrome lo bloquea en silencio
   si alguna vez se marcó "no permitir más diálogos en esta página",
   y entonces el botón parece roto sin dar explicación.
   Devuelve una promesa que vale true si la persona acepta.
   ------------------------------------------------------------ */
export function confirmar({ titulo, texto, aceptar, peligro }) {
  return new Promise((responder) => {
    const fondo = el("div", "modal-fondo");
    const caja  = el("div", "modal-caja");

    caja.appendChild(el("h3", null, titulo));
    if (texto) caja.appendChild(el("p", "tenue", texto));

    const fila = el("div", "modal-botones");
    const cerrar = (valor) => { fondo.remove(); responder(valor); };

    const bNo = boton("Cancelar", "boton", () => cerrar(false));
    const bSi = boton(aceptar || "Aceptar",
                      "boton " + (peligro ? "boton-consultar" : "boton-principal"),
                      () => cerrar(true));
    fila.appendChild(bNo); fila.appendChild(bSi);
    caja.appendChild(fila);

    fondo.appendChild(caja);
    fondo.onclick = (e) => { if (e.target === fondo) cerrar(false); };
    document.body.appendChild(fondo);
    bSi.focus();
  });
}

export { el, boton };

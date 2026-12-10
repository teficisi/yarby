/* ============================================================
   simulador.js — Pagos de mentira para probar la demo
   Mientras el lector del celular no esté conectado, Sistemas
   puede inyectar pagos a mano para ver cómo se comporta todo.
   La tabla de pagos sigue cerrada al navegador: esto entra por
   una función de Postgres que comprueba el rol antes de escribir.
   ============================================================ */

import { sb, puede } from "./auth.js?v=202612101247";
import { el, boton, confirmar } from "./pagos.js?v=202612101247";
import { soles } from "./datos.js?v=202612101247";

const CANALES = [
  ["yape",          "Yape"],
  ["plin",          "Plin"],
  ["transferencia", "Transferencia"],
  ["otro",          "Otro"]
];

const NOMBRES = ["Fabricio B.****", "Sebastian Lop*", "Antenor S.****", "Marisol T.****",
                 "Rosa Q.*****", "Jhonatan V.***", "Katia M.*****", "Luis A.******"];

/* ------------------------------------------------------------
   Escritura
   ------------------------------------------------------------ */
export async function crearPagoSimulado(datos) {
  const { data, error } = await sb.rpc("simular_pago", {
    p_canal:         datos.canal,
    p_monto:         datos.monto,
    p_nombre:        datos.nombre || null,
    p_cod_seguridad: datos.codSeguridad || null,
    p_cod_operacion: datos.codOperacion || null,
    p_ocurrido_en:   datos.ocurridoEn || null
  });

  if (error) {
    const crudo = (error.message || "");
    let amable = "No se pudo crear el pago simulado.";
    if (crudo.includes("Solo Sistemas"))      amable = "Solo Sistemas (FIX) puede simular pagos.";
    else if (crudo.includes("Canal"))         amable = "Ese canal no existe.";
    else if (crudo.includes("monto"))         amable = "El monto debe ser mayor que cero.";
    else if (crudo.includes("simular_pago"))  amable = "Falta correr el SQL de simulación en Supabase.";
    return { ok: false, error: amable, detalle: crudo };
  }
  return { ok: true, id: data };
}

export async function borrarSimulados() {
  const { data, error } = await sb.rpc("borrar_simulados");
  if (error) return { ok: false, error: "No se pudieron borrar.", detalle: error.message };
  return { ok: true, cuantos: data };
}

/* Un pago plausible, para probar rápido */
function alAzar() {
  const canal = CANALES[Math.floor(Math.random() * 3)][0];
  const montos = [20, 35, 50, 60, 79, 100, 120, 150, 200, 250, 300];
  return {
    canal: canal,
    monto: montos[Math.floor(Math.random() * montos.length)],
    nombre: NOMBRES[Math.floor(Math.random() * NOMBRES.length)],
    codSeguridad: canal === "yape" ? String(Math.floor(100 + Math.random() * 900)) : "",
    codOperacion: canal === "yape" ? "" : String(Math.floor(10000000 + Math.random() * 89999999))
  };
}

/* ============================================================
   PANTALLA
   ============================================================ */
export async function pintarSimulador(caja, yo, alCambiar) {
  caja.innerHTML = "";

  if (!puede.esFix(yo)) {
    caja.appendChild(el("div", "vacio", "Esta sección es solo para Sistemas (FIX)."));
    return;
  }

  /* ---------- Formulario ---------- */
  const panel = el("div", "panel");
  panel.style.marginBottom = "16px";
  panel.appendChild(el("h2", null, "Simular un pago"));
  panel.appendChild(el("p", "mini",
    "Sirve para probar la demo mientras el lector del celular no está conectado. " +
    "Los pagos simulados salen marcados como SIMULADO en la lista, para que nadie " +
    "los confunda con dinero de verdad."));

  const form = el("form", "formulario");

  /* Canal y monto */
  const fila1 = el("div", "formulario-doble");
  const envCanal = el("div", "formulario-campo");
  envCanal.appendChild(el("label", "formulario-rotulo", "Canal"));
  const selCanal = el("select", "campo-entrada");
  CANALES.forEach(([v, t]) => {
    const o = document.createElement("option"); o.value = v; o.textContent = t;
    selCanal.appendChild(o);
  });
  envCanal.appendChild(selCanal);

  const envMonto = el("div", "formulario-campo");
  envMonto.appendChild(el("label", "formulario-rotulo", "Monto (S/)"));
  const fMonto = el("input", "campo-entrada");
  fMonto.type = "number"; fMonto.step = "0.01"; fMonto.min = "0.01";
  fMonto.placeholder = "200.00"; fMonto.required = true;
  envMonto.appendChild(fMonto);

  fila1.appendChild(envCanal); fila1.appendChild(envMonto);
  form.appendChild(fila1);

  /* Nombre */
  const envNombre = el("div", "formulario-campo");
  envNombre.appendChild(el("label", "formulario-rotulo", "Nombre del remitente"));
  const fNombre = el("input", "campo-entrada");
  fNombre.placeholder = "Como sale en la notificación. Ej. Fabricio B.****";
  envNombre.appendChild(fNombre);
  form.appendChild(envNombre);

  /* Códigos */
  const fila2 = el("div", "formulario-doble");
  const envSeg = el("div", "formulario-campo");
  envSeg.appendChild(el("label", "formulario-rotulo", "Código de seguridad"));
  const fSeg = el("input", "campo-entrada");
  fSeg.placeholder = "3 dígitos (Yape)"; fSeg.maxLength = 3; fSeg.inputMode = "numeric";
  envSeg.appendChild(fSeg);

  const envOp = el("div", "formulario-campo");
  envOp.appendChild(el("label", "formulario-rotulo", "Código de operación"));
  const fOp = el("input", "campo-entrada");
  fOp.placeholder = "El del banco, si lo hay";
  envOp.appendChild(fOp);

  fila2.appendChild(envSeg); fila2.appendChild(envOp);
  form.appendChild(fila2);

  /* Fecha y hora */
  const envCuando = el("div", "formulario-campo");
  envCuando.appendChild(el("label", "formulario-rotulo", "Fecha y hora"));
  const fCuando = el("input", "campo-entrada");
  fCuando.type = "datetime-local";
  envCuando.appendChild(fCuando);
  envCuando.appendChild(el("p", "mini", "Déjalo vacío y se usa el momento actual."));
  form.appendChild(envCuando);

  const aviso = el("div", "aviso oculto");
  form.appendChild(aviso);

  const botones = el("div", "formulario-botones");
  const bCrear = boton("Crear el pago", "boton boton-principal");
  bCrear.type = "submit";
  const bAzar = boton("Rellenar al azar", "boton");
  const bRafaga = boton("Crear 5 de golpe", "boton");
  botones.appendChild(bCrear); botones.appendChild(bAzar); botones.appendChild(bRafaga);
  form.appendChild(botones);

  function avisar(texto, tipo, detalle) {
    aviso.className = "aviso " + (tipo === "ok" ? "aviso-ok" : "aviso-error");
    aviso.textContent = texto;
    if (detalle) aviso.appendChild(el("div", "aviso-detalle", "Detalle técnico: " + detalle));
    aviso.classList.remove("oculto");
  }

  function leerFormulario() {
    return {
      canal: selCanal.value,
      monto: Number(fMonto.value),
      nombre: fNombre.value,
      codSeguridad: fSeg.value,
      codOperacion: fOp.value,
      ocurridoEn: fCuando.value ? new Date(fCuando.value).toISOString() : null
    };
  }

  function rellenar(d) {
    selCanal.value = d.canal;
    fMonto.value = d.monto;
    fNombre.value = d.nombre;
    fSeg.value = d.codSeguridad;
    fOp.value = d.codOperacion;
  }

  bAzar.onclick = () => { rellenar(alAzar()); aviso.classList.add("oculto"); };

  form.onsubmit = async (e) => {
    e.preventDefault();
    bCrear.disabled = true; bCrear.textContent = "Creando…";
    const d = leerFormulario();
    const r = await crearPagoSimulado(d);
    bCrear.disabled = false; bCrear.textContent = "Crear el pago";

    if (!r.ok) { avisar(r.error, "error", r.detalle); return; }
    avisar("Listo: " + soles(d.monto) + " por " + selCanal.value +
           ". Míralo en la pestaña Pagos.", "ok");
    form.reset();
    if (alCambiar) alCambiar();
  };

  bRafaga.onclick = async () => {
    bRafaga.disabled = true; bRafaga.textContent = "Creando…";
    let hechos = 0, fallo = null;
    for (let i = 0; i < 5; i++) {
      const r = await crearPagoSimulado(alAzar());
      if (r.ok) hechos++; else { fallo = r; break; }
    }
    bRafaga.disabled = false; bRafaga.textContent = "Crear 5 de golpe";
    if (fallo) avisar("Se crearon " + hechos + " y falló el siguiente. " + fallo.error,
                      "error", fallo.detalle);
    else avisar("Se crearon 5 pagos simulados.", "ok");
    if (alCambiar) alCambiar();
  };

  panel.appendChild(form);
  caja.appendChild(panel);

  /* ---------- Limpieza ---------- */
  const panel2 = el("div", "panel");
  panel2.appendChild(el("h2", null, "Dejar la demo limpia"));
  panel2.appendChild(el("p", "mini",
    "Borra todos los pagos simulados y los de prueba del principio. " +
    "No toca ningún pago que haya entrado por el lector del celular."));

  const aviso2 = el("div", "aviso oculto");
  panel2.appendChild(aviso2);

  const bLimpiar = boton("Borrar todos los pagos simulados", "boton boton-peligro");
  bLimpiar.style.marginTop = "11px";
  bLimpiar.onclick = async () => {
    const seguro = await confirmar({
      titulo: "¿Borrar todos los pagos simulados?",
      texto: "No se puede deshacer. No toca ningún pago que haya entrado por el lector.",
      aceptar: "Sí, borrar", peligro: true
    });
    if (!seguro) return;
    bLimpiar.disabled = true; bLimpiar.textContent = "Borrando…";
    const r = await borrarSimulados();
    bLimpiar.disabled = false; bLimpiar.textContent = "Borrar todos los pagos simulados";

    aviso2.className = "aviso " + (r.ok ? "aviso-ok" : "aviso-error");
    aviso2.textContent = r.ok
      ? "Se borraron " + r.cuantos + (r.cuantos === 1 ? " pago." : " pagos.")
      : r.error;
    if (!r.ok && r.detalle) aviso2.appendChild(el("div", "aviso-detalle", "Detalle técnico: " + r.detalle));
    aviso2.classList.remove("oculto");
    if (r.ok && alCambiar) alCambiar();
  };
  panel2.appendChild(bLimpiar);
  caja.appendChild(panel2);
}

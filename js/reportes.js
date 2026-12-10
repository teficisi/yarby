/* ============================================================
   reportes.js — Descargas en Excel y PDF
   MAIN y FIX descargan todo y pueden filtrar por persona.
   TEAM descarga únicamente los pagos que él mismo verificó.
   ============================================================ */

import { sb, puede } from "./auth.js?v=202612101247";
import { el, boton } from "./pagos.js?v=202612101247";
import { soles, fechaHora, nombreDelMes, mesActual, ZONA } from "./datos.js?v=202612101247";
import { listarPersonas } from "./asesores.js?v=202612101247";

/* ------------------------------------------------------------
   Librerías pesadas: se bajan solo cuando se pide una descarga.
   ------------------------------------------------------------ */
let XLSX = null, jsPDF = null;

async function cargarExcel() {
  if (!XLSX) XLSX = await import("https://cdn.jsdelivr.net/npm/xlsx@0.18.5/+esm");
  return XLSX;
}

/* jspdf-autotable no se llama como función: se engancha a jsPDF como
   complemento y después se usa como doc.autoTable({...}). */
export async function cargarPdf() {
  if (!jsPDF) {
    const m = await import("https://cdn.jsdelivr.net/npm/jspdf@2.5.1/+esm");
    jsPDF = m.jsPDF || (m.default && m.default.jsPDF) || m.default;
    const a = await import("https://cdn.jsdelivr.net/npm/jspdf-autotable@3.8.2/+esm");
    const enganchar = a.applyPlugin || (a.default && a.default.applyPlugin);
    if (typeof enganchar !== "function")
      throw new Error("jspdf-autotable no expone applyPlugin");
    enganchar(jsPDF);
  }
  return jsPDF;
}

/* ------------------------------------------------------------
   Traer los pagos según el filtro
   filtro = { desde:'2026-12-01', hasta:'2026-12-31', personaId }
   ------------------------------------------------------------ */
export async function pagosParaReporte(yo, filtro) {
  let q = sb.from("v_pagos").select("*")
    .gte("ocurrido_en", filtro.desde + "T00:00:00" + ZONA)
    .lte("ocurrido_en", filtro.hasta + "T23:59:59" + ZONA)
    .order("ocurrido_en", { ascending: false });

  /* Un TEAM solo ve lo suyo, pase lo que pase */
  if (!puede.esAdmin(yo))            q = q.eq("verificado_por", yo.id);
  else if (filtro.personaId)         q = q.eq("verificado_por", filtro.personaId);

  const { data, error } = await q;
  if (error) { console.error("pagosParaReporte", error); return []; }
  return data || [];
}

/* ------------------------------------------------------------
   Armado de la tabla que se exporta
   ------------------------------------------------------------ */
const COLUMNAS = ["Fecha y hora", "Canal", "Monto S/", "Remitente",
                  "Cód. operación", "Cód. seguridad", "Estado",
                  "Verificado por", "Verificado el"];

function filas(pagos) {
  return pagos.map(p => ([
    fechaHora(p.ocurrido_en),
    (p.canal_nombre || p.canal || "").toString(),
    Number(p.monto || 0),
    p.nombre_remitente || "—",
    p.cod_operacion || "—",
    p.cod_seguridad || "—",
    p.estado || "pendiente",
    p.verificado_por_nombre || "—",
    p.verificado_en ? fechaHora(p.verificado_en) : "—"
  ]));
}

function nombreArchivo(yo, filtro, extension) {
  const quien = puede.esAdmin(yo) ? "pagos" : "mis-verificados";
  return quien + "_" + filtro.desde + "_a_" + filtro.hasta + "." + extension;
}

/* ------------------------------------------------------------
   Excel
   ------------------------------------------------------------ */
export async function descargarExcel(yo, filtro, pagos) {
  const X = await cargarExcel();
  const datos = [COLUMNAS, ...filas(pagos)];
  const hoja = X.utils.aoa_to_sheet(datos);

  hoja["!cols"] = [{ wch: 17 }, { wch: 14 }, { wch: 11 }, { wch: 26 },
                   { wch: 16 }, { wch: 14 }, { wch: 12 }, { wch: 24 }, { wch: 17 }];

  /* Totales al pie */
  const total = pagos.reduce((s, p) => s + Number(p.monto || 0), 0);
  X.utils.sheet_add_aoa(hoja, [[], ["TOTAL", "", total, pagos.length + " operaciones"]],
    { origin: -1 });

  const libro = X.utils.book_new();
  X.utils.book_append_sheet(libro, hoja, "Pagos");
  X.writeFile(libro, nombreArchivo(yo, filtro, "xlsx"));
}

/* ------------------------------------------------------------
   PDF
   ------------------------------------------------------------ */
export async function descargarPdf(yo, filtro, pagos, subtitulo) {
  const JP = await cargarPdf();
  const doc = new JP({ orientation: "landscape", unit: "pt", format: "a4" });

  const total = pagos.reduce((s, p) => s + Number(p.monto || 0), 0);

  doc.setFontSize(15);
  doc.text("Control de pagos", 40, 40);
  doc.setFontSize(9);
  doc.setTextColor(110);
  doc.text(subtitulo || ("Del " + filtro.desde + " al " + filtro.hasta), 40, 56);
  doc.text("Generado por " + yo.nombres + " " + yo.apellidos + " (" + yo.rol + ") · " +
           fechaHora(new Date().toISOString()), 40, 69);

  doc.autoTable({
    head: [COLUMNAS],
    body: filas(pagos).map(f => f.map((c, i) => i === 2 ? soles(c) : String(c))),
    startY: 84,
    styles: { fontSize: 7.5, cellPadding: 3 },
    headStyles: { fillColor: [32, 38, 52] },
    alternateRowStyles: { fillColor: [246, 247, 250] },
    columnStyles: { 2: { halign: "right" } }
  });

  const y = (doc.lastAutoTable ? doc.lastAutoTable.finalY : 84) + 18;
  doc.setFontSize(10);
  doc.setTextColor(20);
  doc.text("Total: " + soles(total) + "   ·   " + pagos.length +
           (pagos.length === 1 ? " operación" : " operaciones"), 40, y);

  doc.save(nombreArchivo(yo, filtro, "pdf"));
}

/* ============================================================
   PANTALLA
   ============================================================ */
export async function pintarReportes(caja, yo) {
  caja.innerHTML = "";

  const panel = el("div", "panel");
  panel.appendChild(el("h2", null, "Descargar reporte"));
  panel.appendChild(el("p", "mini", puede.esAdmin(yo)
    ? "Elige un mes o un rango de fechas. Puedes filtrar por persona."
    : "Aquí descargas únicamente los pagos que tú verificaste, con su fecha y hora."));

  const form = el("div", "formulario");

  /* --- Mes rápido --- */
  const envMes = el("div", "formulario-campo");
  envMes.appendChild(el("label", "formulario-rotulo", "Mes"));
  const selMes = el("select", "campo-entrada");
  ultimosMeses(12).forEach(m => {
    const o = document.createElement("option");
    o.value = m; o.textContent = nombreDelMes(m);
    selMes.appendChild(o);
  });
  envMes.appendChild(selMes);
  form.appendChild(envMes);

  /* --- Rango --- */
  const envRango = el("div", "formulario-doble");
  const envD = el("div", "formulario-campo");
  envD.appendChild(el("label", "formulario-rotulo", "Desde"));
  const fDesde = el("input", "campo-entrada"); fDesde.type = "date";
  envD.appendChild(fDesde);
  const envH = el("div", "formulario-campo");
  envH.appendChild(el("label", "formulario-rotulo", "Hasta"));
  const fHasta = el("input", "campo-entrada"); fHasta.type = "date";
  envH.appendChild(fHasta);
  envRango.appendChild(envD); envRango.appendChild(envH);
  form.appendChild(envRango);

  /* El mes elegido rellena el rango; tocar el rango manda sobre el mes */
  function aplicarMes() {
    const m = selMes.value;
    fDesde.value = m + "-01";
    const [a, mm] = m.split("-").map(Number);
    fHasta.value = m + "-" + String(new Date(a, mm, 0).getDate()).padStart(2, "0");
  }
  selMes.onchange = aplicarMes;
  aplicarMes();

  /* --- Persona (solo administradores) --- */
  let selPersona = null;
  if (puede.esAdmin(yo)) {
    const envP = el("div", "formulario-campo");
    envP.appendChild(el("label", "formulario-rotulo", "Persona"));
    selPersona = el("select", "campo-entrada");
    const todos = document.createElement("option");
    todos.value = ""; todos.textContent = "Todas las personas";
    selPersona.appendChild(todos);
    (await listarPersonas()).forEach(p => {
      const o = document.createElement("option");
      o.value = p.id;
      o.textContent = p.nombres + " " + p.apellidos + " · " + p.rol;
      selPersona.appendChild(o);
    });
    envP.appendChild(selPersona);
    form.appendChild(envP);
  }

  const resumen = el("p", "tenue");
  resumen.style.margin = "4px 0 10px";
  form.appendChild(resumen);

  const aviso = el("div", "aviso oculto");
  form.appendChild(aviso);

  /* --- Botones --- */
  const fila = el("div", "formulario-botones");
  const bVer   = boton("Ver cuántos salen", "boton");
  const bExcel = boton("Descargar Excel", "boton boton-principal");
  const bPdf   = boton("Descargar PDF", "boton boton-principal");
  fila.appendChild(bVer); fila.appendChild(bExcel); fila.appendChild(bPdf);
  form.appendChild(fila);

  function filtroActual() {
    return {
      desde: fDesde.value,
      hasta: fHasta.value,
      personaId: selPersona ? selPersona.value : null
    };
  }

  function subtitulo(f) {
    let t = "Del " + f.desde + " al " + f.hasta;
    if (!puede.esAdmin(yo)) t += " · solo lo verificado por " + yo.nombres + " " + yo.apellidos;
    else if (f.personaId && selPersona)
      t += " · " + selPersona.options[selPersona.selectedIndex].textContent;
    return t;
  }

  async function traer() {
    const f = filtroActual();
    if (!f.desde || !f.hasta) { avisar("Elige las dos fechas."); return null; }
    if (f.desde > f.hasta)    { avisar("La fecha «desde» es posterior a «hasta»."); return null; }
    const pagos = await pagosParaReporte(yo, f);
    const total = pagos.reduce((s, p) => s + Number(p.monto || 0), 0);
    resumen.textContent = pagos.length
      ? pagos.length + (pagos.length === 1 ? " pago" : " pagos") + " · " + soles(total)
      : "No hay nada en ese rango.";
    return { f, pagos };
  }

  function avisar(texto, tipo, detalle) {
    aviso.className = "aviso " + (tipo === "ok" ? "aviso-ok" : "aviso-error");
    aviso.textContent = texto;
    if (detalle) aviso.appendChild(el("div", "aviso-detalle", "Detalle técnico: " + detalle));
    aviso.classList.remove("oculto");
  }

  bVer.onclick = async () => { aviso.classList.add("oculto"); await traer(); };

  bExcel.onclick = async () => {
    aviso.classList.add("oculto");
    bExcel.disabled = true; bExcel.textContent = "Armando…";
    try {
      const r = await traer();
      if (r && r.pagos.length) await descargarExcel(yo, r.f, r.pagos);
      else if (r) avisar("No hay pagos en ese rango, no hay nada que descargar.");
    } catch (e) { avisar("No se pudo generar el Excel.", "error", e.message); }
    bExcel.disabled = false; bExcel.textContent = "Descargar Excel";
  };

  bPdf.onclick = async () => {
    aviso.classList.add("oculto");
    bPdf.disabled = true; bPdf.textContent = "Armando…";
    try {
      const r = await traer();
      if (r && r.pagos.length) await descargarPdf(yo, r.f, r.pagos, subtitulo(r.f));
      else if (r) avisar("No hay pagos en ese rango, no hay nada que descargar.");
    } catch (e) { avisar("No se pudo generar el PDF.", "error", e.message); }
    bPdf.disabled = false; bPdf.textContent = "Descargar PDF";
  };

  panel.appendChild(form);
  caja.appendChild(panel);
}

export function ultimosMeses(cuantos) {
  const lista = [];
  const d = new Date();
  for (let i = 0; i < cuantos; i++) {
    lista.push(d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0"));
    d.setMonth(d.getMonth() - 1);
  }
  return lista;
}

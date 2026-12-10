/* ============================================================
   actividad.js — Qué hizo cada quien, y desde cuándo
   Solo el rol FIX (Sistemas) entra aquí: es el rango superior.
   La lista es de solo lectura; nadie puede borrar el rastro
   desde la aplicación.
   ============================================================ */

import { sb, puede } from "./auth.js?v=202612101247";
import { el, boton } from "./pagos.js?v=202612101247";
import { fechaHora, nombreDelMes, ZONA } from "./datos.js?v=202612101247";
import { ultimosMeses, cargarPdf } from "./reportes.js?v=202612101247";

/* Nombres en castellano para lo que guarda la bitácora */
const ACCIONES = {
  ingresar: "Entró al sistema",
  salir:    "Cerró sesión",
  crear:    "Creó",
  editar:   "Editó",
  borrar:   "Borró",
  verificar:"Verificó un pago",
  enviar:   "Marcó un pago como enviado",
  deshacer: "Deshizo una verificación",
  cuadrar:  "Guardó el cuadre del día",
  consultar:"Consultó un pago por WhatsApp"
};

const ENTIDADES = {
  perfiles: "personas",
  pagos: "pagos",
  verificaciones: "pagos",
  sesion: "sesión",
  cuadre_diario: "cuadre"
};

export async function listarActividad(filtro) {
  /* Los filtros de rol y acción van en la consulta, no después.
     Antes se traían los 2000 movimientos más recientes y se filtraban
     aquí: con historial grande, el filtro mentía porque lo que buscabas
     podía estar fuera de esos 2000. */
  let q = sb
    .from("actividad")
    .select("id, rol, entidad, entidad_id, accion, detalle, creado_en, perfiles(nombres, apellidos, dni)")
    .gte("creado_en", filtro.desde + "T00:00:00" + ZONA)
    .lte("creado_en", filtro.hasta + "T23:59:59" + ZONA);

  if (filtro.rol)    q = q.eq("rol", filtro.rol);
  if (filtro.accion) q = q.eq("accion", filtro.accion);

  const { data, error } = await q
    .order("creado_en", { ascending: false })
    .limit(2000);

  if (error) { console.error("listarActividad", error); return { error: error.message, filas: [] }; }
  return { filas: data || [] };
}

function describir(f) {
  const base = ACCIONES[f.accion] || f.accion;
  if (f.entidad === "sesion") return base;
  const cosa = ENTIDADES[f.entidad] || f.entidad;
  if (["crear", "editar", "borrar"].includes(f.accion)) return base + " en " + cosa;
  return base;
}

function detalleLegible(f) {
  if (f.detalle === null || f.detalle === undefined) return "—";
  if (typeof f.detalle === "string") return f.detalle;
  try { return JSON.stringify(f.detalle); } catch (_) { return "—"; }
}

/* ============================================================
   PANTALLA
   ============================================================ */
export async function pintarActividad(caja, yo) {
  caja.innerHTML = "";

  if (!puede.verActividad(yo)) {
    caja.appendChild(el("div", "vacio", "Esta sección es solo para Sistemas (FIX)."));
    return;
  }

  /* ---- Filtros ---- */
  const panel = el("div", "panel");
  panel.style.marginBottom = "16px";
  panel.appendChild(el("h2", null, "Actividad de todos"));
  panel.appendChild(el("p", "mini",
    "Todo lo que hacen MAIN, FIX y TEAM queda aquí. Nadie puede borrarlo desde la aplicación."));

  const form = el("div", "formulario");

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

  function aplicarMes() {
    const m = selMes.value;
    fDesde.value = m + "-01";
    const [a, mm] = m.split("-").map(Number);
    fHasta.value = m + "-" + String(new Date(a, mm, 0).getDate()).padStart(2, "0");
  }
  selMes.onchange = () => { aplicarMes(); cargar(); };
  aplicarMes();

  const envDoble = el("div", "formulario-doble");
  const envRol = el("div", "formulario-campo");
  envRol.appendChild(el("label", "formulario-rotulo", "Rol"));
  const selRol = el("select", "campo-entrada");
  [["", "Todos los roles"], ["FIX", "Sistemas · FIX"], ["MAIN", "Dueño · MAIN"], ["TEAM", "Asesor · TEAM"]]
    .forEach(([v, t]) => {
      const o = document.createElement("option"); o.value = v; o.textContent = t; selRol.appendChild(o);
    });
  envRol.appendChild(selRol);

  const envAccion = el("div", "formulario-campo");
  envAccion.appendChild(el("label", "formulario-rotulo", "Acción"));
  const selAccion = el("select", "campo-entrada");
  const o0 = document.createElement("option"); o0.value = ""; o0.textContent = "Todas las acciones";
  selAccion.appendChild(o0);
  Object.entries(ACCIONES).forEach(([v, t]) => {
    const o = document.createElement("option"); o.value = v; o.textContent = t; selAccion.appendChild(o);
  });
  envAccion.appendChild(selAccion);

  envDoble.appendChild(envRol); envDoble.appendChild(envAccion);
  form.appendChild(envDoble);

  const botones = el("div", "formulario-botones");
  const bVer = boton("Ver", "boton");
  const bPdf = boton("Descargar historial en PDF", "boton boton-principal");
  botones.appendChild(bVer); botones.appendChild(bPdf);
  form.appendChild(botones);

  const aviso = el("div", "aviso oculto");
  form.appendChild(aviso);

  panel.appendChild(form);
  caja.appendChild(panel);

  /* ---- Resultado ---- */
  const panelLista = el("div", "panel");
  const titulo = el("h2", null, "Movimientos");
  panelLista.appendChild(titulo);
  const lista = el("div", "actividad-lista");
  panelLista.appendChild(lista);
  caja.appendChild(panelLista);

  let ultimas = [];

  function filtroActual() {
    return { desde: fDesde.value, hasta: fHasta.value, rol: selRol.value, accion: selAccion.value };
  }

  async function cargar() {
    lista.innerHTML = "";
    lista.appendChild(el("p", "tenue", "Cargando…"));
    aviso.classList.add("oculto");

    const f = filtroActual();
    if (!f.desde || !f.hasta || f.desde > f.hasta) {
      lista.innerHTML = "";
      lista.appendChild(el("div", "vacio", "Revisa las fechas."));
      return;
    }

    const r = await listarActividad(f);
    ultimas = r.filas;
    lista.innerHTML = "";

    if (r.error) {
      lista.appendChild(el("div", "vacio",
        "No se pudo leer la actividad. Si tu rol no es FIX, la base la bloquea a propósito."));
      return;
    }
    if (!ultimas.length) {
      lista.appendChild(el("div", "vacio", "No hay movimientos en ese rango."));
      titulo.textContent = "Movimientos";
      return;
    }

    titulo.textContent = "Movimientos (" + ultimas.length + ")";

    ultimas.forEach(f2 => {
      const info = window.CONFIG.ROLES[f2.rol] || { nombre: f2.rol, clase: "" };
      const quien = f2.perfiles
        ? f2.perfiles.nombres + " " + f2.perfiles.apellidos
        : "Cuenta borrada";

      const fila = el("div", "actividad-fila");
      fila.appendChild(el("div", "actividad-hora", fechaHora(f2.creado_en)));

      const medio = el("div", "actividad-medio");
      const cab = el("div", "actividad-quien");
      cab.appendChild(el("span", null, quien));
      cab.appendChild(el("span", "rol-insignia " + info.clase, f2.rol || "—"));
      medio.appendChild(cab);
      medio.appendChild(el("div", "actividad-que", describir(f2)));
      const det = detalleLegible(f2);
      if (det && det !== "—") medio.appendChild(el("div", "mini", det));
      fila.appendChild(medio);

      lista.appendChild(fila);
    });
  }

  bVer.onclick = cargar;

  bPdf.onclick = async () => {
    if (!ultimas.length) { await cargar(); }
    if (!ultimas.length) {
      aviso.className = "aviso aviso-error";
      aviso.textContent = "No hay nada que descargar en ese rango.";
      aviso.classList.remove("oculto");
      return;
    }
    bPdf.disabled = true; bPdf.textContent = "Armando PDF…";
    try {
      await pdfDeActividad(yo, filtroActual(), ultimas);
    } catch (e) {
      aviso.className = "aviso aviso-error";
      aviso.textContent = "No se pudo generar el PDF.";
      aviso.appendChild(el("div", "aviso-detalle", "Detalle técnico: " + e.message));
      aviso.classList.remove("oculto");
    }
    bPdf.disabled = false; bPdf.textContent = "Descargar historial en PDF";
  };

  await cargar();
}

/* ------------------------------------------------------------
   PDF del historial
   ------------------------------------------------------------ */
async function pdfDeActividad(yo, filtro, filas) {
  const JP = await cargarPdf();
  const doc = new JP({ orientation: "landscape", unit: "pt", format: "a4" });

  doc.setFontSize(15);
  doc.text("Historial de actividad", 40, 40);
  doc.setFontSize(9);
  doc.setTextColor(110);
  doc.text("Del " + filtro.desde + " al " + filtro.hasta +
           (filtro.rol ? " · rol " + filtro.rol : "") +
           (filtro.accion ? " · " + (ACCIONES[filtro.accion] || filtro.accion) : ""), 40, 56);
  doc.text("Generado por " + yo.nombres + " " + yo.apellidos + " (" + yo.rol + ") · " +
           fechaHora(new Date().toISOString()), 40, 69);

  doc.autoTable({
    head: [["Fecha y hora", "Persona", "Rol", "Qué hizo", "Detalle"]],
    body: filas.map(f => ([
      fechaHora(f.creado_en),
      f.perfiles ? f.perfiles.nombres + " " + f.perfiles.apellidos : "Cuenta borrada",
      f.rol || "—",
      describir(f),
      detalleLegible(f)
    ])),
    startY: 84,
    styles: { fontSize: 7.5, cellPadding: 3, overflow: "linebreak" },
    headStyles: { fillColor: [32, 38, 52] },
    alternateRowStyles: { fillColor: [246, 247, 250] },
    columnStyles: { 0: { cellWidth: 92 }, 2: { cellWidth: 42 }, 4: { cellWidth: 280 } }
  });

  doc.save("actividad_" + filtro.desde + "_a_" + filtro.hasta + ".pdf");
}

/* ============================================================
   datos.js — Consultas a la base y tiempo real
   Todo lo que habla con Supabase para leer o escribir pagos
   y verificaciones pasa por aquí.
   ============================================================ */

import { sb, registrarActividad } from "./auth.js?v=202612101247";

/* Hora de Lima. Perú no tiene horario de verano: el desfase nunca cambia. */
export const ZONA = "-05:00";

/* ------------------------------------------------------------
   Pagos del mes indicado ('2026-12'), más reciente primero.
   Lee de la vista v_pagos, que ya trae el estado calculado.
   ------------------------------------------------------------ */
export async function listarPagos(mes) {
  /* ocurrido_en guarda la hora con zona. Si mandamos la fecha sin zona,
     Postgres la lee como UTC y todo pago entre las 7 y las 12 de la noche
     se va al día siguiente: el cuadre del mes sale mal. Perú no cambia de
     hora en todo el año, así que -05:00 siempre es correcto. */
  const desde = mes + "-01T00:00:00" + ZONA;
  const hasta = siguienteMes(mes) + "-01T00:00:00" + ZONA;

  const { data, error } = await sb
    .from("v_pagos")
    .select("*")
    .gte("ocurrido_en", desde)
    .lt("ocurrido_en", hasta)
    .order("ocurrido_en", { ascending: false });

  if (error) { console.error("listarPagos", error); return []; }

  return await marcarNotis(data || [], desde, hasta);
}

/* ------------------------------------------------------------
   Los pagos marcados como "noti".

   Un aviso de crédito de Yape entra como un monto sin remitente,
   igual que un pago. Cuando alguien pulsa Noti, se guarda una
   verificación con accion 'noti' y ese movimiento deja de contar
   como dinero.

   La vista v_pagos no conoce ese estado —solo sabe de pendiente,
   verificado y enviado—, así que el estado se corrige aquí, sin
   tener que rehacer la vista.
   ------------------------------------------------------------ */
async function marcarNotis(pagos, desde, hasta) {
  if (!pagos.length) return pagos;

  const { data, error } = await sb
    .from("verificaciones")
    .select("pago_id, accion, creado_en")
    .in("pago_id", pagos.map(p => p.id))
    .order("creado_en", { ascending: true });

  if (error) { console.warn("marcarNotis", error.message); return pagos; }

  /* La última acción de cada pago manda */
  const ultima = {};
  (data || []).forEach(v => { ultima[v.pago_id] = v.accion; });

  pagos.forEach(p => { if (ultima[p.id] === "noti") p.estado = "noti"; });
  return pagos;
}

function siguienteMes(mes) {
  const [a, m] = mes.split("-").map(Number);
  return m === 12 ? (a + 1) + "-01" : a + "-" + String(m + 1).padStart(2, "0");
}

export function mesActual() {
  const d = new Date();
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0");
}

/* ------------------------------------------------------------
   Tiempo real: avisa cuando entra un pago o una verificación.
   Devuelve una función para desconectarse.
   ------------------------------------------------------------ */
export function escucharCambios(alCambiar) {
  const canal = sb
    .channel("cambios-pagos")
    .on("postgres_changes", { event: "*", schema: "public", table: "pagos" },
        (ev) => alCambiar("pago", ev))
    .on("postgres_changes", { event: "*", schema: "public", table: "verificaciones" },
        (ev) => alCambiar("verificacion", ev))
    .subscribe();

  return () => { try { sb.removeChannel(canal); } catch (_) {} };
}

/* ------------------------------------------------------------
   Verificar, marcar enviado o deshacer.
   Nunca modifica ni borra: siempre agrega una fila nueva,
   para que quede el rastro completo.
   ------------------------------------------------------------ */
export async function registrarVerificacion(perfil, pagoId, accion, nota) {
  const { error } = await sb.from("verificaciones").insert({
    pago_id: pagoId,
    perfil_id: perfil.id,
    accion: accion,
    nota: nota || null
  });

  if (error) {
    return { ok: false, error: "No tienes permiso para esa acción, o se perdió la conexión." };
  }

  await registrarActividad(perfil, "verificaciones", pagoId, accion);
  return { ok: true };
}

/* Texto de la notificación original. Vive en la tabla pagos, no en la
   vista, para no tener que tocar v_pagos. Se pide solo cuando alguien
   abre el botón "Noti", no en cada recarga. */
export async function textoCrudoDePago(pagoId) {
  const { data, error } = await sb
    .from("pagos")
    .select("texto_crudo")
    .eq("id", pagoId)
    .maybeSingle();
  if (error) return { error: error.message };
  return { texto: data ? data.texto_crudo : null };
}

/* Historial completo de un pago, para el detalle */
export async function historialDePago(pagoId) {
  const { data } = await sb
    .from("verificaciones")
    .select("accion, nota, creado_en, perfiles(nombres, apellidos, rol)")
    .eq("pago_id", pagoId)
    .order("creado_en", { ascending: false });
  return data || [];
}

/* ------------------------------------------------------------
   Resúmenes
   ------------------------------------------------------------ */
export function resumir(pagos) {
  /* Las notis no son plata: no suman al total ni cuentan como
     operación. Si contaran, un aviso de crédito de S/ 2,000
     inflaría el mes entero. */
  const reales = pagos.filter(p => p.estado !== "noti");
  const total  = reales.reduce((s, p) => s + Number(p.monto || 0), 0);

  return {
    total: total,
    operaciones: reales.length,
    ticket: reales.length ? total / reales.length : 0,
    pendientes: pagos.filter(p => p.estado === "pendiente").length,
    notis: pagos.filter(p => p.estado === "noti").length
  };
}

export function porCanal(pagos) {
  const o = {};
  pagos.filter(p => p.estado !== "noti").forEach(p => {
    const k = p.canal || "otro";
    if (!o[k]) o[k] = { nombre: p.canal_nombre || k, color: p.canal_color || "#888", n: 0, total: 0 };
    o[k].n++;
    o[k].total += Number(p.monto || 0);
  });
  return o;
}

export function porAsesor(pagos) {
  const o = {};
  pagos.filter(p => p.estado !== "noti").forEach(p => {
    if (!p.verificado_por) return;
    const k = p.verificado_por;
    if (!o[k]) o[k] = { nombre: p.verificado_por_nombre || "—", n: 0, total: 0 };
    o[k].n++;
    o[k].total += Number(p.monto || 0);
  });
  return o;
}

/* ------------------------------------------------------------
   Cuadre del día
   ------------------------------------------------------------ */
export async function guardarCuadre(perfil, fecha, operaciones, total, nota) {
  const { error } = await sb.from("cuadre_diario").upsert({
    fecha: fecha,
    ops_reportadas: operaciones,
    total_reportado: total,
    perfil_id: perfil.id,
    nota: nota || null
  });
  if (error) return { ok: false, error: "No se pudo guardar el cuadre." };
  await registrarActividad(perfil, "cuadre_diario", fecha, "cuadrar");
  return { ok: true };
}

export async function leerCuadre(fecha) {
  const { data } = await sb.from("cuadre_diario").select("*").eq("fecha", fecha).maybeSingle();
  return data;
}

/* ------------------------------------------------------------
   Formato
   ------------------------------------------------------------ */
export function soles(n) {
  const v = Number(n);
  return "S/ " + (isFinite(v) ? v : 0).toLocaleString("es-PE",
    { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

const MESES_CORTOS = ["ene","feb","mar","abr","may","jun","jul","ago","set","oct","nov","dic"];

export function horaRelativa(iso) {
  const d = new Date(iso);
  if (isNaN(d)) return String(iso || "");
  const hoy = new Date(); hoy.setHours(0, 0, 0, 0);
  const dd = new Date(d); dd.setHours(0, 0, 0, 0);
  const dif = Math.round((hoy - dd) / 86400000);
  const hora = String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
  if (dif === 0) return "hoy " + hora;
  if (dif === 1) return "ayer " + hora;
  return d.getDate() + " " + MESES_CORTOS[d.getMonth()] + " " + hora;
}

export function fechaHora(iso) {
  const d = new Date(iso);
  if (isNaN(d)) return "—";
  const p = (n) => String(n).padStart(2, "0");
  return p(d.getDate()) + "/" + p(d.getMonth() + 1) + "/" + d.getFullYear() +
         " " + p(d.getHours()) + ":" + p(d.getMinutes());
}

export function nombreDelMes(mes) {
  const M = ["enero","febrero","marzo","abril","mayo","junio",
             "julio","agosto","setiembre","octubre","noviembre","diciembre"];
  const [a, m] = mes.split("-");
  const n = M[Number(m) - 1] || mes;
  return n.charAt(0).toUpperCase() + n.slice(1) + " " + a;
}

export function mesesDisponibles(pagos) {
  const s = new Set([mesActual()]);
  pagos.forEach(p => {
    const d = new Date(p.ocurrido_en);
    if (!isNaN(d)) s.add(d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0"));
  });
  return [...s].sort().reverse();
}

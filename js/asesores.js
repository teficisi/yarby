/* ============================================================
   asesores.js — Alta, baja, edición y gráficos de personas
   FIX es el rango superior: puede con todos.
   MAIN administra, pero no puede tocar a un FIX.
   TEAM no entra aquí.
   ============================================================ */

import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";
import { sb, registrarActividad, puede } from "./auth.js?v=202612101247";
import { el, boton, confirmar } from "./pagos.js?v=202612101247";
import { soles, fechaHora, ZONA } from "./datos.js?v=202612101247";

/* ------------------------------------------------------------
   Cliente aparte, solo para dar de alta cuentas.
   Va con su propio almacenamiento para que crear a otra persona
   NO cierre la sesión de quien está administrando.
   ------------------------------------------------------------ */
const sbAlta = createClient(window.CONFIG.SUPABASE_URL, window.CONFIG.SUPABASE_KEY, {
  auth: {
    storageKey: "alta-temporal",
    persistSession: false,
    autoRefreshToken: false,
    detectSessionInUrl: false
  }
});

/* ============================================================
   LECTURA
   ============================================================ */
export async function listarPersonas() {
  const { data, error } = await sb
    .from("perfiles")
    .select("id, dni, nombres, apellidos, correo, rol, activo, foto_url, creado_en")
    .order("rol")
    .order("apellidos");
  if (error) { console.error("listarPersonas", error); return []; }
  return data || [];
}

/* Cuántos yapes verificó cada persona en el mes que se está viendo */
export async function verificacionesPorPersona(mes) {
  const desde = mes + "-01T00:00:00" + ZONA;
  const hasta = siguienteMes(mes) + "-01T00:00:00" + ZONA;

  const { data, error } = await sb
    .from("verificaciones")
    .select("perfil_id, accion, creado_en")
    .gte("creado_en", desde)
    .lt("creado_en", hasta);

  if (error) { console.error("verificacionesPorPersona", error); return {}; }

  const cuenta = {};
  (data || []).forEach(v => {
    if (!cuenta[v.perfil_id]) cuenta[v.perfil_id] = { verificar: 0, enviar: 0, deshacer: 0 };
    if (cuenta[v.perfil_id][v.accion] !== undefined) cuenta[v.perfil_id][v.accion]++;
  });
  return cuenta;
}

function siguienteMes(mes) {
  const [a, m] = mes.split("-").map(Number);
  return m === 12 ? (a + 1) + "-01" : a + "-" + String(m + 1).padStart(2, "0");
}

/* ============================================================
   ESCRITURA
   ============================================================ */

/* Crea la cuenta y el perfil. Devuelve { ok, error } */
export async function crearPersona(yo, datos) {
  const dni = String(datos.dni || "").trim();

  if (!/^[0-9]{8}$/.test(dni))        return { ok: false, error: "El DNI debe tener exactamente 8 dígitos." };
  if (!datos.nombres.trim())          return { ok: false, error: "Falta el nombre." };
  if (!datos.apellidos.trim())        return { ok: false, error: "Faltan los apellidos." };
  if ((datos.contrasena || "").length < 6) return { ok: false, error: "La contraseña debe tener 6 caracteres o más." };
  if (!puede.asignarRol(yo, datos.rol))    return { ok: false, error: "No puedes crear a alguien con ese rol." };

  /* ¿Ya existe ese DNI? */
  const { data: repetido } = await sb.from("perfiles").select("dni").eq("dni", dni).maybeSingle();
  if (repetido) return { ok: false, error: "Ya hay alguien registrado con el DNI " + dni + "." };

  const correo = window.dniACorreo(dni);

  const { data, error } = await sbAlta.auth.signUp({
    email: correo,
    password: datos.contrasena
  });

  if (error) {
    const crudo = (error.message || "").toLowerCase();
    if (crudo.includes("already registered") || crudo.includes("already been registered"))
      return { ok: false, error: "Ese DNI ya tiene cuenta, aunque no aparezca en la lista. Avisa a Sistemas." };
    return { ok: false, error: "No se pudo crear la cuenta.", detalle: error.message };
  }

  if (!data.user) return { ok: false, error: "Supabase no devolvió el usuario creado." };

  /* Si el proyecto pide confirmar el correo, la cuenta nace sin poder entrar.
     Como los correos son internos (@example.com) nunca llegaría nada. */
  const necesitaConfirmar = !data.session;

  const { error: errorPerfil } = await sb.from("perfiles").insert({
    id: data.user.id,
    dni: dni,
    nombres: datos.nombres.trim(),
    apellidos: datos.apellidos.trim(),
    correo: correo,
    rol: datos.rol,
    activo: true
  });

  await sbAlta.auth.signOut();

  if (errorPerfil) {
    return {
      ok: false,
      error: "La cuenta se creó pero el perfil no. Avisa a Sistemas.",
      detalle: errorPerfil.message
    };
  }

  await registrarActividad(yo, "perfiles", data.user.id, "crear",
    datos.rol + " " + datos.nombres + " " + datos.apellidos + " (DNI " + dni + ")");

  return {
    ok: true,
    aviso: necesitaConfirmar
      ? "Cuenta creada, pero el proyecto exige confirmar el correo y estos correos son internos. Sistemas debe apagar «Confirm email» en Supabase para que pueda entrar."
      : null
  };
}

/* Cambia nombres, apellidos, rol o estado */
export async function editarPersona(yo, persona, cambios) {
  if (!puede.editarA(yo, persona))
    return { ok: false, error: "No puedes editar a alguien de rango " + persona.rol + "." };
  if (cambios.rol && !puede.asignarRol(yo, cambios.rol))
    return { ok: false, error: "No puedes asignar el rol " + cambios.rol + "." };
  if (persona.id === yo.id && cambios.rol && cambios.rol !== yo.rol)
    return { ok: false, error: "No puedes cambiarte el rol a ti mismo." };

  const { error } = await sb.from("perfiles").update(cambios).eq("id", persona.id);
  if (error) return { ok: false, error: "No se pudo guardar.", detalle: error.message };

  await registrarActividad(yo, "perfiles", persona.id, "editar",
    persona.nombres + " " + persona.apellidos + " → " + JSON.stringify(cambios));
  return { ok: true };
}

/* Desactivar: la persona deja de poder entrar, pero su rastro queda */
export async function desactivarPersona(yo, persona) {
  if (persona.id === yo.id) return { ok: false, error: "No puedes desactivarte a ti mismo." };
  return editarPersona(yo, persona, { activo: false });
}

export async function activarPersona(yo, persona) {
  return editarPersona(yo, persona, { activo: true });
}

/* Borrar de verdad: se va el perfil Y la cuenta de acceso.
   Lo hace una función de Postgres, porque borrar la cuenta necesita
   permisos que el navegador no tiene ni debe tener. Si la persona ya
   verificó pagos, la función se niega: el historial quedaría sin dueño. */
export async function borrarPersona(yo, persona) {
  if (!puede.editarA(yo, persona))
    return { ok: false, error: "No puedes borrar a alguien de rango " + persona.rol + "." };
  if (persona.id === yo.id)
    return { ok: false, error: "No puedes borrarte a ti mismo." };

  const { data, error } = await sb.rpc("borrar_persona", { p_id: persona.id });

  if (error) {
    const crudo = error.message || "";

    const historial = crudo.match(/TIENE_HISTORIAL:(\d+)/);
    if (historial) {
      const n = Number(historial[1]);
      return {
        ok: false,
        conHistorial: true,
        error: persona.nombres + " ya verificó " + n + (n === 1 ? " pago" : " pagos") +
               ". Si la borras, el historial se queda sin dueño. Desactívala: " +
               "no podrá entrar y el rastro queda intacto."
      };
    }
    if (crudo.includes("borrar_persona") && crudo.includes("does not exist"))
      return { ok: false, error: "Falta correr el SQL de borrado en Supabase.", detalle: crudo };

    return { ok: false, error: "No se pudo borrar.", detalle: crudo };
  }

  await registrarActividad(yo, "perfiles", persona.id, "borrar",
    persona.rol + " " + persona.nombres + " " + persona.apellidos + " (DNI " + persona.dni + ")");
  return { ok: true, nombre: data };
}

/* ------------------------------------------------------------
   Cambiar la contraseña a una que elige el administrador.
   Solo FIX y MAIN, y MAIN nunca sobre una cuenta de Sistemas.
   ------------------------------------------------------------ */
export async function cambiarContrasena(yo, persona, nueva) {
  if (!puede.esAdmin(yo))
    return { ok: false, error: "Solo Sistemas (FIX) o el Dueño (MAIN) cambian contraseñas." };
  if (!puede.editarA(yo, persona))
    return { ok: false, error: "No puedes tocar la cuenta de alguien de rango " + persona.rol + "." };
  if ((nueva || "").length < 6)
    return { ok: false, error: "La contraseña debe tener 6 caracteres o más." };
  if (nueva !== nueva.trim())
    return { ok: false, error: "La contraseña empieza o termina con un espacio. Quítalo." };

  const { error } = await sb.rpc("cambiar_contrasena", { p_id: persona.id, p_nueva: nueva });

  if (error) {
    const crudo = error.message || "";
    if (crudo.includes("SIN_PERMISO"))
      return { ok: false, error: "La base rechazó el cambio: no tienes rango para esa cuenta." };
    if (crudo.includes("CORTA"))
      return { ok: false, error: "La contraseña debe tener 6 caracteres o más." };
    if (crudo.includes("cambiar_contrasena") && crudo.includes("does not exist"))
      return { ok: false, error: "Falta correr el SQL en Supabase.", detalle: crudo };
    return { ok: false, error: "No se pudo cambiar la contraseña.", detalle: crudo };
  }

  await registrarActividad(yo, "perfiles", persona.id, "editar",
    "cambió la contraseña de " + persona.nombres + " " + persona.apellidos);
  return { ok: true };
}

/* ------------------------------------------------------------
   Restablecer la contraseña.

   Las contraseñas se guardan cifradas y NO se pueden leer: ni
   Supabase ni nosotros podemos mostrar la que la persona eligió.
   Lo que sí se puede, y resuelve el caso real de "se me olvidó",
   es generar una nueva y enseñarla UNA sola vez en pantalla.
   ------------------------------------------------------------ */
export async function restablecerContrasena(yo, persona) {
  if (!puede.editarA(yo, persona))
    return { ok: false, error: "No puedes tocar la cuenta de alguien de rango " + persona.rol + "." };

  const { data, error } = await sb.rpc("restablecer_contrasena", { p_id: persona.id });

  if (error) {
    const crudo = error.message || "";
    if (crudo.includes("SIN_PERMISO"))
      return { ok: false, error: "La base rechazó el cambio: no tienes rango para esa cuenta." };
    if (crudo.includes("restablecer_contrasena") && crudo.includes("does not exist"))
      return { ok: false, error: "Falta correr el SQL de seguridad en Supabase.", detalle: crudo };
    return { ok: false, error: "No se pudo restablecer la contraseña.", detalle: crudo };
  }

  return { ok: true, clave: data };
}

/* ============================================================
   PANTALLA
   ============================================================ */
export async function pintarAsesores(caja, yo, mes) {
  caja.innerHTML = "";
  caja.appendChild(el("p", "tenue", "Cargando personas…"));

  const [personas, conteos] = await Promise.all([
    listarPersonas(),
    verificacionesPorPersona(mes)
  ]);

  const recargar = () => pintarAsesores(caja, yo, mes);

  caja.innerHTML = "";
  caja.appendChild(panelAlta(yo, recargar));
  caja.appendChild(panelRegistro(yo, personas, recargar));
  caja.appendChild(panelLista(yo, personas, conteos, recargar));
  caja.appendChild(panelGrafico(personas, conteos, mes));
}

/* ------------------------------------------------------------
   REGISTRO DE ASESORES
   La tabla de un vistazo: se marca una fila y los tres botones
   de arriba actúan sobre ella. La columna de acceso NO muestra
   la contraseña, porque no existe forma de leerla: ofrece
   generar una nueva.
   ------------------------------------------------------------ */
function panelRegistro(yo, personas, recargar) {
  const panel = el("div", "panel");
  panel.style.marginBottom = "16px";
  panel.appendChild(el("h2", null, "Registro de Asesores"));
  panel.appendChild(el("p", "mini",
    "Marca una fila y usa los botones. El DNI es el usuario con el que entra cada persona."));

  let seleccionada = null;

  /* ---- Botonera ---- */
  const barra = el("div", "registro-botones");
  const bEditar     = boton("Editar",     "boton boton-chico registro-editar");
  const bEliminar   = boton("Eliminar",   "boton boton-chico registro-eliminar");
  const bActualizar = boton("Actualizar", "boton boton-chico registro-actualizar");
  barra.appendChild(bEditar); barra.appendChild(bEliminar); barra.appendChild(bActualizar);
  panel.appendChild(barra);

  const aviso = el("div", "aviso oculto");
  panel.appendChild(aviso);

  function avisar(texto, tipo, detalle) {
    aviso.className = "aviso " + (tipo === "ok" ? "aviso-ok" : "aviso-error");
    aviso.textContent = texto;
    if (detalle) aviso.appendChild(el("div", "aviso-detalle", "Detalle técnico: " + detalle));
    aviso.classList.remove("oculto");
  }

  function exigirSeleccion() {
    if (!seleccionada) { avisar("Primero marca a una persona en la tabla."); return false; }
    if (!puede.editarA(yo, seleccionada)) {
      avisar("No puedes tocar a alguien de rango " + seleccionada.rol + ".");
      return false;
    }
    return true;
  }

  bActualizar.onclick = recargar;

  bEditar.onclick = () => {
    if (!exigirSeleccion()) return;
    abrirEdicion(seleccionada, yo, recargar);
  };

  bEliminar.onclick = async () => {
    if (!exigirSeleccion()) return;
    if (seleccionada.id === yo.id) { avisar("No puedes borrarte a ti mismo."); return; }
    const seguro = await confirmar({
      titulo: "¿Borrar a " + seleccionada.nombres + " " + seleccionada.apellidos + "?",
      texto: "Pierde el acceso para siempre. Su cuenta y su perfil se eliminan.",
      aceptar: "Sí, borrar", peligro: true
    });
    if (!seguro) return;
    const r = await borrarPersona(yo, seleccionada);
    if (!r.ok) { avisar(r.error, "error", r.detalle); return; }
    recargar();
  };

  /* ---- Tabla ---- */
  const envoltura = el("div", "tabla-envoltura");
  const tabla = el("table", "tabla-registro");

  const thead = document.createElement("thead");
  const filaCab = document.createElement("tr");
  ["N°", "Nombres", "Apellidos", "DNI", "Rol", "Contraseña", "Acceso"].forEach(t => {
    const th = document.createElement("th");
    th.textContent = t;
    filaCab.appendChild(th);
  });
  thead.appendChild(filaCab);
  tabla.appendChild(thead);

  const tbody = document.createElement("tbody");

  personas.forEach((p, i) => {
    const info = window.CONFIG.ROLES[p.rol] || { nombre: p.rol, clase: "" };
    const tr = document.createElement("tr");
    if (!p.activo) tr.className = "registro-inactiva";

    [String(i + 1), p.nombres, p.apellidos, p.dni].forEach(v => {
      const td = document.createElement("td");
      td.textContent = v;
      tr.appendChild(td);
    });

    const tdRol = document.createElement("td");
    tdRol.appendChild(el("span", "rol-insignia " + info.clase,
      (info.nombre || p.rol).toUpperCase() + " · " + p.rol));
    if (!p.activo) tdRol.appendChild(el("span", "persona-marca", " DESACTIVADA"));
    tr.appendChild(tdRol);

    /* Contraseña: los puntitos son fijos, no esconden nada.
       Supabase guarda un hash irreversible, así que la contraseña
       original no existe para mostrarla. Lo que sí se puede es
       ponerle una nueva, y eso lo hacen FIX y MAIN. */
    const tdClave = document.createElement("td");
    tdClave.className = "celda-clave";
    tdClave.appendChild(el("span", "clave-puntos", "••••••••"));
    tr.appendChild(tdClave);

    const tdAcceso = document.createElement("td");
    if (puede.esAdmin(yo) && puede.editarA(yo, p)) {
      const bCambiar = boton("Cambiar", "boton boton-chico");
      bCambiar.onclick = (e) => { e.stopPropagation(); abrirCambioDeClave(yo, p, avisar); };
      tdAcceso.appendChild(bCambiar);

      const bReset = boton("Restablecer", "boton boton-chico");
      bReset.onclick = async (e) => {
        e.stopPropagation();
        const seguro = await confirmar({
          titulo: "¿Generar una contraseña nueva para " + p.nombres + "?",
          texto: "La actual deja de servir en ese momento. La nueva se muestra una sola vez.",
          aceptar: "Sí, generar"
        });
        if (!seguro) return;
        bReset.disabled = true; bReset.textContent = "Generando…";
        const r = await restablecerContrasena(yo, p);
        bReset.disabled = false; bReset.textContent = "Restablecer";
        if (!r.ok) { avisar(r.error, "error", r.detalle); return; }
        mostrarClaveNueva(p, r.clave);
      };
      tdAcceso.appendChild(bReset);
    } else {
      tdAcceso.appendChild(el("span", "mini",
        puede.esAdmin(yo) ? "Rango superior" : "Solo FIX y MAIN"));
    }
    tr.appendChild(tdAcceso);

    tr.onclick = () => {
      seleccionada = p;
      tbody.querySelectorAll("tr").forEach(x => x.classList.remove("registro-marcada"));
      tr.classList.add("registro-marcada");
      aviso.classList.add("oculto");
    };

    tbody.appendChild(tr);
  });

  tabla.appendChild(tbody);
  envoltura.appendChild(tabla);
  panel.appendChild(envoltura);

  if (!personas.length)
    panel.appendChild(el("div", "vacio", "Todavía no hay nadie registrado."));

  return panel;
}

/* Ventana para ponerle una contraseña concreta a alguien */
function abrirCambioDeClave(yo, persona, avisar) {
  const fondo = el("div", "modal-fondo");
  const caja  = el("div", "modal-caja");

  caja.appendChild(el("h3", null, "Cambiar contraseña"));
  caja.appendChild(el("p", "tenue",
    "Para " + persona.nombres + " " + persona.apellidos + " · DNI " + persona.dni));

  const form = el("form", "formulario");

  const env = el("div", "formulario-campo");
  env.appendChild(el("label", "formulario-rotulo", "Contraseña nueva"));
  const fClave = el("input", "campo-entrada");
  fClave.type = "password";
  fClave.placeholder = "6 caracteres o más";
  fClave.autocomplete = "new-password";
  fClave.required = true;
  env.appendChild(fClave);
  form.appendChild(env);

  const bVer = boton("Ver", "boton boton-chico");
  bVer.type = "button";
  bVer.style.marginTop = "5px";
  bVer.onclick = () => {
    const viendo = fClave.type === "text";
    fClave.type = viendo ? "password" : "text";
    bVer.textContent = viendo ? "Ver" : "Ocultar";
  };
  env.appendChild(bVer);

  caja.appendChild(el("p", "mini",
    "La contraseña anterior no se puede consultar: Supabase la guarda cifrada " +
    "y no hay forma de leerla. Esto la reemplaza."));

  const aviso = el("div", "aviso oculto");
  form.appendChild(aviso);

  const fila = el("div", "modal-botones");
  const bCancelar = boton("Cancelar", "boton", () => fondo.remove());
  bCancelar.type = "button";
  const bGuardar = boton("Guardar", "boton boton-principal");
  bGuardar.type = "submit";
  fila.appendChild(bCancelar); fila.appendChild(bGuardar);
  form.appendChild(fila);

  form.onsubmit = async (e) => {
    e.preventDefault();
    bGuardar.disabled = true; bGuardar.textContent = "Guardando…";
    const r = await cambiarContrasena(yo, persona, fClave.value);
    bGuardar.disabled = false; bGuardar.textContent = "Guardar";
    if (!r.ok) {
      aviso.className = "aviso aviso-error";
      aviso.textContent = r.error;
      if (r.detalle) aviso.appendChild(el("div", "aviso-detalle", "Detalle técnico: " + r.detalle));
      aviso.classList.remove("oculto");
      return;
    }
    fondo.remove();
    avisar("Contraseña cambiada. Pásasela en persona a " + persona.nombres + ".", "ok");
  };

  caja.appendChild(form);
  fondo.appendChild(caja);
  fondo.onclick = (e) => { if (e.target === fondo) fondo.remove(); };
  document.body.appendChild(fondo);
  fClave.focus();
}

/* La contraseña nueva se ve una vez. No se guarda ni se vuelve a mostrar. */
function mostrarClaveNueva(persona, clave) {
  const fondo = el("div", "modal-fondo");
  const caja  = el("div", "modal-caja");

  caja.appendChild(el("h3", null, "Contraseña nueva"));
  caja.appendChild(el("p", "tenue",
    "Para " + persona.nombres + " " + persona.apellidos + " · DNI " + persona.dni));

  caja.appendChild(el("div", "clave-nueva", clave));

  caja.appendChild(el("div", "aviso aviso-error",
    "Cópiala ahora y pásasela en persona. En cuanto cierres esta ventana " +
    "no hay forma de volver a verla: habría que generar otra."));

  const fila = el("div", "modal-botones");
  const bCopiar = boton("Copiar", "boton", async () => {
    try {
      await navigator.clipboard.writeText(clave);
      bCopiar.textContent = "Copiada ✓";
    } catch (_) {
      bCopiar.textContent = "Cópiala a mano";
    }
  });
  const bCerrar = boton("Listo, ya la copié", "boton boton-principal", () => fondo.remove());
  fila.appendChild(bCopiar); fila.appendChild(bCerrar);
  caja.appendChild(fila);

  fondo.appendChild(caja);
  document.body.appendChild(fondo);
}

/* ---------- Formulario de alta ---------- */
function panelAlta(yo, recargar) {
  const panel = el("div", "panel");
  panel.style.marginBottom = "16px";
  panel.appendChild(el("h2", null, "Agregar una persona"));
  panel.appendChild(el("p", "mini", "El DNI será su usuario para entrar."));

  const form = el("form", "formulario");

  const fNombres   = campo(form, "Nombres",   "text", "Ej. Sebastián");
  const fApellidos = campo(form, "Apellidos", "text", "Ej. Ramírez Ortiz");
  const fDni       = campo(form, "DNI",       "text", "8 dígitos");
  fDni.inputMode = "numeric"; fDni.maxLength = 8;

  /* Rol: solo los que esta persona tiene permitido asignar */
  const envRol = el("div", "formulario-campo");
  envRol.appendChild(el("label", "formulario-rotulo", "Rol"));
  const selRol = el("select", "campo-entrada");
  puede.rolesAsignables(yo).forEach(codigo => {
    const info = window.CONFIG.ROLES[codigo];
    const o = document.createElement("option");
    o.value = codigo;
    o.textContent = info.nombre + " · " + codigo;
    selRol.appendChild(o);
  });
  selRol.value = "TEAM";
  envRol.appendChild(selRol);
  form.appendChild(envRol);

  const fClave = campo(form, "Contraseña", "password", "6 caracteres o más");
  fClave.autocomplete = "new-password";

  /* Ojo para ver la contraseña, igual que en el login */
  const verClave = boton("Ver", "boton boton-chico");
  verClave.type = "button";
  verClave.style.marginTop = "5px";
  verClave.onclick = () => {
    const viendo = fClave.type === "text";
    fClave.type = viendo ? "password" : "text";
    verClave.textContent = viendo ? "Ver" : "Ocultar";
  };
  fClave.parentNode.appendChild(verClave);

  const aviso = el("div", "aviso oculto");
  form.appendChild(aviso);

  const enviar = boton("Agregar persona", "boton boton-principal");
  enviar.type = "submit";
  form.appendChild(enviar);

  form.onsubmit = async (e) => {
    e.preventDefault();
    enviar.disabled = true;
    enviar.textContent = "Creando…";

    const r = await crearPersona(yo, {
      nombres: fNombres.value,
      apellidos: fApellidos.value,
      dni: fDni.value,
      rol: selRol.value,
      contrasena: fClave.value
    });

    enviar.disabled = false;
    enviar.textContent = "Agregar persona";

    if (!r.ok) {
      mostrarAviso(aviso, r.error, "error", r.detalle);
      return;
    }
    mostrarAviso(aviso, r.aviso || "Listo. Ya puede entrar con su DNI.", r.aviso ? "error" : "ok");
    form.reset();
    setTimeout(recargar, r.aviso ? 4000 : 900);
  };

  panel.appendChild(form);
  return panel;
}

function campo(form, rotulo, tipo, pista) {
  const env = el("div", "formulario-campo");
  env.appendChild(el("label", "formulario-rotulo", rotulo));
  const inp = el("input", "campo-entrada");
  inp.type = tipo;
  inp.placeholder = pista || "";
  inp.required = true;
  env.appendChild(inp);
  form.appendChild(env);
  return inp;
}

function mostrarAviso(caja, texto, tipo, detalle) {
  caja.className = "aviso " + (tipo === "ok" ? "aviso-ok" : "aviso-error");
  caja.textContent = texto;
  if (detalle) {
    const d = el("div", "aviso-detalle", "Detalle técnico: " + detalle);
    caja.appendChild(d);
  }
  caja.classList.remove("oculto");
}

/* ---------- Lista de personas ---------- */
function panelLista(yo, personas, conteos, recargar) {
  const panel = el("div", "panel");
  panel.style.marginBottom = "16px";
  panel.appendChild(el("h2", null, "Personas con acceso"));
  panel.appendChild(el("p", "mini",
    personas.length + (personas.length === 1 ? " persona registrada." : " personas registradas.")));

  const lista = el("div", "persona-lista");

  personas.forEach(p => {
    const info = window.CONFIG.ROLES[p.rol] || { nombre: p.rol, color: "#888", clase: "" };
    const c = conteos[p.id] || { verificar: 0 };
    const fila = el("div", "persona-fila" + (p.activo ? "" : " persona-inactiva"));

    /* Avatar */
    if (p.foto_url) {
      const img = document.createElement("img");
      img.className = "persona-avatar"; img.src = p.foto_url; img.alt = "";
      fila.appendChild(img);
    } else {
      fila.appendChild(el("div", "persona-avatar persona-avatar-vacio",
        (p.nombres[0] || "") + (p.apellidos[0] || "")));
    }

    /* Datos */
    const datos = el("div", "persona-datos");
    const linea1 = el("div", "persona-nombre",
      p.nombres + " " + p.apellidos + (p.id === yo.id ? " (tú)" : ""));
    datos.appendChild(linea1);
    const linea2 = el("div", "mini");
    linea2.appendChild(el("span", "rol-insignia " + info.clase, info.nombre + " · " + p.rol));
    linea2.appendChild(el("span", null, "  DNI " + p.dni));
    linea2.appendChild(el("span", null, "  ·  " + c.verificar +
      (c.verificar === 1 ? " verificación este mes" : " verificaciones este mes")));
    if (!p.activo) linea2.appendChild(el("span", "persona-marca", "  ·  DESACTIVADA"));
    datos.appendChild(linea2);
    fila.appendChild(datos);

    /* Botones */
    const acciones = el("div", "persona-acciones");

    if (puede.editarA(yo, p)) {
      const bEditar = boton("Editar", "boton boton-chico");
      bEditar.onclick = () => abrirEdicion(p, yo, recargar);
      acciones.appendChild(bEditar);

      if (p.id !== yo.id) {
        const bEstado = boton(p.activo ? "Desactivar" : "Activar", "boton boton-chico");
        bEstado.onclick = async () => {
          const r = p.activo ? await desactivarPersona(yo, p) : await activarPersona(yo, p);
          if (!r.ok) alert(r.error); else recargar();
        };
        acciones.appendChild(bEstado);

        const bBorrar = boton("Borrar", "boton boton-chico boton-peligro");
        bBorrar.onclick = async () => {
          const seguro = await confirmar({
            titulo: "¿Borrar a " + p.nombres + " " + p.apellidos + "?",
            texto: "Pierde el acceso para siempre.",
            aceptar: "Sí, borrar", peligro: true
          });
          if (!seguro) return;
          const r = await borrarPersona(yo, p);
          if (!r.ok) alert(r.error); else recargar();
        };
        acciones.appendChild(bBorrar);
      }
    } else {
      acciones.appendChild(el("span", "mini", "Rango superior"));
    }

    fila.appendChild(acciones);
    lista.appendChild(fila);
  });

  panel.appendChild(lista);
  return panel;
}

/* ---------- Edición en línea ---------- */
function abrirEdicion(persona, yo, recargar) {
  const fondo = el("div", "modal-fondo");
  const caja = el("div", "modal-caja");
  caja.appendChild(el("h2", null, "Editar persona"));
  caja.appendChild(el("p", "mini", "DNI " + persona.dni + " · el DNI no se cambia."));

  const form = el("form", "formulario");

  const fNombres = campo(form, "Nombres", "text", "");
  fNombres.value = persona.nombres;
  const fApellidos = campo(form, "Apellidos", "text", "");
  fApellidos.value = persona.apellidos;

  const envRol = el("div", "formulario-campo");
  envRol.appendChild(el("label", "formulario-rotulo", "Rol"));
  const selRol = el("select", "campo-entrada");
  puede.rolesAsignables(yo).forEach(codigo => {
    const info = window.CONFIG.ROLES[codigo];
    const o = document.createElement("option");
    o.value = codigo; o.textContent = info.nombre + " · " + codigo;
    selRol.appendChild(o);
  });
  if ([...selRol.options].some(o => o.value === persona.rol)) selRol.value = persona.rol;
  envRol.appendChild(selRol);
  form.appendChild(envRol);

  const aviso = el("div", "aviso oculto");
  form.appendChild(aviso);

  const fila = el("div", "modal-botones");
  const bGuardar = boton("Guardar cambios", "boton boton-principal");
  bGuardar.type = "submit";
  const bCancelar = boton("Cancelar", "boton");
  bCancelar.type = "button";
  bCancelar.onclick = () => fondo.remove();
  fila.appendChild(bCancelar);
  fila.appendChild(bGuardar);
  form.appendChild(fila);

  form.onsubmit = async (e) => {
    e.preventDefault();
    const r = await editarPersona(yo, persona, {
      nombres: fNombres.value.trim(),
      apellidos: fApellidos.value.trim(),
      rol: selRol.value
    });
    if (!r.ok) { mostrarAviso(aviso, r.error, "error", r.detalle); return; }
    fondo.remove();
    recargar();
  };

  caja.appendChild(form);
  caja.appendChild(el("p", "mini",
    "La contraseña no se cambia desde aquí: eso necesita la llave de servicio y se hará desde Supabase."));
  fondo.appendChild(caja);
  fondo.onclick = (e) => { if (e.target === fondo) fondo.remove(); };
  document.body.appendChild(fondo);
}

/* ---------- Gráfico de verificaciones ---------- */
function panelGrafico(personas, conteos, mes) {
  const panel = el("div", "panel");
  panel.appendChild(el("h2", null, "Yapes verificados por persona"));
  panel.appendChild(el("p", "mini", "Mes en pantalla. Solo cuenta la acción de verificar."));

  const activas = personas.filter(p => p.activo);
  const filas = activas
    .map(p => ({ p: p, n: (conteos[p.id] || {}).verificar || 0 }))
    .sort((a, b) => b.n - a.n);

  const mayor = Math.max(1, ...filas.map(f => f.n));
  const total = filas.reduce((s, f) => s + f.n, 0);

  if (!total) {
    panel.appendChild(el("p", "vacio", "Nadie ha verificado pagos este mes todavía."));
    return panel;
  }

  const grafico = el("div", "grafico");
  filas.forEach(f => {
    const info = window.CONFIG.ROLES[f.p.rol] || { color: "#888" };
    const fila = el("div", "grafico-fila");
    fila.appendChild(el("div", "grafico-rotulo", f.p.nombres + " " + f.p.apellidos));
    const pista = el("div", "grafico-pista");
    const barra = el("div", "grafico-barra");
    barra.style.width = Math.round(f.n / mayor * 100) + "%";
    barra.style.background = info.color;
    pista.appendChild(barra);
    fila.appendChild(pista);
    fila.appendChild(el("div", "grafico-valor", String(f.n)));
    grafico.appendChild(fila);
  });

  panel.appendChild(grafico);
  panel.appendChild(el("p", "mini", "Total del mes: " + total +
    (total === 1 ? " verificación." : " verificaciones.")));
  return panel;
}

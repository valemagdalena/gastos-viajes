const CATEGORIAS = {
  "Transporte": "🚌", "Restaurante": "🍽️", "Alojamiento": "🏨", "Shopping": "🛍️",
  "Actividades": "🎟️", "Supermercado": "🛒", "Tragos y alcohol": "🍹", "Café": "☕",
  "Vuelos": "✈️", "Salud y farmacia": "💊", "Lavandería": "🧺", "Otros": "📦"
};
// Un color fijo por categoría, en el mismo orden de CATEGORIAS.
const COLORES = ["#2563eb", "#ea580c", "#7c3aed", "#db2777", "#16a34a", "#65a30d", "#be123c",
  "#92400e", "#0891b2", "#0d9488", "#c026d3", "#64748b"];
const color = (c) => COLORES[Object.keys(CATEGORIAS).indexOf(c)];
const PAGOS = { "Tarjeta": "💳", "Dinero": "💵" };
const PAGOS_ANTIGUOS = { "Tarjeta de crédito": "Tarjeta", "Efectivo": "Dinero" };
// Categorías que ya no existen: sus gastos pasan a "Otros".
const ANTIGUAS = ["Propinas", "Entretenimiento"];
const normalizar = (lista) => lista.forEach((v) => v.gastos.forEach((g) => {
  if (ANTIGUAS.includes(g.categoria)) g.categoria = "Otros";
  g.pago = PAGOS_ANTIGUOS[g.pago] ?? g.pago;
}));
const CLAVE = "gastos-viajes";
const $ = (id) => document.getElementById(id);
let viajes = JSON.parse(localStorage.getItem(CLAVE) || "[]");
normalizar(viajes);
let actual = null;   // viaje abierto
let editando = null; // gasto que se está editando

const guardar = () => localStorage.setItem(CLAVE, JSON.stringify(viajes));
// El signo va antes del monto. La moneda del viaje se muestra con su signo ($, €, ₫);
// las demás, con su código, para no confundirlas.
const dinero = (n, moneda = actual.moneda) => {
  const signo = new Intl.NumberFormat("es-ES", {
    style: "currency", currency: moneda, currencyDisplay: moneda === actual.moneda ? "narrowSymbol" : "symbol"
  }).formatToParts(0).find((p) => p.type === "currency").value;
  const decimales = new Intl.NumberFormat("es-ES", { style: "currency", currency: moneda }).resolvedOptions().maximumFractionDigits;
  const numero = n.toLocaleString("es-ES", { minimumFractionDigits: decimales, maximumFractionDigits: decimales, useGrouping: "always" });
  return signo + (/[A-Z]$/.test(signo) ? " " : "") + numero;
};
const fecha = (iso) => new Date(iso + "T00:00:00Z").toLocaleDateString("es-ES", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const diasEntre = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000) + 1;
const hoy = () => new Date().toLocaleDateString("sv-SE");
const suma = (lista) => lista.reduce((s, g) => s + (g.convertido ?? g.monto), 0); // en la moneda del viaje
let convertidoManual = false; // true si escribiste tú el equivalente

function crear(tag, texto, clase) {
  const el = document.createElement(tag);
  if (texto) el.textContent = texto;
  if (clase) el.className = clase;
  return el;
}
function fila(izq, der, clase = "", tag = "div") {
  const el = crear(tag, "", "fila " + clase);
  el.append(crear("span", izq), crear("span", der));
  return el;
}
function agrupar(lista, campo) {
  return lista.reduce((g, x) => ((g[x[campo]] ||= []).push(x), g), {});
}

// Acepta coma o punto decimal, y puntos de miles ("1.500" o "1.500,50").
function numero(texto) {
  let t = texto.replace(/\s/g, "");
  if (t.includes(",")) t = t.replace(/\./g, "").replace(",", ".");
  else if (/^[1-9]\d{0,2}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, "");
  return /^\d*\.?\d+$|^\d+\.$/.test(t) ? Number(t) : NaN;
}
const escribir = (n) => String(n).replace(".", ",");

function carpeta(v) {
  const b = crear("button");
  b.append(crear("strong", v.nombre));
  b.append(crear("div", `${fecha(v.inicio)} – ${fecha(v.fin)}`, "suave"));
  b.onclick = () => abrir(v);
  return b;
}
// Arriba el viaje en curso y los próximos; abajo los que ya terminaron.
function mostrarViajes() {
  actual = null;
  $("vista-viaje").hidden = true;
  $("vista-viajes").hidden = false;
  const h = hoy();
  const porInicio = [...viajes].sort((x, y) => x.inicio.localeCompare(y.inicio));
  const grupos = [
    ["Viaje en curso", porInicio.filter((v) => v.inicio <= h && v.fin >= h)],
    ["Próximos viajes", porInicio.filter((v) => v.inicio > h)]
  ];
  $("actuales").replaceChildren(...grupos.filter(([, l]) => l.length).map(([titulo, l]) => {
    const caja = crear("div", "", "carpetas");
    caja.append(crear("h2", titulo), ...l.map(carpeta));
    return caja;
  }));
  const pasados = viajes.filter((v) => v.fin < h).sort((x, y) => y.fin.localeCompare(x.fin));
  $("carpetas").replaceChildren(...pasados.map(carpeta));
  if (!pasados.length) $("carpetas").append(crear("p", "Aún no tienes viajes pasados.", "suave"));
}

function abrir(v) {
  actual = v;
  $("vista-viajes").hidden = true;
  $("vista-viaje").hidden = false;
  limpiarFormulario();
  pintar();
}

// Tipos de cambio de un servicio gratuito (fawazahmed0/currency-api).
// Solo se le envían la moneda y la fecha, nunca tus gastos.
const cambios = {}; // consultas ya hechas
function buscarCambio(de, a, dia) {
  const version = dia < hoy() ? dia : "latest";
  const ruta = `v1/currencies/${de.toLowerCase()}.json`;
  const clave = version + ruta;
  cambios[clave] ||= fetch(`https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@${version}/${ruta}`)
    .then((r) => (r.ok ? r : fetch(`https://${version}.currency-api.pages.dev/${ruta}`)))
    .then((r) => { if (!r.ok) throw new Error("sin datos"); return r.json(); })
    .catch((e) => { delete cambios[clave]; throw e; });
  return cambios[clave].then((datos) => datos[de.toLowerCase()][a.toLowerCase()]);
}

// Muestra el campo de equivalente solo si se paga en otra moneda y lo calcula.
let consulta = 0; // para ignorar respuestas que llegan tarde
async function actualizarConvertido() {
  const esta = ++consulta;
  const moneda = $("g-moneda").value, destino = actual.moneda, otra = moneda !== destino;
  const texto = $("texto-convertido");
  $("caja-convertido").hidden = !otra;
  $("g-convertido").required = otra;
  texto.textContent = `¿Cuánto es en ${destino}?`;
  if (!otra || convertidoManual) return;
  $("g-convertido").value = "";
  const monto = numero($("g-monto").value), dia = $("g-fecha").value;
  if (!monto || !dia) return;
  texto.textContent = "Buscando el tipo de cambio…";
  try {
    const cambio = await buscarCambio(moneda, destino, dia);
    if (esta !== consulta || convertidoManual) return;
    $("g-convertido").value = escribir((monto * cambio).toFixed(2));
    texto.textContent = `Equivale en ${destino} (puedes corregirlo)`;
  } catch {
    if (esta !== consulta) return;
    texto.textContent = `No encontré el cambio. Escribe cuánto es en ${destino}`;
  }
}

function mostrarFormulario(visible) {
  $("form-gasto").hidden = !visible;
  $("abrir-gasto").hidden = visible;
}

function limpiarFormulario() {
  editando = null;
  $("form-gasto").reset();
  const h = hoy();
  $("g-fecha").value = h >= actual.inicio && h <= actual.fin ? h : actual.inicio;
  $("titulo-form").textContent = "Agregar gasto";
  $("guardar").textContent = "Agregar";
  $("borrar-gasto").hidden = true;
  mostrarFormulario(false);
  $("g-moneda").value = actual.gastos.at(-1)?.moneda ?? actual.moneda;
  convertidoManual = false;
  actualizarConvertido();
}

function editar(g) {
  editando = g;
  for (const c of ["titulo", "fecha"]) $("g-" + c).value = g[c];
  $("g-monto").value = escribir(g.monto);
  $("form-gasto").elements.categoria.value = g.categoria;
  $("form-gasto").elements.pago.value = g.pago;
  $("g-moneda").value = g.moneda ?? actual.moneda;
  $("g-convertido").value = g.convertido ? escribir(g.convertido) : "";
  convertidoManual = true;
  actualizarConvertido();
  convertidoManual = false;
  $("titulo-form").textContent = "Editar gasto";
  $("guardar").textContent = "Guardar cambios";
  $("borrar-gasto").hidden = false;
  mostrarFormulario(true);
  $("form-gasto").scrollIntoView({ behavior: "smooth" });
}

function pintar() {
  const v = actual, total = suma(v.gastos), h = hoy();
  // En un viaje en curso se divide por los días transcurridos; si no, por la duración total.
  const enCurso = h >= v.inicio && h <= v.fin;
  const dias = diasEntre(v.inicio, enCurso ? h : v.fin);
  $("titulo").textContent = v.nombre;
  $("fechas").textContent = `${fecha(v.inicio)} – ${fecha(v.fin)} · ${diasEntre(v.inicio, v.fin)} días`;
  $("total").textContent = dinero(total);
  $("promedio").textContent = dinero(total / dias);
  $("base").textContent = enCurso ? `en ${dias} días transcurridos` : `en ${dias} días de viaje`;

  const porCategoria = Object.entries(agrupar(v.gastos, "categoria")).sort((a, b) => suma(b[1]) - suma(a[1]));
  let desde = 0;
  const porciones = porCategoria.map(([c, l]) => {
    const hasta = desde + (suma(l) / total) * 100;
    const porcion = `${color(c)} ${desde}% ${hasta}%`;
    desde = hasta;
    return porcion;
  });
  const pastel = crear("div", "", "pastel");
  pastel.style.background = `conic-gradient(${porciones.join(", ")})`;
  pastel.setAttribute("role", "img");
  pastel.setAttribute("aria-label", "Gráfico de gastos por categoría");
  const leyenda = porCategoria.map(([c, l]) => {
    const pct = (suma(l) / total).toLocaleString("es-ES", { style: "percent", maximumFractionDigits: 1 });
    const f = fila(`${CATEGORIAS[c]} ${c}`, `${pct} · ${dinero(suma(l))}`);
    const punto = crear("i", "", "punto");
    punto.style.background = color(c);
    f.prepend(punto);
    f.firstChild.nextSibling.style.flex = "1";
    return f;
  });
  $("categorias").replaceChildren(...(v.gastos.length ? [pastel, ...leyenda] : []));
  $("pista").hidden = !v.gastos.length;
  if (!v.gastos.length) $("categorias").append(crear("span", "Aún no hay gastos.", "suave"));

  const porDia = agrupar(v.gastos, "fecha");
  $("dias").replaceChildren(...Object.keys(porDia).sort().reverse().map((d) => {
    const caja = crear("div", "", "tarjeta");
    caja.append(fila(fecha(d), dinero(suma(porDia[d])), "cabecera"));
    for (const [c, lista] of Object.entries(agrupar([...porDia[d]].reverse(), "categoria"))) {
      caja.append(crear("p", `${CATEGORIAS[c]} ${c}`, "grupo"));
      for (const g of lista) {
        const f = fila(g.titulo, g.convertido ? `${dinero(g.monto, g.moneda)} → ${dinero(g.convertido)}` : dinero(g.monto), "gasto", "button");
        f.type = "button";
        f.firstChild.append(crear("small", g.pago, "pago"));
        f.onclick = () => editar(g);
        caja.append(f);
      }
    }
    return caja;
  }));
}

function crearCuadros(contenedor, grupo, opciones) {
  for (const [valor, emoji] of Object.entries(opciones)) {
    const cuadro = crear("label", "", "cuadro"), opcion = crear("input");
    opcion.type = "radio";
    opcion.name = grupo;
    opcion.value = valor;
    opcion.required = true;
    cuadro.append(opcion, crear("span", emoji, "emoji"), crear("span", valor));
    $(contenedor).append(cuadro);
  }
}
crearCuadros("g-categoria", "categoria", CATEGORIAS);
crearCuadros("g-pago", "pago", PAGOS);

for (const o of $("v-moneda").options) $("g-moneda").add(new Option(o.text, o.value));
$("g-moneda").onchange = () => { convertidoManual = false; actualizarConvertido(); };
$("g-monto").oninput = () => actualizarConvertido();
$("g-fecha").onchange = () => actualizarConvertido();
$("g-convertido").oninput = () => { convertidoManual = true; };

$("v-inicio").onchange = () => { $("v-fin").min = $("v-inicio").value; };

$("form-viaje").onsubmit = (ev) => {
  ev.preventDefault();
  const v = { nombre: $("v-nombre").value.trim(), inicio: $("v-inicio").value, fin: $("v-fin").value, moneda: $("v-moneda").value, gastos: [] };
  if (v.fin < v.inicio) return alert("La fecha de término no puede ser anterior a la de comienzo.");
  viajes.push(v);
  guardar();
  ev.target.reset();
  abrir(v);
};

$("form-gasto").onsubmit = (ev) => {
  ev.preventDefault();
  const g = {};
  for (const c of ["titulo", "monto", "fecha"]) g[c] = $("g-" + c).value;
  g.categoria = $("form-gasto").elements.categoria.value;
  g.titulo = g.titulo.trim() || g.categoria;
  g.pago = $("form-gasto").elements.pago.value;
  g.monto = numero(g.monto);
  g.moneda = $("g-moneda").value;
  g.convertido = g.moneda === actual.moneda ? null : numero($("g-convertido").value);
  if (!(g.monto > 0) || (g.convertido !== null && !(g.convertido > 0))) return alert("Escribe el monto en números, por ejemplo 12,50.");
  if (editando) Object.assign(editando, g);
  else actual.gastos.push(g);
  guardar(); limpiarFormulario(); pintar();
};

$("cancelar").onclick = limpiarFormulario;
$("abrir-gasto").onclick = () => { mostrarFormulario(true); $("g-monto").focus(); };
$("borrar-gasto").onclick = () => {
  if (!confirm(`¿Borrar "${editando.titulo}"?`)) return;
  actual.gastos.splice(actual.gastos.indexOf(editando), 1);
  guardar(); limpiarFormulario(); pintar();
};
$("volver").onclick = mostrarViajes;

$("exportar").onclick = async () => {
  const nombre = `copia-gastos-viajes-${hoy()}.json`;
  const archivo = new File([JSON.stringify(viajes)], nombre, { type: "text/plain" });
  // En el teléfono se abre el menú de compartir (Archivos, Drive, correo...).
  if (matchMedia("(pointer: coarse)").matches && navigator.canShare?.({ files: [archivo] })) {
    try { return await navigator.share({ files: [archivo] }); }
    catch (e) { if (e.name === "AbortError") return; }
  }
  const enlace = crear("a");
  enlace.href = URL.createObjectURL(archivo);
  enlace.download = nombre;
  enlace.click();
  setTimeout(() => URL.revokeObjectURL(enlace.href), 1000);
};

const copiaValida = (datos) => Array.isArray(datos) && datos.every((v) =>
  v && v.nombre && v.inicio && v.fin && v.moneda && Array.isArray(v.gastos) &&
  v.gastos.every((g) => g && g.titulo && g.fecha && (g.categoria in CATEGORIAS || ANTIGUAS.includes(g.categoria)) && Number.isFinite(g.monto)));

$("importar").onclick = () => $("archivo").click();
$("archivo").onchange = async () => {
  const archivo = $("archivo").files[0];
  $("archivo").value = "";
  if (!archivo) return;
  let datos;
  try { datos = JSON.parse(await archivo.text()); } catch { datos = null; }
  if (!copiaValida(datos)) return alert("Ese archivo no es una copia de esta app.");
  if (viajes.length && !confirm(`Se reemplazarán tus ${viajes.length} viajes actuales por los ${datos.length} de la copia. ¿Continuar?`)) return;
  viajes = datos;
  normalizar(viajes);
  guardar();
  mostrarViajes();
};
$("borrar-viaje").onclick = () => {
  if (!confirm(`¿Borrar el viaje "${actual.nombre.toUpperCase()}" y todos sus gastos?`)) return;
  viajes.splice(viajes.indexOf(actual), 1);
  guardar(); mostrarViajes();
};

mostrarViajes();

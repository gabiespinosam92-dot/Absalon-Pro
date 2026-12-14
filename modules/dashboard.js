/* ==========================================================
   ABSALON PRO
   modules/dashboard.js
   Sprint 9.6 - Mano de Obra Real, Agenda Sincronizada y Control Automático de Garantías
========================================================== */
import { getAll } from "./storage.js";

const CLAVE_GARANTIAS_EMITIDAS = "absalon_garantias_emitidas";
const CLAVE_RECIBOS_CLIENTES = "absalon_recibos_clientes";
const CLAVE_PAGOS_OBREROS = "absalon_pagos_obreros";

class Dashboard {
    constructor() {
        this.clientes = [];
        this.presupuestos = [];
        this.plantillasGarantias = [];
    }

    async load() {
        this.workspace = document.getElementById("workspace");

        try {
            this.clientes = (await getAll("clientes")) || [];
            this.presupuestos = (await getAll("presupuestos")) || [];
            this.plantillasGarantias = (await getAll("garantias")) || [];
        } catch (err) {
            console.error("Error cargando datos en Dashboard:", err);
        }

        await this.render();
    }

    _parseMonto(val) {
        if (val === null || val === undefined) return 0;
        if (typeof val === "number") return isNaN(val) ? 0 : val;
        let str = String(val).replace(/\s/g, "").replace(/\$/g, "");
        if (str.includes(",") && str.includes(".")) {
            if (str.indexOf(".") < str.indexOf(",")) {
                str = str.replace(/\./g, "").replace(",", ".");
            } else {
                str = str.replace(/,/g, "");
            }
        } else if (str.includes(",")) {
            str = str.replace(",", ".");
        }
        const n = parseFloat(str);
        return isNaN(n) ? 0 : n;
    }

    _parseFechaLocal(fechaStr) {
        if (!fechaStr) return null;
        const limpio = String(fechaStr).trim();

        if (/^\d{4}-\d{2}-\d{2}$/.test(limpio)) {
            const [y, m, d] = limpio.split("-").map(Number);
            return new Date(y, m - 1, d);
        }

        if (/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(limpio)) {
            const [d, m, y] = limpio.split("/").map(Number);
            return new Date(y, m - 1, d);
        }

        const dt = new Date(limpio);
        return isNaN(dt.getTime()) ? null : new Date(dt.getFullYear(), dt.getMonth(), dt.getDate());
    }

    _esDelMesActual(fechaStr, hoy = new Date()) {
        const dt = this._parseFechaLocal(fechaStr);
        if (!dt) return false;
        return dt.getFullYear() === hoy.getFullYear() && dt.getMonth() === hoy.getMonth();
    }

    _leerListaStorage(clave) {
        try {
            const raw = localStorage.getItem(clave);
            const parsed = raw ? JSON.parse(raw) : [];
            return Array.isArray(parsed) ? parsed : [];
        } catch (err) {
            return [];
        }
    }

    _obtenerCostoGarantiasMesActual(hoy = new Date()) {
        const mm = String(hoy.getMonth() + 1).padStart(2, "0");
        const claveMes = `absalon_garantias_costo_${hoy.getFullYear()}-${mm}`;
        return Math.max(0, this._parseMonto(localStorage.getItem(claveMes) || 0));
    }

    _calcularCajaNetaMes(hoy = new Date()) {
        const recibosMes = this._leerListaStorage(CLAVE_RECIBOS_CLIENTES).filter(r =>
            this._esDelMesActual(r.fecha || r.fechaISO, hoy)
        );
        const pagosObrerosMes = this._leerListaStorage(CLAVE_PAGOS_OBREROS).filter(o =>
            this._esDelMesActual(o.fecha || o.fechaISO, hoy)
        );

        const totalCobrado = recibosMes.reduce((s, r) => s + this._parseMonto(r.monto), 0);
        const totalObreros = pagosObrerosMes.reduce((s, o) => s + this._parseMonto(o.monto), 0);
        const totalGarantias = this._obtenerCostoGarantiasMesActual(hoy);

        return {
            totalCobrado,
            totalObreros,
            totalGarantias,
            cajaNeta: Math.max(0, totalCobrado - totalObreros - totalGarantias)
        };
    }

    _esFinalizado(p) {
        const est = String(p.estado || "").toLowerCase().trim();
        const pref = String(p.prefijo || "").toLowerCase().trim();
        const num = String(p.numeroFormat || p.numero || "").toLowerCase().trim();
        return ["finalizado", "terminado", "completado", "cobrado"].includes(est) || pref === "t" || num.startsWith("t-");
    }

    _obtenerNombreCliente(clienteRef) {
        if (!clienteRef) return "Cliente Registrado";
        const encontrado = this.clientes.find(
            c => String(c.id) === String(clienteRef) || String(c.nombre).toLowerCase() === String(clienteRef).toLowerCase()
        );
        return encontrado ? encontrado.nombre : String(clienteRef);
    }

    _obtenerObrasAgendadasFrescas() {
        let obrasLocal = [];
        try {
            obrasLocal = JSON.parse(localStorage.getItem("agenda_obras")) || [];
        } catch (e) {
            obrasLocal = [];
        }

        const extrasDesdePresupuestos = this.presupuestos
            .filter(p => p.fechaProgramada || p.fechaSalida || p.fechaAgenda)
            .map(p => ({
                id: `p-${p.id}`,
                presupuestoId: p.numeroFormat || p.numero || p.id,
                cliente: this._obtenerNombreCliente(p.cliente),
                especialidad: Array.isArray(p.especialidades) && p.especialidades.length > 0
                    ? p.especialidades.join(", ")
                    : "Servicio Integral",
                fecha: p.fechaProgramada || p.fechaSalida || p.fechaAgenda
            }));

        const combinadas = [...obrasLocal];
        extrasDesdePresupuestos.forEach(ext => {
            const yaExiste = combinadas.some(
                o => String(o.presupuestoId) === String(ext.presupuestoId) && String(o.fecha) === String(ext.fecha)
            );
            if (!yaExiste) combinadas.push(ext);
        });

        return combinadas;
    }

    _leerGarantiasEmitidas() {
        try {
            const raw = localStorage.getItem(CLAVE_GARANTIAS_EMITIDAS);
            const lista = raw ? JSON.parse(raw) : [];
            return Array.isArray(lista) ? lista : [];
        } catch (e) {
            return [];
        }
    }

    _calcularGarantiasProximasAVencer(hoy = new Date()) {
        const inicioHoy = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate());
        const diasAviso = 15;
        const alertas = [];

        const emitidas = this._leerGarantiasEmitidas();
        emitidas.forEach(item => {
            const fechaVenc = this._parseFechaLocal(item.vencimiento || item.fechaVencimiento);
            if (!fechaVenc) return;

            const diffDias = Math.round((fechaVenc - inicioHoy) / (1000 * 60 * 60 * 24));
            if (diffDias >= -2 && diffDias <= diasAviso) {
                alertas.push({
                    id: item.id || `${item.presupuesto || ""}-${item.cliente || ""}`,
                    orden: item.presupuesto || item.numeroPresupuesto || "S/N",
                    cliente: item.cliente || item.clienteNombre || "Cliente Registrado",
                    garantia: item.titulo || item.garantia || "Garantía Emitida",
                    fechaVencimiento: fechaVenc,
                    diasRestantes: diffDias
                });
            }
        });

        const finalizados = this.presupuestos.filter(p => this._esFinalizado(p));
        finalizados.forEach(p => {
            const ordenStr = String(p.numeroFormat || p.numero || p.id || "");
            const yaRegistrada = alertas.some(a => String(a.orden) === ordenStr);
            if (yaRegistrada) return;

            const fechaBase = this._parseFechaLocal(p.fechaFin || p.fechaFinalizacion || p.fecha);
            if (!fechaBase) return;

            const garantiaId = p["garantíaId"] || p.garantiaId || "";
            const plantilla = this.plantillasGarantias.find(g => String(g.id) === String(garantiaId));

            let diasDuracion = 30;
            let tituloGarantia = plantilla ? (plantilla.titulo || plantilla.nombre || "Garantía de Obra") : "Garantía de Obra";

            if (plantilla && plantilla.duracion) {
                const txt = String(plantilla.duracion).toLowerCase();
                const matchNum = txt.match(/(\d+)/);
                const cant = matchNum ? Number(matchNum[1]) : 30;
                if (txt.includes("año") || txt.includes("ano")) {
                    diasDuracion = cant * 365;
                } else if (txt.includes("mes")) {
                    diasDuracion = cant * 30;
                } else if (txt.includes("semana")) {
                    diasDuracion = cant * 7;
                } else {
                    diasDuracion = cant;
                }
            }

            const fechaVencimiento = new Date(fechaBase.getFullYear(), fechaBase.getMonth(), fechaBase.getDate() + diasDuracion);
            const diffDias = Math.round((fechaVencimiento - inicioHoy) / (1000 * 60 * 60 * 24));

            if (diffDias >= 0 && diffDias <= diasAviso) {
                alertas.push({
                    id: p.id,
                    orden: ordenStr || "S/N",
                    cliente: this._obtenerNombreCliente(p.cliente),
                    garantia: tituloGarantia,
                    fechaVencimiento,
                    diasRestantes: diffDias
                });
            }
        });

        alertas.sort((a, b) => a.diasRestantes - b.diasRestantes);
        return alertas;
    }

    async render() {
        this.workspace = document.getElementById("workspace");
        if (!this.workspace) return;

        const hoy = new Date();
        const totalClientes = this.clientes.length;

        const { cajaNeta, totalCobrado, totalObreros } = this._calcularCajaNetaMes(hoy);

        const enEjecucionCount = this.presupuestos.filter(p => {
            const estadoNorm = String(p.estado || "").toLowerCase().trim();
            return ["aprobado", "en ejecucion", "en ejecución", "en curso", "enviado"].includes(estadoNorm);
        }).length;

        const emitidasCount = this._leerGarantiasEmitidas().length;
        const garantiasVigentesCount = emitidasCount > 0
            ? emitidasCount
            : this.presupuestos.filter(p => this._esFinalizado(p)).length;

        const obrasAgendadas = this._obtenerObrasAgendadasFrescas();
        const inicioHoy = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate());
        const sieteDiasDespues = new Date(inicioHoy);
        sieteDiasDespues.setDate(inicioHoy.getDate() + 7);
        sieteDiasDespues.setHours(23, 59, 59, 999);

        const programadosSemanaCount = obrasAgendadas.filter(o => {
            const fechaObra = this._parseFechaLocal(o.fecha);
            if (!fechaObra) return false;
            return fechaObra >= inicioHoy && fechaObra <= sieteDiasDespues;
        }).length;

        const garantiasPorVencer = this._calcularGarantiasProximasAVencer(hoy);

        this.workspace.innerHTML = `
        <div class="card" style="border-left: 5px solid #104E2E;">
            <h2>👋 ¡Buen día, Gabriel!</h2>
            <p class="text-muted" style="text-transform: capitalize; font-size: 0.9rem;">${hoy.toLocaleDateString("es-AR", { weekday: "long", year: "numeric", month: "long", day: "numeric" })}</p>
        </div>

        <div class="grid-dashboard" style="margin-top: 15px;">
            <div class="dashboard-card" style="border-left:4px solid var(--primary);">
                <h3>👥 Clientes Activos</h3>
                <span style="font-size:1.8rem; font-weight:bold; color:var(--text);">${totalClientes}</span>
            </div>
            <div class="dashboard-card" style="border-left:4px solid #104E2E;">
                <h3>💰 Caja Neta del Mes</h3>
                <span style="font-size:1.5rem; font-weight:bold; color:var(--text);">$ ${cajaNeta.toLocaleString("es-AR", { maximumFractionDigits: 0 })}</span>
                <small style="display:block; margin-top:4px; font-size:0.75rem; color:var(--text-muted);">
                    Cobros: $ ${totalCobrado.toLocaleString("es-AR", { maximumFractionDigits: 0 })} · Obreros: -$ ${totalObreros.toLocaleString("es-AR", { maximumFractionDigits: 0 })}
                </small>
            </div>
        </div>

        <div class="card mt-3" style="border-left: 5px solid ${garantiasPorVencer.length > 0 ? "#d97706" : "#104E2E"};">
            <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; margin-bottom:10px;">
                <h3 style="margin:0; color:#104E2E; display:flex; align-items:center; gap:8px;">
                    🛡️ Garantías Próximas a Vencer (Próximos 15 días)
                </h3>
                <button id="btnIrGarantias" style="background:none; border:none; color:#104E2E; font-weight:bold; cursor:pointer; font-size:0.85rem;">
                    Ver Garantías →
                </button>
            </div>
            <div id="widgetGarantiasVencer">
                ${
                    garantiasPorVencer.length === 0
                        ? `<p class="text-muted" style="margin:0; font-size:0.9rem;">No hay garantías por vencer en los próximos 15 días.</p>`
                        : garantiasPorVencer
                              .map(g => {
                                  const vencStr = g.fechaVencimiento.toLocaleDateString("es-AR");
                                  const textoDias =
                                      g.diasRestantes < 0
                                          ? `Venció hace ${Math.abs(g.diasRestantes)} día(s)`
                                          : g.diasRestantes === 0
                                          ? "¡Vence hoy!"
                                          : `Vence en ${g.diasRestantes} día(s)`;
                                  return `
                                  <div style="display:flex; justify-content:space-between; align-items:center; padding:8px 10px; background:#fffbeb; border:1px solid #fde68a; border-radius:6px; margin-bottom:6px; gap:10px;">
                                      <div>
                                          <strong style="color:#92400e;">👤 ${g.cliente} · Presupuesto N° ${g.orden}</strong>
                                          <span style="display:block; font-size:0.82rem; color:#78350f;">
                                              ${g.garantia} · Vencimiento: ${vencStr}
                                          </span>
                                      </div>
                                      <span style="background:#d97706; color:white; padding:4px 10px; border-radius:12px; font-size:0.75rem; font-weight:bold; white-space:nowrap;">
                                          ${textoDias}
                                      </span>
                                  </div>`;
                              })
                              .join("")
                }
            </div>
        </div>

        <div class="card mt-3">
            <h3 style="display: flex; align-items: center; gap: 8px; color: #104E2E; margin-bottom: 5px;">📊 Resumen Operativo de Obras</h3>
            <p class="text-muted" style="font-size:0.85rem; margin-bottom: 15px;">Sincronizado en tiempo real con tus órdenes de servicio.</p>
            
            <div style="font-family: monospace; font-size: 1.1rem; line-height: 2; background: rgba(0,0,0,0.15); padding: 15px; border-radius: 8px; border: 1px solid var(--border);">
                <p style="margin: 0; display: flex; justify-content: space-between;">
                    <span>🛠 Trabajos en Ejecución (Aprobados)</span>
                    <span style="color: #e67e22; font-weight: bold;">${enEjecucionCount.toString().padStart(2, "0")}</span>
                </p>
                <p style="margin: 0; display: flex; justify-content: space-between;">
                    <span>📅 Programados de la Semana......</span>
                    <span style="color: #9b59b6; font-weight: bold;">${programadosSemanaCount.toString().padStart(2, "0")}</span>
                </p>
                <p style="margin: 0; display: flex; justify-content: space-between;">
                    <span>🛡 Obras Entregadas (Con Garantía)</span>
                    <span style="color: #f1c40f; font-weight: bold;">${garantiasVigentesCount.toString().padStart(2, "0")}</span>
                </p>
            </div>
        </div>

        <div class="card mt-3">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 15px;">
                <h3 style="color: #104E2E; font-size: 1.1rem; margin: 0; display: flex; align-items: center; gap: 8px;">
                    📅 Trabajos Programados (Próximas Salidas)
                </h3>
                <button id="btnVerAgendaCompleta" style="background: none; border: none; color: #104E2E; font-weight: bold; cursor: pointer; font-size: 0.85rem;">
                    Ver Agenda Completa →
                </button>
            </div>
            <div id="widgetAgendaDashboard" style="display: flex; flex-direction: column; gap: 10px;">
                <p class="text-muted" style="text-align:center; padding:15px;">Cargando cronograma...</p>
            </div>
        </div>

        <div class="card mt-3" style="margin-bottom: 80px;">
            <h3>⏰ Centro de Actividad (Seguimiento de Clientes)</h3>
            <p class="text-muted" style="margin-bottom:15px; font-size: 0.85rem;">Fechas de alerta agendadas para definir presupuestos pendientes:</p>
            <div id="agendaContenedor">
                <p class="text-muted" style="text-align:center; padding:15px;">Sin alertas comerciales pendientes.</p>
            </div>
        </div>
        `;

        const btnIrGarantias = document.getElementById("btnIrGarantias");
        if (btnIrGarantias) {
            btnIrGarantias.onclick = () => {
                const btnGar = document.querySelector('[data-view="garantias"]');
                if (btnGar) btnGar.click();
            };
        }

        this.renderAgendaAlertas();
        this.renderWidgetAgenda(obrasAgendadas, inicioHoy);
    }

    renderAgendaAlertas() {
        const contenedor = document.getElementById("agendaContenedor");
        if (!contenedor) return;

        const conSeguimiento = this.presupuestos.filter(p => p.fechaSeguimiento);
        if (conSeguimiento.length === 0) {
            contenedor.innerHTML = `<p class="text-muted" style="text-align:center; padding:15px;">No registrás ninguna alerta de seguimiento para este período.</p>`;
            return;
        }

        conSeguimiento.sort((a, b) => {
            const fa = this._parseFechaLocal(a.fechaSeguimiento) || new Date(0);
            const fb = this._parseFechaLocal(b.fechaSeguimiento) || new Date(0);
            return fa - fb;
        });

        let html = "";
        conSeguimiento.forEach(p => {
            const nombreCliente = this._obtenerNombreCliente(p.cliente);
            const fechaFmt = p.fechaSeguimiento.includes("-")
                ? p.fechaSeguimiento.split("-").reverse().join("/")
                : p.fechaSeguimiento;

            html += `
            <div class="flex-between py-2 border-bottom" style="gap:10px; background: rgba(255,255,255,0.01); margin-bottom:5px; padding:8px; border-radius:6px;">
                <div>
                    <strong>🔔 Contactar a: ${nombreCliente}</strong><br>
                    <small class="text-muted">Orden N° ${p.numeroFormat || p.numero || p.id} | Programado para: ${fechaFmt}</small>
                </div>
                <button class="btn-secondary btnAbrirAgenda" data-id="${p.id}" style="padding:4px 10px; font-size:0.85rem; cursor:pointer; height:fit-content;">🔍 Ver Orden</button>
            </div>
            `;
        });

        contenedor.innerHTML = html;

        document.querySelectorAll(".btnAbrirAgenda").forEach(btn => {
            btn.onclick = async (e) => {
                const idPresupuesto = Number(e.currentTarget.dataset.id);
                const modulo = await import("./presupuestos.js");
                const btnMenuPresupuestos = document.querySelector('[data-view="presupuestos"]');
                if (btnMenuPresupuestos) btnMenuPresupuestos.click();

                setTimeout(async () => {
                    const contenedorPresupuestos = document.getElementById("workspace");
                    if (contenedorPresupuestos) {
                        const instancia = modulo.default || modulo.presupuestos;
                        if (instancia && typeof instancia.load === "function") {
                            await instancia.load(idPresupuesto);
                        }
                    }
                }, 50);
            };
        });
    }

    renderWidgetAgenda(obras, hoy = new Date()) {
        const contenedorWidget = document.getElementById("widgetAgendaDashboard");
        if (!contenedorWidget) return;

        const inicioHoy = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate());

        const obrasFuturas = (obras || [])
            .map(o => ({ ...o, _fechaObj: this._parseFechaLocal(o.fecha) }))
            .filter(o => o._fechaObj && o._fechaObj >= inicioHoy)
            .sort((a, b) => a._fechaObj - b._fechaObj);

        if (obrasFuturas.length === 0) {
            contenedorWidget.innerHTML = `<p class="text-muted" style="text-align:center; padding:15px;">No tenés salidas de obras agendadas a partir de hoy.</p>`;
        } else {
            const proximas = obrasFuturas.slice(0, 3);

            contenedorWidget.innerHTML = proximas
                .map(o => {
                    const fechaFormateada = o._fechaObj.toLocaleDateString("es-AR");
                    const refPresupuesto =
                        o.presupuestoId && o.presupuestoId !== "manual" && o.presupuestoId !== "Manual"
                            ? `(Orden N° ${o.presupuestoId})`
                            : "(Carga Directa)";

                    return `
                    <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid rgba(255,255,255,0.05); padding: 8px 0; gap: 10px;">
                        <div>
                            <strong style="font-size: 0.95rem; color: var(--text);">👤 ${o.cliente}</strong>
                            <span style="display: block; font-size: 0.8rem; color: var(--text-muted); margin-top: 2px;">
                                🛠 ${o.especialidad || "Trabajo"} <span style="color: #104E2E; font-weight: 500;">${refPresupuesto}</span>
                            </span>
                        </div>
                        <span style="background: #104E2E; color: white; padding: 4px 10px; border-radius: 12px; font-size: 0.75rem; font-weight: bold; white-space: nowrap;">
                            📅 ${fechaFormateada}
                        </span>
                    </div>`;
                })
                .join("");
        }

        const btnVerCompleta = document.getElementById("btnVerAgendaCompleta");
        if (btnVerCompleta) {
            btnVerCompleta.onclick = () => {
                const btnAgenda = document.querySelector('[data-view="agenda"]');
                if (btnAgenda) btnAgenda.click();
            };
        }
    }
}

export default new Dashboard();

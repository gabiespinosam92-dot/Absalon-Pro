/* ==========================================================
   ABSALON PRO - modules/estadisticas.js
   Sprint 9.3: Mano de Obra (manoObraDetalle) y Descuento por Garantías
========================================================== */
import { getAll } from "./storage.js";

const CLAVE_RECIBOS_CLIENTES = "absalon_recibos_clientes";
const CLAVE_PAGOS_OBREROS = "absalon_pagos_obreros";

class Estadisticas {
    constructor() {
        this.presupuestos = [];
        this.clientes = [];
        const hoy = new Date();
        const mm = String(hoy.getMonth() + 1).padStart(2, '0');
        this.mesSeleccionado = `${hoy.getFullYear()}-${mm}`;
    }

    async iniciar() {
        await this.load();
    }

    async load() {
        this.workspace = document.getElementById("workspace");
        try {
            this.presupuestos = await getAll("presupuestos") || [];
            this.clientes = await getAll("clientes") || [];
        } catch (err) {
            console.error("Error al cargar almacenes en estadísticas:", err);
        }
        await this.render();
    }

    _claveGarantiaMes(mesStr = this.mesSeleccionado) {
        return `absalon_garantias_costo_${mesStr}`;
    }

    _obtenerCostoGarantiasMes(mesStr = this.mesSeleccionado) {
        const raw = localStorage.getItem(this._claveGarantiaMes(mesStr));
        return this._parseMonto(raw || 0);
    }

    _guardarCostoGarantiasMes(monto, mesStr = this.mesSeleccionado) {
        const limpio = Math.max(0, this._parseMonto(monto));
        localStorage.setItem(this._claveGarantiaMes(mesStr), String(limpio));
        return limpio;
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

    _perteneceAlMes(fechaStr, nAnoFiltro, nMesFiltro) {
        if (!fechaStr) return false;

        if (fechaStr.includes("/")) {
            const parts = fechaStr.split("/");
            if (parts.length === 3) {
                const m = Number(parts[1]);
                const a = Number(parts[2]);
                return a === nAnoFiltro && m === nMesFiltro;
            }
        }

        if (fechaStr.includes("-")) {
            const parts = fechaStr.split("-");
            if (parts.length >= 2) {
                const a = Number(parts[0]);
                const m = Number(parts[1]);
                return a === nAnoFiltro && m === nMesFiltro;
            }
        }
        return false;
    }

    async render() {
        this.workspace = document.getElementById("workspace");
        if (!this.workspace) return;

        const costoGarantiaInicial = this._obtenerCostoGarantiasMes(this.mesSeleccionado);

        this.workspace.innerHTML = `
            <div style="padding: 20px; font-family: sans-serif; background: #f8fafc; min-height: 100vh;">
                <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 15px; margin-bottom: 20px;">
                    <h2 style="color: #104E2E; margin: 0; font-size: 22px; font-weight: bold;">📊 Estadísticas y Control Financiero</h2>
                    <div style="display: flex; align-items: center; gap: 10px;">
                        <label style="font-size: 14px; font-weight: bold; color: #475569;">Mes de Análisis:</label>
                        <input type="month" id="filtroMesEstadisticas" value="${this.mesSeleccionado}" 
                            style="padding: 6px 12px; border: 1px solid #cbd5e1; border-radius: 6px; font-size: 14px; color: #334155;">
                    </div>
                </div>

                <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 15px; margin-bottom: 25px;">
                    <div style="background: white; padding: 20px; border-radius: 8px; box-shadow: 0 1px 3px rgba(0,0,0,0.1); border-left: 4px solid #104E2E;">
                        <span style="font-size: 11px; color: #64748b; font-weight: bold; display: block; margin-bottom: 5px;">ACTIVIDAD MENSUAL COMPLETA</span>
                        <span id="statMontoCompleto" style="font-size: 20px; font-weight: bold; color: #1e293b;">$ 0,00</span>
                        <small style="color: #64748b; font-size: 0.75rem;">Monto total facturado (con materiales)</small>
                    </div>
                    <div style="background: white; padding: 20px; border-radius: 8px; box-shadow: 0 1px 3px rgba(0,0,0,0.1); border-left: 4px solid #3b82f6;">
                        <span style="font-size: 11px; color: #64748b; font-weight: bold; display: block; margin-bottom: 5px;">PROMEDIO TICKET COMPLETO</span>
                        <span id="statPromedio" style="font-size: 20px; font-weight: bold; color: #1e293b;">$ 0,00</span>
                    </div>
                    <div style="background: white; padding: 20px; border-radius: 8px; box-shadow: 0 1px 3px rgba(0,0,0,0.1); border-left: 4px solid #10b981;">
                        <span style="font-size: 11px; color: #64748b; font-weight: bold; display: block; margin-bottom: 5px;">TASA ACEPTACIÓN / FINALIZADOS</span>
                        <span id="statConversion" style="font-size: 20px; font-weight: bold; color: #1e293b;">0% (0)</span>
                    </div>
                </div>

                <div style="background: white; padding: 20px; border-radius: 8px; box-shadow: 0 1px 3px rgba(0,0,0,0.1); margin-bottom: 25px; border-top: 4px solid #104E2E;">
                    <div style="display: flex; justify-content: space-between; align-items: flex-start; flex-wrap: wrap; gap: 15px; margin-bottom: 15px;">
                        <div>
                            <h3 style="color: #104E2E; margin: 0 0 5px 0; font-size: 18px; display: flex; align-items: center; gap: 8px;">
                                💰 Control Financiero (Recibos Cobrados vs. Pagos a Obreros)
                            </h3>
                            <p style="color: #64748b; font-size: 13px; margin: 0; line-height: 1.6;">
                                Recibos cobrados del mes: <strong id="totalManoObraBrutaMes" style="color: #15803d;">$ 0,00</strong>
                                · Pagos a obreros: <strong id="totalPagosObrerosMes" style="color: #b91c1c;">$ 0,00</strong>
                                · Garantías: <strong id="totalGarantiasMes" style="color: #b91c1c;">$ 0,00</strong>
                                · <strong>Ganancia neta: <strong id="totalManoObraMes" style="color: #104E2E;">$ 0,00</strong></strong>
                            </p>
                        </div>

                        <div style="display: flex; align-items: center; gap: 8px; background: #fef2f2; border: 1px solid #fecaca; padding: 8px 12px; border-radius: 6px;">
                            <label for="inputCostoGarantias" style="font-size: 12px; font-weight: bold; color: #991b1b; white-space: nowrap;">🛡️ Reposiciones / Garantías ($):</label>
                            <input type="number" id="inputCostoGarantias" min="0" step="0.01" value="${costoGarantiaInicial}"
                                style="width: 115px; padding: 5px 8px; border: 1px solid #fca5a5; border-radius: 4px; font-size: 13px; color: #7f1d1d; font-weight: bold;">
                        </div>
                    </div>
                    
                    <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 15px;">
                        <div style="background: #f8fafc; padding: 15px; border-radius: 6px; border: 1px dashed #cbd5e1;">
                            <span style="font-size: 11px; color: #475569; font-weight: bold; display: block; margin-bottom: 5px;">🏠 NECESIDADES BÁSICAS (78%)</span>
                            <span id="finNecesidades" style="font-size: 22px; font-weight: bold; color: #334155;">$ 0,00</span>
                            <p style="margin: 5px 0 0 0; font-size: 11px; color: #64748b;">Para tus gastos del día a día.</p>
                        </div>

                        <div style="background: #eff6ff; padding: 15px; border-radius: 6px; border: 1px dashed #bfdbfe;">
                            <span style="font-size: 11px; color: #1e40af; font-weight: bold; display: block; margin-bottom: 5px;">🛠 INVERSIÓN (12%)</span>
                            <span id="finInversion" style="font-size: 22px; font-weight: bold; color: #1d4ed8;">$ 0,00</span>
                            <p style="margin: 5px 0 0 0; font-size: 11px; color: #1e40af;">Herramientas, equipos y capacitación.</p>
                        </div>

                        <div style="background: #f0fdf4; padding: 15px; border-radius: 6px; border: 1px dashed #bbf7d0;">
                            <span style="font-size: 11px; color: #166534; font-weight: bold; display: block; margin-bottom: 5px;">🛡 AHORRO (10%)</span>
                            <span id="finAhorro" style="font-size: 22px; font-weight: bold; color: #16a34a;">$ 0,00</span>
                            <p style="margin: 5px 0 0 0; font-size: 11px; color: #166534;">Fondo de reserva y seguridad personal.</p>
                        </div>
                    </div>
                </div>

                <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 20px; margin-bottom: 80px;">
                    
                    <div style="background: white; padding: 20px; border-radius: 8px; box-shadow: 0 1px 3px rgba(0,0,0,0.1);">
                        <h3 style="color: #334155; margin-top: 0; margin-bottom: 12px; font-size: 16px;">👤 Clientes Operativos</h3>
                        <input type="text" id="buscadorClientes" placeholder="🔍 Buscar por nombre..." 
                            style="width: 100%; padding: 8px 12px; border: 1px solid #cbd5e1; border-radius: 6px; font-size: 14px; margin-bottom: 15px; box-sizing: border-box;">
                        
                        <div id="listaClientesEstadisticas" style="max-height: 250px; overflow-y: auto; border: 1px solid #f1f5f9; border-radius: 6px;">
                        </div>
                    </div>

                    <div style="background: white; padding: 20px; border-radius: 8px; box-shadow: 0 1px 3px rgba(0,0,0,0.1); border-top: 4px solid #104E2E;">
                        <h3 id="fichaNombre" style="color: #104E2E; margin-top: 0; margin-bottom: 15px; font-size: 18px;">👤 Seleccioná un Cliente</h3>
                        
                        <div id="fichaDetalleCliente" style="display: none; flex-direction: column; gap: 15px;">
                            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 15px;">
                                <div style="background: #f8fafc; padding: 12px; border-radius: 6px; text-align: center;">
                                    <span style="font-size: 12px; color: #64748b; font-weight: bold; display: block;">PRESUPUESTOS</span>
                                    <span id="fichaCant" style="font-size: 18px; font-weight: bold; color: #334155;">0</span>
                                </div>
                                <div style="background: #f0fdf4; padding: 12px; border-radius: 6px; text-align: center;">
                                    <span style="font-size: 12px; color: #166534; font-weight: bold; display: block;">RECIBOS COBRADOS</span>
                                    <span id="fichaInvertido" style="font-size: 18px; font-weight: bold; color: #16a34a;">$ 0,00</span>
                                </div>
                            </div>
                            
                            <div style="background: #f8fafc; padding: 12px; border-radius: 6px;">
                                <p style="margin: 0 0 5px 0; font-size: 13px; color: #64748b;"><strong>Último Trabajo:</strong> <span id="fichaUltimaFecha" style="color: #334155; font-weight: bold;">-</span></p>
                                <p style="margin: 0; font-size: 13px; color: #64748b;"><strong>Contacto de Referencia:</strong> <span id="fichaContacto" style="color: #334155; font-weight: bold;">-</span></p>
                            </div>
                        </div>

                        <div id="fichaVacia" style="color: #94a3b8; text-align: center; padding: 40px 10px; font-style: italic;">
                            Hacé clic en el nombre de un cliente para auditar su volumen de trabajo acumulado.
                        </div>
                    </div>

                </div>
            </div>
        `;

        const filtroMes = document.getElementById("filtroMesEstadisticas");
        if (filtroMes) {
            filtroMes.onchange = (e) => {
                this.mesSeleccionado = e.target.value;
                const inputGar = document.getElementById("inputCostoGarantias");
                if (inputGar) {
                    inputGar.value = this._obtenerCostoGarantiasMes(this.mesSeleccionado);
                }
                this.procesarMetricasDelMes();
            };
        }

        const inputGarantias = document.getElementById("inputCostoGarantias");
        if (inputGarantias) {
            inputGarantias.oninput = (e) => {
                this._guardarCostoGarantiasMes(e.target.value, this.mesSeleccionado);
                this.procesarMetricasDelMes();
            };
        }

        const buscador = document.getElementById("buscadorClientes");
        if (buscador) {
            buscador.oninput = () => {
                this.filtrarClientes(buscador.value);
            };
        }

        this.procesarMetricasDelMes();
        this.filtrarClientes(""); 
    }

    _parseMonto(val) {
        if (val === null || val === undefined) return 0;
        if (typeof val === 'number') return val;
        let str = String(val).replace(/\s/g, '').replace(/\$/g, '');
        if (str.includes(',') && str.includes('.')) {
            if (str.indexOf('.') < str.indexOf(',')) {
                str = str.replace(/\./g, '').replace(',', '.');
            } else {
                str = str.replace(/,/g, '');
            }
        } else if (str.includes(',')) {
            str = str.replace(',', '.');
        }
        const num = parseFloat(str);
        return isNaN(num) ? 0 : num;
    }

    _esTrabajoFinalizado(p) {
        const est = String(p.estado || '').toLowerCase().trim();
        const pref = String(p.prefijo || '').toLowerCase().trim();
        const cod = String(p.numeroFormat || p.codigo || p.numero || p.id || p.titulo || '').toLowerCase().trim();
        
        const estadosValidos = ["finalizado", "completado", "terminado", "cobrado", "aprobado", "en curso", "activo"];
        
        return estadosValidos.includes(est) || pref === "t" || cod.startsWith("t-");
    }

    procesarMetricasDelMes() {
        const [anoFiltro, mesFiltro] = this.mesSeleccionado.split("-");
        const nAnoFiltro = Number(anoFiltro);
        const nMesFiltro = Number(mesFiltro);

        const delMes = this.presupuestos.filter(p => this._perteneceAlMes(p.fecha, nAnoFiltro, nMesFiltro));

        const totalPresupuestos = delMes.length;
        const finalizados = delMes.filter(p => this._esTrabajoFinalizado(p));

        /* =====================================================
           MÉTRICA 1: ACTIVIDAD MENSUAL COMPLETA
        ===================================================== */
        const totalDineroCompleto = finalizados.reduce((s, p) => s + this._parseMonto(p.totalGeneral || p.total || 0), 0);
        const promedioCompleto = finalizados.length > 0 ? (totalDineroCompleto / finalizados.length) : 0;
        const tasaConversion = totalPresupuestos > 0 ? Math.round((finalizados.length / totalPresupuestos) * 100) : 0;

        /* =====================================================
           MÉTRICA 2: GANANCIA POR RECIBOS MENOS OBREROS Y GARANTÍAS
        ===================================================== */
        const recibosClientesMes = this._leerListaStorage(CLAVE_RECIBOS_CLIENTES).filter(r =>
            this._perteneceAlMes(r.fecha || r.fechaISO, nAnoFiltro, nMesFiltro)
        );
        const pagosObrerosMes = this._leerListaStorage(CLAVE_PAGOS_OBREROS).filter(o =>
            this._perteneceAlMes(o.fecha || o.fechaISO, nAnoFiltro, nMesFiltro)
        );

        const totalRecibosCobrados = recibosClientesMes.reduce((s, r) => s + this._parseMonto(r.monto), 0);
        const totalPagosObreros = pagosObrerosMes.reduce((s, o) => s + this._parseMonto(o.monto), 0);
        const costoGarantias = this._obtenerCostoGarantiasMes(this.mesSeleccionado);

        const gananciaNeta = Math.max(0, totalRecibosCobrados - totalPagosObreros - costoGarantias);

        const ahorro = gananciaNeta * 0.10;
        const inversion = gananciaNeta * 0.12;
        const necesidades = gananciaNeta * 0.78;

        const fmtARS = (v) => v.toLocaleString("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: 0 });

        const elMontoCompleto = document.getElementById("statMontoCompleto");
        const elPromedio = document.getElementById("statPromedio");
        const elConversion = document.getElementById("statConversion");

        if (elMontoCompleto) elMontoCompleto.innerText = fmtARS(totalDineroCompleto);
        if (elPromedio) elPromedio.innerText = fmtARS(promedioCompleto);
        if (elConversion) elConversion.innerText = `${tasaConversion}% (${finalizados.length} de ${totalPresupuestos})`;

        const elMoBruta = document.getElementById("totalManoObraBrutaMes");
        const elPagosObreros = document.getElementById("totalPagosObrerosMes");
        const elGarantias = document.getElementById("totalGarantiasMes");
        const elTotalMo = document.getElementById("totalManoObraMes");
        const realNecesidades = document.getElementById("finNecesidades") || document.getElementById("finNeeds");
        const elInversion = document.getElementById("finInversion");
        const elAhorro = document.getElementById("finAhorro");

        if (elMoBruta) elMoBruta.innerText = fmtARS(totalRecibosCobrados);
        if (elPagosObreros) elPagosObreros.innerText = fmtARS(totalPagosObreros);
        if (elGarantias) elGarantias.innerText = fmtARS(costoGarantias);
        if (elTotalMo) elTotalMo.innerText = fmtARS(gananciaNeta);
        if (realNecesidades) realNecesidades.innerText = fmtARS(necesidades);
        if (elInversion) elInversion.innerText = fmtARS(inversion);
        if (elAhorro) elAhorro.innerText = fmtARS(ahorro);
    }

    filtrarClientes(busqueda = "") {
        const contenedor = document.getElementById("listaClientesEstadisticas");
        if (!contenedor) return;

        contenedor.innerHTML = "";
        const textoBusqueda = busqueda.toLowerCase().trim();

        const filtrados = this.clientes.filter(c => c.nombre && c.nombre.toLowerCase().includes(textoBusqueda));

        if (filtrados.length === 0) {
            contenedor.innerHTML = `<div style="padding: 15px; text-align: center; color: #94a3b8; font-size: 13px;">No hay clientes registrados</div>`;
            return;
        }

        filtrados.sort((a, b) => a.nombre.localeCompare(b.nombre));

        filtrados.forEach(c => {
            const item = document.createElement("div");
            item.style = "padding: 10px 12px; border-bottom: 1px solid #f1f5f9; cursor: pointer; font-weight: bold; color: #334155; transition: background 0.2s;";
            item.innerText = c.nombre;

            item.onmouseover = () => { item.style.background = "#f1f5f9"; };
            item.onmouseout = () => { item.style.background = "transparent"; };
            
            item.onclick = () => this.mostrarFichaCliente(c);
            contenedor.appendChild(item);
        });
    }

    mostrarFichaCliente(cliente) {
        const ficha = document.getElementById("fichaDetalleCliente");
        const fichaVacia = document.getElementById("fichaVacia");
        if (!ficha || !fichaVacia) return;

        const pCliente = this.presupuestos.filter(p => {
            const cliId = String(p.cliente || '');
            return cliId === String(cliente.id) || cliId === String(cliente.nombre);
        });

        const recibosCliente = this._leerListaStorage(CLAVE_RECIBOS_CLIENTES).filter(r => {
            const nombreRec = String(r.clienteNombre || "").trim().toLowerCase();
            return nombreRec === String(cliente.nombre || "").trim().toLowerCase();
        });

        const totalCobradoCliente = recibosCliente.reduce((s, r) => s + this._parseMonto(r.monto), 0);

        let ult = "S/D";
        if (pCliente.length > 0) {
            const fechas = pCliente.map(p => p.fecha).filter(x => !!x).sort((a, b) => b.localeCompare(a));
            if (fechas.length > 0) ult = fechas[0];
        }

        const elNombre = document.getElementById("fichaNombre");
        const elCant = document.getElementById("fichaCant");
        const elInvertido = document.getElementById("fichaInvertido");
        const elUltimaFecha = document.getElementById("fichaUltimaFecha");
        const elContacto = document.getElementById("fichaContacto");

        if (elNombre) elNombre.innerText = `👤 ${cliente.nombre}`;
        if (elCant) elCant.innerText = pCliente.length;
        if (elInvertido) elInvertido.innerText = totalCobradoCliente.toLocaleString("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: 0 });
        if (elUltimaFecha) elUltimaFecha.innerText = ult;
        
        if (elContacto) {
            elContacto.innerText = cliente.telefono ? `📞 ${cliente.telefono}` : "S/D";
        }

        fichaVacia.style.display = "none";
        ficha.style.display = "flex";
    }
}

export default new Estadisticas();

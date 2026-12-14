/* ==========================================================
   ABSALON PRO - modules/historial.js
========================================================== */
import { getAll } from "./storage.js";
import { exportarPresupuestoPDF, exportarGarantiaPDF, exportarReciboPDF } from "./pdf.js";

const CLAVE_RECIBOS_CLIENTES = "absalon_recibos_clientes";
const CLAVE_PAGOS_OBREROS = "absalon_pagos_obreros";

const formatearNumeroDocumento = (valor, fallback = "") => {
    const texto = String(valor || "").trim();
    if (!texto) return fallback;

    const matchPrefijoCodigo = texto.match(/^([A-Za-z]+)-(\d{6,})$/);
    if (matchPrefijoCodigo) {
        return `${matchPrefijoCodigo[1].toUpperCase()}-${matchPrefijoCodigo[2]}`;
    }

    const matchCodigoMensual = texto.match(/^(\d{6,})$/);
    if (matchCodigoMensual) {
        return matchCodigoMensual[1];
    }

    const match = texto.match(/(\d+)$/);
    if (!match) return fallback || texto;
    return String(Number(match[1])).padStart(4, "0");
};

class Historial {
    constructor() {
        this.presupuestos = [];
        this.clientes = [];
        this.garantias = [];
        const hoy = new Date();
        const mm = String(hoy.getMonth() + 1).padStart(2, '0');
        this.mesSeleccionado = `${hoy.getFullYear()}-${mm}`;
        this.pestanaPrincipal = "presupuestos"; // "presupuestos" | "recibos"
        this.subPestanaRecibos = "clientes"; // "clientes" | "obreros"
    }

    _leerListaStorage(clave) {
        try {
            const raw = localStorage.getItem(clave);
            const parsed = raw ? JSON.parse(raw) : [];
            return Array.isArray(parsed) ? parsed : [];
        } catch (err) {
            console.error(`Error leyendo ${clave}:`, err);
            return [];
        }
    }

    _guardarListaStorage(clave, lista) {
        try {
            localStorage.setItem(clave, JSON.stringify(lista));
        } catch (err) {
            console.error(`Error guardando ${clave}:`, err);
        }
    }

    _fechaArgAISO(fechaStr = "") {
        const limp = String(fechaStr || "").trim();
        if (/^\d{4}-\d{2}-\d{2}$/.test(limp)) return limp;
        if (/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(limp)) {
            const [d, m, a] = limp.split("/");
            return `${a}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
        }
        return new Date().toISOString().split("T")[0];
    }

    registrarReciboCliente(recibo) {
        const lista = this._leerListaStorage(CLAVE_RECIBOS_CLIENTES);
        lista.unshift({
            id: Date.now() + Math.floor(Math.random() * 1000),
            tipo: "cobro_cliente",
            numero: recibo.numero || "S/N",
            fecha: recibo.fecha || new Date().toLocaleDateString("es-AR"),
            fechaISO: this._fechaArgAISO(recibo.fecha),
            clienteNombre: recibo.clienteNombre || "Cliente",
            clienteDireccion: recibo.clienteDireccion || "",
            clienteTelefono: recibo.clienteTelefono || "",
            clienteTipoDoc: recibo.clienteTipoDoc || "CUIL/CUIT",
            clienteNumDoc: recibo.clienteNumDoc || "",
            monto: Math.max(0, this._parseMonto(recibo.montoRecibido || 0)),
            medioPago: recibo.medioPago || "Efectivo",
            aclaracion: recibo.aclaracion || ""
        });
        this._guardarListaStorage(CLAVE_RECIBOS_CLIENTES, lista);
    }

    async load() {
        this.workspace = document.getElementById("workspace");
        try {
            this.presupuestos = await getAll("presupuestos") || [];
            this.clientes = await getAll("clientes") || [];
            this.garantias = await getAll("garantias") || [];
        } catch (err) {
            console.error("Error al cargar datos en historial:", err);
        }
        await this.render();
    }

    async verPresupuesto(id) {
        const btnMenuPresupuestos = document.querySelector('[data-view="presupuestos"]');
        if (btnMenuPresupuestos) {
            btnMenuPresupuestos.click();
        } else {
            window.location.hash = "#presupuestos";
        }

        const presupuestoModule = await import("./presupuestos.js");
        const viewPresupuesto = presupuestoModule.default;
        await viewPresupuesto.load(Number(id));
    }

    async eliminarPresupuesto(id) {
        if (confirm(`¿Estás completamente seguro de que querés eliminar permanentemente el Presupuesto N° ${id}?`)) {
            try {
                const listDB = await indexedDB.databases();
                let dbName = "AbsalonProDB";
                if (listDB && listDB.length > 0) dbName = listDB[0].name;

                const dbRequest = indexedDB.open(dbName);
                dbRequest.onsuccess = (event) => {
                    const db = event.target.result;
                    const nombreStore = db.objectStoreNames.contains("presupuestos") ? "presupuestos" : db.objectStoreNames[0];

                    const tx = db.transaction(nombreStore, "readwrite");
                    const store = tx.objectStore(nombreStore);
                    store.delete(Number(id));

                    tx.oncomplete = async () => {
                        alert("🗑️ Presupuesto eliminado del registro.");
                        this.presupuestos = this.presupuestos.filter(p => p.id != id);
                        this.procesarYRenderizar();
                    };
                };
            } catch (err) {
                console.error("Error al borrar presupuesto:", err);
            }
        }
    }

    _formatearFechaArg(fechaStr) {
        if (!fechaStr) return "";
        if (fechaStr.includes("/")) return fechaStr;
        if (fechaStr.includes("-")) {
            const [a, m, d] = fechaStr.split("-");
            return `${d}/${m}/${a}`;
        }
        return fechaStr;
    }

    _armarDatosBase(p) {
        const clienteObj = this.clientes.find(c => String(c.id) === String(p.cliente || "")) || {};
        const aplicarIva = p.incluirIva !== undefined ? Boolean(p.incluirIva) : true;

        let totalMaterialesNeto = 0;
        if (Array.isArray(p.materiales) && p.materiales.length > 0) {
            totalMaterialesNeto = p.materiales.reduce((acc, m) => acc + this._parseMonto(m.total || 0), 0);
        }

        const moItems = Array.isArray(p.manoObraDetalle) ? p.manoObraDetalle : [];
        const totalManoObraNeto = moItems.reduce((acc, item) => acc + this._parseMonto(item.total || 0), 0);

        const ivaMateriales = aplicarIva ? totalMaterialesNeto * 0.21 : 0;
        const ivaManoObra = aplicarIva ? totalManoObraNeto * 0.21 : 0;

        const columnaTotalNeto = totalMaterialesNeto + totalManoObraNeto;
        const columnaTotalIva = ivaMateriales + ivaManoObra;
        const totalAPagarFinal =
            p.totalGeneral !== undefined
                ? this._parseMonto(p.totalGeneral)
                : columnaTotalNeto + columnaTotalIva;

        let prefijo = String(p.prefijo || "").toUpperCase();
        if (!prefijo) {
            const est = String(p.estado || "").toLowerCase().trim();
            if (est === "enviado" || est === "e") prefijo = "E";
            else if (est === "finalizado" || est === "terminado" || est === "t") prefijo = "T";
            else prefijo = "B";
        }

        const nroFormateadoRaw = formatearNumeroDocumento(
            p.numeroFormat || p.numero || p.id,
            String(p.numero || p.id || "S/N")
        );
        const numeroFormateado = nroFormateadoRaw.includes("-")
            ? nroFormateadoRaw
            : `${prefijo}-${nroFormateadoRaw}`;

        const tiempoCant = p.tiempo?.cantidad || 1;
        const tiempoUnidad = p.tiempo?.unidad || "Días";
        const garantiaVinculada = this.garantias.find(
            g => String(g.id) === String(p.garantíaId || p.garantiaId || "")
        );

        return {
            numero: numeroFormateado,
            prefijo,
            fecha: this._formatearFechaArg(p.fecha),
            clienteNombre: clienteObj.nombre || p.cliente || "",
            clienteDireccion: clienteObj.direccion || "",
            clienteTelefono: clienteObj.telefono || "",
            clienteTipoDoc: clienteObj.tipoDocumento || "CUIL/CUIT",
            clienteNumDoc: clienteObj.numeroDocumento || "",
            manoObraItems: moItems,
            incluirIva: aplicarIva,
            totalMaterialesNeto,
            totalManoObraNeto,
            ivaMateriales,
            ivaManoObra,
            columnaTotalNeto,
            columnaTotalIva,
            totalAPagarFinal,
            tiempoCant,
            tiempoUnidadTexto: tiempoUnidad === "Días" ? "uno" : tiempoCant,
            tiempoUnidadPlural:
                tiempoUnidad === "Días"
                    ? Number(tiempoCant) === 1
                        ? "DIA"
                        : "DIAS"
                    : String(tiempoUnidad).toUpperCase(),
            logo: "./logo_083121.png",
            observaciones: p.descripcionTrabajo || "",
            garantiaAplica: garantiaVinculada?.textoGarantia || "",
            esFactura: String(p.estado || "").toLowerCase() === "facturado"
        };
    }

    async exportarSoloPresupuesto(id) {
        const p = this.presupuestos.find(item => String(item.id) === String(id));
        if (!p) return;
        await exportarPresupuestoPDF(this._armarDatosBase(p));
    }

    async exportarSoloGarantia(id) {
        const p = this.presupuestos.find(item => String(item.id) === String(id));
        if (!p) return;
        await exportarGarantiaPDF(this._armarDatosBase(p));
    }

    abrirModalRecibo(id) {
        const p = this.presupuestos.find(item => String(item.id) === String(id));
        if (!p) return;

        const base = this._armarDatosBase(p);
        const hoyArg = new Date().toLocaleDateString("es-AR");

        const modal = document.createElement("div");
        modal.id = "modalReciboHistorial";
        Object.assign(modal.style, {
            position: "fixed",
            top: "0",
            left: "0",
            width: "100vw",
            height: "100vh",
            backgroundColor: "rgba(0,0,0,0.5)",
            display: "flex",
            justifyContent: "center",
            alignItems: "center",
            zIndex: "99999"
        });

        modal.innerHTML = `
            <div style="background:white; padding:22px; border-radius:8px; width:420px; max-width:92%; font-family:sans-serif; box-shadow:0 4px 12px rgba(0,0,0,0.25);">
                <h3 style="margin-top:0; color:#104E2E;">🧾 Generar Recibo (${base.numero})</h3>
                <p style="font-size:13px; color:#475569; margin-bottom:14px;">Cliente: <b>${base.clienteNombre}</b></p>

                <label style="font-size:13px; font-weight:bold;">Fecha Emisión</label>
                <input id="recFecha" type="text" value="${hoyArg}" style="width:100%; padding:8px; margin:4px 0 12px; box-sizing:border-box; border:1px solid #cbd5e1; border-radius:4px;">

                <label style="font-size:13px; font-weight:bold;">Monto Recibido ($)</label>
                <input id="recMonto" type="number" step="0.01" value="${base.totalAPagarFinal}" style="width:100%; padding:8px; margin:4px 0 12px; box-sizing:border-box; border:1px solid #cbd5e1; border-radius:4px;">

                <label style="font-size:13px; font-weight:bold;">Medio de Pago</label>
                <select id="recMedio" style="width:100%; padding:8px; margin:4px 0 12px; box-sizing:border-box; border:1px solid #cbd5e1; border-radius:4px;">
                    <option value="Efectivo">Efectivo</option>
                    <option value="Transferencia">Transferencia</option>
                    <option value="Mercado Pago">Mercado Pago</option>
                    <option value="Tarjeta">Tarjeta</option>
                </select>

                <label style="font-size:13px; font-weight:bold;">Aclaración</label>
                <textarea id="recAclaracion" rows="3" style="width:100%; padding:8px; margin:4px 0 16px; box-sizing:border-box; border:1px solid #cbd5e1; border-radius:4px;">Se recibió el pago correspondiente al comprobante ${base.numero}.</textarea>

                <div style="display:flex; justify-content:flex-end; gap:10px;">
                    <button id="btnCancelarRecibo" style="padding:8px 14px; background:#e2e8f0; border:none; border-radius:4px; cursor:pointer; font-weight:bold;">Cancelar</button>
                    <button id="btnConfirmarRecibo" style="padding:8px 14px; background:#104E2E; color:white; border:none; border-radius:4px; cursor:pointer; font-weight:bold;">📄 Descargar Recibo</button>
                </div>
            </div>
        `;

        document.body.appendChild(modal);

        document.getElementById("btnCancelarRecibo").onclick = () => modal.remove();
        document.getElementById("btnConfirmarRecibo").onclick = async () => {
            const payloadRecibo = {
                numero: base.numero,
                fecha: document.getElementById("recFecha").value.trim(),
                clienteNombre: base.clienteNombre,
                clienteDireccion: base.clienteDireccion,
                clienteTelefono: base.clienteTelefono,
                clienteTipoDoc: base.clienteTipoDoc,
                clienteNumDoc: base.clienteNumDoc,
                montoRecibido: Number(document.getElementById("recMonto").value || 0),
                medioPago: document.getElementById("recMedio").value,
                aclaracion: document.getElementById("recAclaracion").value.trim(),
                logo: "./logo_083121.png"
            };

            this.registrarReciboCliente(payloadRecibo);
            await exportarReciboPDF(payloadRecibo);
            modal.remove();
            if (this.pestanaPrincipal === "recibos") {
                this.renderSeccionRecibos();
            }
        };
    }

    verDetalleRecibo(rec, esObrero = false) {
        const fmt = (v) => this._parseMonto(v).toLocaleString("es-AR", { style: "currency", currency: "ARS", minimumFractionDigits: 2 });
        const persona = esObrero ? (rec.obreroNombre || rec.clienteNombre || "Obrero") : (rec.clienteNombre || "Cliente");

        const modal = document.createElement("div");
        modal.id = "modalVerRecibo";
        Object.assign(modal.style, {
            position: "fixed",
            top: "0",
            left: "0",
            width: "100vw",
            height: "100vh",
            backgroundColor: "rgba(0,0,0,0.5)",
            display: "flex",
            justifyContent: "center",
            alignItems: "center",
            zIndex: "99999"
        });

        modal.innerHTML = `
            <div style="background:white; padding:22px; border-radius:8px; width:430px; max-width:92%; font-family:sans-serif; box-shadow:0 4px 12px rgba(0,0,0,0.25);">
                <h3 style="margin-top:0; color:#104E2E;">${esObrero ? "👷 Detalle Recibo de Obrero" : "🧾 Detalle Recibo de Cliente"}</h3>
                <div style="background:#f8fafc; padding:12px; border-radius:6px; border:1px solid #e2e8f0; font-size:13.5px; line-height:1.7; margin-bottom:16px;">
                    <div><b>Referencia:</b> ${rec.numero || "S/N"}</div>
                    <div><b>Fecha:</b> ${this._formatearFechaArg(rec.fecha || rec.fechaISO)}</div>
                    <div><b>${esObrero ? "Obrero" : "Cliente"}:</b> ${persona}</div>
                    ${rec.clienteNumDoc ? `<div><b>Documento:</b> ${rec.clienteNumDoc}</div>` : ""}
                    <div><b>Medio de Pago:</b> ${rec.medioPago || "-"}</div>
                    <div><b>Monto:</b> <span style="font-weight:bold; color:${esObrero ? "#b91c1c" : "#15803d"};">${fmt(rec.monto)}</span></div>
                    <div><b>Aclaración / Detalle:</b> ${rec.aclaracion || "-"}</div>
                </div>
                <div style="display:flex; justify-content:flex-end; gap:10px;">
                    <button id="btnCerrarDetalleRecibo" style="padding:8px 14px; background:#e2e8f0; border:none; border-radius:4px; cursor:pointer; font-weight:bold;">Cerrar</button>
                    <button id="btnReimprimirModalRecibo" style="padding:8px 14px; background:#1d4ed8; color:white; border:none; border-radius:4px; cursor:pointer; font-weight:bold;">📄 Reimprimir PDF</button>
                </div>
            </div>
        `;

        document.body.appendChild(modal);
        document.getElementById("btnCerrarDetalleRecibo").onclick = () => modal.remove();
        document.getElementById("btnReimprimirModalRecibo").onclick = async () => {
            await exportarReciboPDF({
                numero: rec.numero,
                fecha: rec.fecha,
                clienteNombre: persona,
                clienteDireccion: rec.clienteDireccion || "",
                clienteTelefono: rec.clienteTelefono || "",
                clienteTipoDoc: rec.clienteTipoDoc || "DNI/CUIL",
                clienteNumDoc: rec.clienteNumDoc || "",
                montoRecibido: this._parseMonto(rec.monto),
                medioPago: rec.medioPago || "",
                aclaracion: rec.aclaracion || "",
                logo: "./logo_083121.png"
            });
        };
    }

    async render() {
        this.workspace = document.getElementById("workspace");
        if (!this.workspace) return;

        this.workspace.innerHTML = `
            <div style="padding: 20px; font-family: sans-serif; background: #f8fafc; min-height: 100vh;">
                <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 15px; margin-bottom: 16px;">
                    <h2 style="color: #104E2E; margin: 0; font-size: 22px; font-weight: bold;">📜 Historial General</h2>
                    <div style="display: flex; align-items: center; gap: 10px;">
                        <label style="font-size: 14px; font-weight: bold; color: #475569;">Filtrar Mes:</label>
                        <input type="month" id="filtroMesHistorial" value="${this.mesSeleccionado}" 
                            style="padding: 6px 12px; border: 1px solid #cbd5e1; border-radius: 6px; font-size: 14px; color: #334155;">
                    </div>
                </div>

                <div style="display: flex; gap: 10px; margin-bottom: 20px; border-bottom: 2px solid #e2e8f0; padding-bottom: 10px;">
                    <button id="tabHistorialPresupuestos" style="padding: 9px 18px; border: none; border-radius: 6px; font-size: 14px; font-weight: bold; cursor: pointer; background: ${this.pestanaPrincipal === "presupuestos" ? "#104E2E" : "#e2e8f0"}; color: ${this.pestanaPrincipal === "presupuestos" ? "white" : "#334155"};">
                        📋 Presupuestos
                    </button>
                    <button id="tabHistorialRecibos" style="padding: 9px 18px; border: none; border-radius: 6px; font-size: 14px; font-weight: bold; cursor: pointer; background: ${this.pestanaPrincipal === "recibos" ? "#104E2E" : "#e2e8f0"}; color: ${this.pestanaPrincipal === "recibos" ? "white" : "#334155"};">
                        🧾 Recibos
                    </button>
                </div>

                <div id="vistaPresupuestosHistorial" style="display: ${this.pestanaPrincipal === "presupuestos" ? "block" : "none"};">
                    <div style="background: white; padding: 20px; border-radius: 8px; box-shadow: 0 1px 3px rgba(0,0,0,0.1); margin-bottom: 20px;">
                        <h3 style="color: #334155; margin-top: 0; margin-bottom: 15px; font-size: 16px;">📊 Resumen de Montos Mensuales</h3>
                        <div style="display: flex; flex-wrap: wrap; justify-content: center; align-items: center; gap: 40px;">
                            <div style="position: relative; width: 160px; height: 160px;">
                                <canvas id="canvasHistorialMes" width="160" height="160"></canvas>
                            </div>
                            <div style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 15px; min-width: 280px; flex: 1;">
                                <div style="background: #fef2f2; border-left: 4px solid #ef4444; padding: 12px; border-radius: 6px; text-align: center;">
                                    <span style="font-size: 12px; color: #991b1b; font-weight: bold; display: block;">BORRADORES</span>
                                    <span id="txtTotalB" style="font-size: 15px; font-weight: bold; color: #ef4444;">$ 0,00</span>
                                </div>
                                <div style="background: #fffbeb; border-left: 4px solid #ffc107; padding: 12px; border-radius: 6px; text-align: center;">
                                    <span style="font-size: 12px; color: #92400e; font-weight: bold; display: block;">ENVIADOS</span>
                                    <span id="txtTotalE" style="font-size: 15px; font-weight: bold; color: #b45309;">$ 0,00</span>
                                </div>
                                <div style="background: #f0fdf4; border-left: 4px solid #4ade80; padding: 12px; border-radius: 6px; text-align: center;">
                                    <span style="font-size: 12px; color: #166534; font-weight: bold; display: block;">TERMINADOS</span>
                                    <span id="txtTotalT" style="font-size: 15px; font-weight: bold; color: #16a34a;">$ 0,00</span>
                                </div>
                            </div>
                        </div>
                    </div>

                    <div style="background: white; padding: 15px; border-radius: 8px; box-shadow: 0 1px 3px rgba(0,0,0,0.1); margin-bottom: 20px;">
                        <input type="text" id="buscadorHistorial" placeholder="🔍 Buscar por nombre de cliente..." 
                            style="width: 100%; padding: 10px 12px; border: 1px solid #cbd5e1; border-radius: 6px; font-size: 14px; box-sizing: border-box;">
                    </div>

                    <div style="background: white; padding: 20px; border-radius: 8px; box-shadow: 0 1px 3px rgba(0,0,0,0.1); margin-bottom: 80px;">
                        <h3 style="color: #334155; margin-top: 0; margin-bottom: 12px; font-size: 16px;">📋 Listado de Registros</h3>
                        <div style="overflow-x: auto;">
                            <table style="width: 100%; border-collapse: collapse; text-align: left; font-size: 14px;">
                                <thead>
                                    <tr style="background: #f1f5f9; color: #475569; font-weight: bold; border-bottom: 2px solid #e2e8f0;">
                                        <td style="padding: 10px;">Fecha</td>
                                        <td style="padding: 10px;">Cliente</td>
                                        <td style="padding: 10px;">Total</td>
                                        <td style="padding: 10px;">Estado</td>
                                        <td style="padding: 10px; text-align: center;">Acciones</td>
                                    </tr>
                                </thead>
                                <tbody id="tbodyHistorialFiltrado"></tbody>
                            </table>
                        </div>
                    </div>
                </div>

                <div id="vistaRecibosHistorial" style="display: ${this.pestanaPrincipal === "recibos" ? "block" : "none"}; margin-bottom: 80px;">
                    <div style="background: white; padding: 20px; border-radius: 8px; box-shadow: 0 1px 3px rgba(0,0,0,0.1); border-top: 4px solid #104E2E;">
                        <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 12px; margin-bottom: 16px;">
                            <div>
                                <h3 style="color: #104E2E; margin: 0 0 4px 0; font-size: 18px;">🧾 Control de Recibos</h3>
                                <p style="color: #64748b; font-size: 13px; margin: 0;">Consultá, abrí o reimprimí los recibos emitidos a clientes y obreros.</p>
                            </div>
                            <div style="display: flex; gap: 10px;">
                                <button id="subTabRecibosClientes" style="padding: 8px 16px; border: 1px solid #16a34a; border-radius: 6px; font-size: 13px; font-weight: bold; cursor: pointer; background: ${this.subPestanaRecibos === "clientes" ? "#16a34a" : "#f0fdf4"}; color: ${this.subPestanaRecibos === "clientes" ? "white" : "#166534"};">
                                    👤 Clientes
                                </button>
                                <button id="subTabRecibosObreros" style="padding: 8px 16px; border: 1px solid #dc2626; border-radius: 6px; font-size: 13px; font-weight: bold; cursor: pointer; background: ${this.subPestanaRecibos === "obreros" ? "#dc2626" : "#fef2f2"}; color: ${this.subPestanaRecibos === "obreros" ? "white" : "#991b1b"};">
                                    👷 Obreros
                                </button>
                            </div>
                        </div>

                        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 12px; margin-bottom: 16px;">
                            <div style="background: #f0fdf4; border-left: 4px solid #16a34a; padding: 12px 14px; border-radius: 6px;">
                                <span style="font-size: 11px; font-weight: bold; color: #166534; display: block;">TOTAL RECIBIDO (CLIENTES - MES)</span>
                                <strong id="resumenRecibosClientes" style="font-size: 17px; color: #15803d;">$ 0,00</strong>
                            </div>
                            <div style="background: #fef2f2; border-left: 4px solid #dc2626; padding: 12px 14px; border-radius: 6px;">
                                <span style="font-size: 11px; font-weight: bold; color: #991b1b; display: block;">TOTAL PAGADO (OBREROS - MES)</span>
                                <strong id="resumenRecibosObreros" style="font-size: 17px; color: #b91c1c;">$ 0,00</strong>
                            </div>
                        </div>

                        <input type="text" id="buscadorRecibos" placeholder="🔍 Buscar recibo por nombre, referencia o detalle..." 
                            style="width: 100%; padding: 10px 12px; border: 1px solid #cbd5e1; border-radius: 6px; font-size: 14px; margin-bottom: 15px; box-sizing: border-box;">

                        <div style="overflow-x: auto;">
                            <table style="width: 100%; border-collapse: collapse; text-align: left; font-size: 13.5px;">
                                <thead>
                                    <tr style="background: #f1f5f9; color: #475569; font-weight: bold; border-bottom: 2px solid #e2e8f0;">
                                        <td style="padding: 10px;">Fecha</td>
                                        <td style="padding: 10px;">Referencia</td>
                                        <td id="colEncabezadoPersona" style="padding: 10px;">Cliente</td>
                                        <td style="padding: 10px;">Medio</td>
                                        <td style="padding: 10px;">Monto</td>
                                        <td style="padding: 10px; text-align: center;">Acciones</td>
                                    </tr>
                                </thead>
                                <tbody id="tbodyRecibosPestana"></tbody>
                            </table>
                        </div>
                    </div>
                </div>
            </div>
        `;

        const filtroMes = document.getElementById("filtroMesHistorial");
        if (filtroMes) {
            filtroMes.onchange = (e) => {
                this.mesSeleccionado = e.target.value;
                this.procesarYRenderizar();
            };
        }

        const tabPres = document.getElementById("tabHistorialPresupuestos");
        const tabRec = document.getElementById("tabHistorialRecibos");
        if (tabPres) {
            tabPres.onclick = () => {
                this.pestanaPrincipal = "presupuestos";
                this.render();
            };
        }
        if (tabRec) {
            tabRec.onclick = () => {
                this.pestanaPrincipal = "recibos";
                this.render();
            };
        }

        const subCli = document.getElementById("subTabRecibosClientes");
        const subObr = document.getElementById("subTabRecibosObreros");
        if (subCli) {
            subCli.onclick = () => {
                this.subPestanaRecibos = "clientes";
                this.render();
            };
        }
        if (subObr) {
            subObr.onclick = () => {
                this.subPestanaRecibos = "obreros";
                this.render();
            };
        }

        const buscador = document.getElementById("buscadorHistorial");
        if (buscador) {
            buscador.oninput = () => {
                this.procesarYRenderizar();
            };
        }

        const buscadorRec = document.getElementById("buscadorRecibos");
        if (buscadorRec) {
            buscadorRec.oninput = () => {
                this.renderSeccionRecibos();
            };
        }

        this.procesarYRenderizar();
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

    _perteneceAlMesSeleccionado(fechaStr) {
        if (!fechaStr) return false;
        const [anoFiltro, mesFiltro] = this.mesSeleccionado.split("-");
        if (fechaStr.includes("/")) {
            const parts = fechaStr.split("/");
            if (parts.length === 3) {
                return String(parts[2]).trim() === anoFiltro && String(parts[1]).padStart(2, "0") === mesFiltro;
            }
        }
        return String(fechaStr).startsWith(this.mesSeleccionado);
    }

    renderSeccionRecibos() {
        const tbody = document.getElementById("tbodyRecibosPestana");
        if (!tbody) return;

        const fmt = (v) => v.toLocaleString("es-AR", { style: "currency", currency: "ARS", minimumFractionDigits: 2 });

        const cobrosMes = this._leerListaStorage(CLAVE_RECIBOS_CLIENTES).filter(r =>
            this._perteneceAlMesSeleccionado(r.fecha || r.fechaISO)
        );
        const obrerosMes = this._leerListaStorage(CLAVE_PAGOS_OBREROS).filter(o =>
            this._perteneceAlMesSeleccionado(o.fecha || o.fechaISO)
        );

        const totalClientesMes = cobrosMes.reduce((s, r) => s + this._parseMonto(r.monto), 0);
        const totalObrerosMes = obrerosMes.reduce((s, o) => s + this._parseMonto(o.monto), 0);

        const elResCli = document.getElementById("resumenRecibosClientes");
        const elResObr = document.getElementById("resumenRecibosObreros");
        const elColEnc = document.getElementById("colEncabezadoPersona");

        if (elResCli) elResCli.innerText = fmt(totalClientesMes);
        if (elResObr) elResObr.innerText = fmt(totalObrerosMes);

        const esObrero = this.subPestanaRecibos === "obreros";
        if (elColEnc) elColEnc.innerText = esObrero ? "Obrero" : "Cliente";

        const buscadorRec = document.getElementById("buscadorRecibos");
        const busqueda = buscadorRec ? buscadorRec.value.toLowerCase().trim() : "";

        const listaActiva = (esObrero ? obrerosMes : cobrosMes)
            .filter(item => {
                if (!busqueda) return true;
                const persona = String(item.obreroNombre || item.clienteNombre || "").toLowerCase();
                const ref = String(item.numero || "").toLowerCase();
                const acl = String(item.aclaracion || "").toLowerCase();
                return persona.includes(busqueda) || ref.includes(busqueda) || acl.includes(busqueda);
            })
            .sort((a, b) => Number(b.id || 0) - Number(a.id || 0));

        tbody.innerHTML = "";
        if (listaActiva.length === 0) {
            tbody.innerHTML = `<tr><td colspan="6" style="padding: 15px; text-align: center; color: #94a3b8;">No hay recibos de ${esObrero ? "obreros" : "clientes"} para este mes.</td></tr>`;
            return;
        }

        listaActiva.forEach(rec => {
            const persona = esObrero ? (rec.obreroNombre || rec.clienteNombre || "Obrero") : (rec.clienteNombre || "Cliente");
            const montoNum = this._parseMonto(rec.monto);

            const fila = document.createElement("tr");
            fila.style.borderBottom = "1px solid #e2e8f0";
            fila.innerHTML = `
                <td style="padding: 10px; color: #475569;">${this._formatearFechaArg(rec.fecha || rec.fechaISO)}</td>
                <td style="padding: 10px; font-family: monospace; font-weight: bold; color: #334155;">${rec.numero || "S/N"}</td>
                <td style="padding: 10px; font-weight: bold; color: #0f172a;">
                    ${persona}
                    ${rec.aclaracion ? `<div style="font-size: 11.5px; font-weight: normal; color: #64748b;">${rec.aclaracion}</div>` : ""}
                </td>
                <td style="padding: 10px; color: #475569;">${rec.medioPago || "-"}</td>
                <td style="padding: 10px; font-weight: bold; color: ${esObrero ? "#b91c1c" : "#15803d"};">${fmt(montoNum)}</td>
                <td style="padding: 10px; text-align: center; white-space: nowrap;">
                    <button class="btn-ver-recibo-item" data-id="${rec.id}" style="background: #104E2E; color: white; border: none; padding: 5px 8px; border-radius: 4px; font-size: 12px; cursor: pointer; font-weight: bold; margin-right: 4px;">👁️ Ver</button>
                    <button class="btn-reimprimir-recibo-item" data-id="${rec.id}" style="background: #1d4ed8; color: white; border: none; padding: 5px 8px; border-radius: 4px; font-size: 12px; cursor: pointer; font-weight: bold; margin-right: 4px;">📄 Reimprimir</button>
                    <button class="btn-borrar-recibo-item" data-id="${rec.id}" style="background: #ef4444; color: white; border: none; padding: 5px 8px; border-radius: 4px; font-size: 12px; cursor: pointer; font-weight: bold;">🗑️</button>
                </td>
            `;
            tbody.appendChild(fila);
        });

        const claveActual = esObrero ? CLAVE_PAGOS_OBREROS : CLAVE_RECIBOS_CLIENTES;

        document.querySelectorAll(".btn-ver-recibo-item").forEach(btn => {
            btn.onclick = (e) => {
                const id = e.currentTarget.getAttribute("data-id");
                const rec = this._leerListaStorage(claveActual).find(r => String(r.id) === String(id));
                if (rec) this.verDetalleRecibo(rec, esObrero);
            };
        });

        document.querySelectorAll(".btn-reimprimir-recibo-item").forEach(btn => {
            btn.onclick = async (e) => {
                const id = e.currentTarget.getAttribute("data-id");
                const rec = this._leerListaStorage(claveActual).find(r => String(r.id) === String(id));
                if (!rec) return;

                const persona = esObrero ? (rec.obreroNombre || rec.clienteNombre || "") : (rec.clienteNombre || "");
                await exportarReciboPDF({
                    numero: rec.numero,
                    fecha: rec.fecha,
                    clienteNombre: persona,
                    clienteDireccion: rec.clienteDireccion || "",
                    clienteTelefono: rec.clienteTelefono || "",
                    clienteTipoDoc: rec.clienteTipoDoc || "DNI/CUIL",
                    clienteNumDoc: rec.clienteNumDoc || "",
                    montoRecibido: this._parseMonto(rec.monto),
                    medioPago: rec.medioPago || "",
                    aclaracion: rec.aclaracion || "",
                    logo: "./logo_083121.png"
                });
            };
        });

        document.querySelectorAll(".btn-borrar-recibo-item").forEach(btn => {
            btn.onclick = (e) => {
                const id = e.currentTarget.getAttribute("data-id");
                if (!confirm("¿Eliminar este recibo del historial?")) return;
                const nueva = this._leerListaStorage(claveActual).filter(r => String(r.id) !== String(id));
                this._guardarListaStorage(claveActual, nueva);
                this.renderSeccionRecibos();
            };
        });
    }

    procesarYRenderizar() {
        this.renderSeccionRecibos();

        const buscadorEl = document.getElementById("buscadorHistorial");
        const busqueda = buscadorEl ? buscadorEl.value.toLowerCase().trim() : "";
        
        let countB = 0, countE = 0, countT = 0;
        let dineroB = 0, dineroE = 0, dineroT = 0;

        const tbody = document.getElementById("tbodyHistorialFiltrado");
        if (!tbody) return;
        tbody.innerHTML = "";

        const presupuestosDelMes = this.presupuestos.filter(p => this._perteneceAlMesSeleccionado(p.fecha));

        presupuestosDelMes.forEach(p => {
            const est = String(p.estado || '').toLowerCase().trim();
            const montoNum = this._parseMonto(p.totalGeneral || p.total || 0);

            if (est === "borrador" || est === "b") {
                countB++;
                dineroB += montoNum;
            } else if (est === "enviado" || est === "e") {
                countE++;
                dineroE += montoNum;
            } else if (est === "finalizado" || est === "terminado" || est === "t" || est === "aceptado") {
                countT++;
                dineroT += montoNum;
            }
        });

        const fmt = (v) => v.toLocaleString("es-AR", { style: "currency", currency: "ARS", minimumFractionDigits: 2 });

        const txtTotalB = document.getElementById("txtTotalB");
        const txtTotalE = document.getElementById("txtTotalE");
        const txtTotalT = document.getElementById("txtTotalT");

        if (txtTotalB) txtTotalB.innerText = fmt(dineroB);
        if (txtTotalE) txtTotalE.innerText = fmt(dineroE);
        if (txtTotalT) txtTotalT.innerText = fmt(dineroT);

        this.dibujarCirculo(countB, countE, countT);

        const filtrados = presupuestosDelMes.filter(p => {
            const clienteIdString = String(p.cliente || '');
            const clienteObj = this.clientes.find(c => String(c.id) === clienteIdString);
            const nombre = clienteObj ? clienteObj.nombre.toLowerCase() : clienteIdString.toLowerCase();
            return nombre.includes(busqueda);
        });

        if (filtrados.length === 0) {
            tbody.innerHTML = `<tr><td colspan="5" style="padding: 15px; text-align: center; color: #94a3b8;">No hay registros para este mes.</td></tr>`;
            return;
        }

        filtrados.forEach(p => {
            const clienteIdString = String(p.cliente || '');
            const clienteObj = this.clientes.find(c => String(c.id) === clienteIdString);
            const nombreCliente = clienteObj ? clienteObj.nombre : (p.cliente || "Sin Nombre");
            
            const est = String(p.estado || '').toLowerCase().trim();
            let badgeBg = "#fee2e2", badgeCc = "#ef4444";
            if (est === "finalizado" || est === "terminado" || est === "t" || est === "aceptado") { badgeBg = "#d1fae5"; badgeCc = "#16a34a"; }
            else if (est === "enviado" || est === "e") { badgeBg = "#fffbeb"; badgeCc = "#b45309"; }

            const totalFinal = this._parseMonto(p.totalGeneral || p.total || 0);

            const fila = document.createElement("tr");
            fila.style.borderBottom = "1px solid #e2e8f0";
            fila.innerHTML = `
                <td style="padding: 10px; color: #475569;">${p.fecha}</td>
                <td style="padding: 10px; font-weight: bold; color: #334155;">${nombreCliente}</td>
                <td style="padding: 10px; font-weight: bold; color: #0f172a;">${fmt(totalFinal)}</td>
                <td style="padding: 10px;"><span style="background: ${badgeBg}; color: ${badgeCc}; padding: 4px 8px; border-radius: 4px; font-size: 12px; font-weight: bold;">${p.estado || 'Borrador'}</span></td>
                <td style="padding: 10px; text-align: center;">
                    <button class="btn-pdf-presupuesto" data-id="${p.id}" style="background: #b71c1c; color: white; border: none; padding: 5px 8px; border-radius: 4px; font-size: 12px; cursor: pointer; font-weight: bold; margin-right: 4px;">📄 PDF</button>
                    <button class="btn-pdf-garantia" data-id="${p.id}" style="background: #0f766e; color: white; border: none; padding: 5px 8px; border-radius: 4px; font-size: 12px; cursor: pointer; font-weight: bold; margin-right: 4px;">🛡️ Garantía</button>
                    <button class="btn-pdf-recibo" data-id="${p.id}" style="background: #1d4ed8; color: white; border: none; padding: 5px 8px; border-radius: 4px; font-size: 12px; cursor: pointer; font-weight: bold; margin-right: 4px;">🧾 Recibo</button>
                    <button class="btn-ver-presupuesto" data-id="${p.id}" style="background: #104E2E; color: white; border: none; padding: 5px 8px; border-radius: 4px; font-size: 12px; cursor: pointer; font-weight: bold; margin-right: 4px;">👁️ Ver / Editar</button>
                    <button class="btn-eliminar-presupuesto" data-id="${p.id}" style="background: #ef4444; color: white; border: none; padding: 5px 8px; border-radius: 4px; font-size: 12px; cursor: pointer; font-weight: bold;">🗑️</button>
                </td>
            `;
            tbody.appendChild(fila);
        });

        this.asignarEventosBotones();
    }

    asignarEventosBotones() {
        document.querySelectorAll(".btn-pdf-presupuesto").forEach(btn => {
            btn.onclick = (e) => {
                const id = e.target.getAttribute("data-id");
                this.exportarSoloPresupuesto(id);
            };
        });

        document.querySelectorAll(".btn-pdf-garantia").forEach(btn => {
            btn.onclick = (e) => {
                const id = e.target.getAttribute("data-id");
                this.exportarSoloGarantia(id);
            };
        });

        document.querySelectorAll(".btn-pdf-recibo").forEach(btn => {
            btn.onclick = (e) => {
                const id = e.target.getAttribute("data-id");
                this.abrirModalRecibo(id);
            };
        });

        document.querySelectorAll(".btn-ver-presupuesto").forEach(btn => {
            btn.onclick = (e) => {
                const id = e.target.getAttribute("data-id");
                this.verPresupuesto(id);
            };
        });

        document.querySelectorAll(".btn-eliminar-presupuesto").forEach(btn => {
            btn.onclick = (e) => {
                const id = e.target.getAttribute("data-id");
                this.eliminarPresupuesto(id);
            };
        });
    }

    dibujarCirculo(b, e, t) {
        const canvas = document.getElementById("canvasHistorialMes");
        if (!canvas) return;
        const ctx = canvas.getContext("2d");
        const total = b + e + t;
        ctx.clearRect(0, 0, canvas.width, canvas.height);

        if (total === 0) {
            ctx.beginPath(); ctx.arc(80, 80, 70, 0, 2 * Math.PI); ctx.fillStyle = "#e2e8f0"; ctx.fill();
            return;
        }

        const data = [b, e, t];
        const colors = ["#ef4444", "#ffc107", "#4ade80"];
        let startAngle = 0;
        data.forEach((val, idx) => {
            if (val > 0) {
                const slice = (val / total) * 2 * Math.PI;
                ctx.beginPath(); ctx.moveTo(80, 80); ctx.arc(80, 80, 70, startAngle, startAngle + slice);
                ctx.closePath(); ctx.fillStyle = colors[idx]; ctx.fill();
                startAngle += slice;
            }
        });
    }
}

export default new Historial();

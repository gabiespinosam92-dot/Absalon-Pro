/* ==========================================================
   ABSALON PRO
   MÓDULO PRESUPUESTOS - SPRINT 11.4 (OPTIMIZACIÓN Y FILTRADO DE CATÁLOGO)
========================================================== */

import { getAll, save, update, getNextNumero, getById } from "./storage.js";

const CLAVE_PAGOS_OBREROS = "absalon_pagos_obreros";

const fechaArgAISO = (fechaStr = "") => {
    const limp = String(fechaStr || "").trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(limp)) return limp;
    if (/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(limp)) {
        const [d, m, a] = limp.split("/");
        return `${a}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    }
    return new Date().toISOString().split("T")[0];
};

const guardarPagoObreroEnBanco = (pago) => {
    try {
        const raw = localStorage.getItem(CLAVE_PAGOS_OBREROS);
        const lista = raw ? JSON.parse(raw) : [];
        const arr = Array.isArray(lista) ? lista : [];
        arr.unshift({
            id: Date.now() + Math.floor(Math.random() * 1000),
            tipo: "pago_obrero",
            numero: pago.numero || "S/N",
            fecha: pago.fecha || new Date().toLocaleDateString("es-AR"),
            fechaISO: fechaArgAISO(pago.fecha),
            obreroNombre: pago.obreroNombre || "Obrero",
            clienteNombre: pago.obreroNombre || "Obrero",
            clienteNumDoc: pago.docObrero || "",
            monto: Math.max(0, Number(pago.monto || 0)),
            medioPago: pago.medioPago || "Efectivo",
            aclaracion: pago.aclaracion || ""
        });
        localStorage.setItem(CLAVE_PAGOS_OBREROS, JSON.stringify(arr));
    } catch (err) {
        console.error("Error guardando pago a obrero:", err);
    }
};

const parsearFechaPartes = (fechaStr = "") => {
    const limpio = String(fechaStr || "").trim();
    const hoy = new Date();

    if (/^\d{4}-\d{2}-\d{2}$/.test(limpio)) {
        const [anio, mes] = limpio.split("-");
        return { anio2: anio.slice(-2), mes2: mes, claveMes: `${anio}-${mes}` };
    }

    if (/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(limpio)) {
        const [, mes, anio] = limpio.split("/");
        const mes2 = String(mes).padStart(2, "0");
        return { anio2: String(anio).slice(-2), mes2, claveMes: `${anio}-${mes2}` };
    }

    const anioActual = String(hoy.getFullYear());
    const mesActual = String(hoy.getMonth() + 1).padStart(2, "0");
    return { anio2: anioActual.slice(-2), mes2: mesActual, claveMes: `${anioActual}-${mesActual}` };
};

const obtenerCorrelativoMensual = (presupuestos = [], fechaStr = "") => {
    const { anio2, mes2, claveMes } = parsearFechaPartes(fechaStr);
    const prefijoAnioMes = `${anio2}${mes2}`;
    let maxDelMes = 0;

    for (const p of presupuestos) {
        const partesDoc = parsearFechaPartes(p.fecha || "");
        const rawNum = String(p.numeroFormat ?? p.numero ?? "");
        const match6 = rawNum.match(/(\d{2})(\d{2})(\d{2,})$/);

        const coincideMesPorFecha = partesDoc.claveMes === claveMes;
        const coincideMesPorCodigo = match6 && `${match6[1]}${match6[2]}` === prefijoAnioMes;

        if (coincideMesPorFecha || coincideMesPorCodigo) {
            let seq = 0;
            if (match6 && `${match6[1]}${match6[2]}` === prefijoAnioMes) {
                seq = Number(match6[3]);
            } else {
                const matchFinal = rawNum.match(/(\d+)$/);
                if (matchFinal) {
                    const n = Number(matchFinal[1]);
                    if (n < 1000) seq = n;
                }
            }
            if (!Number.isNaN(seq) && seq > maxDelMes) {
                maxDelMes = seq;
            }
        }
    }

    const siguienteSeq = maxDelMes + 1;
    const seqFormateado = String(siguienteSeq).padStart(2, "0");
    const codigoMensual = `${anio2}${mes2}${seqFormateado}`;

    return {
        numero: codigoMensual,
        secuencia: siguienteSeq,
        formateado: codigoMensual
    };
};

const guardarActualizacionSegura = async (registroActualizado) => {
    try {
        await update("presupuestos", registroActualizado);
    } catch (e) {
        console.warn("Update directo falló, intentando reescritura en store:", e);
    }

    try {
        const listDB = await indexedDB.databases();
        let dbName = "AbsalonProDB";
        if (listDB && listDB.length > 0) dbName = listDB[0].name;

        await new Promise((resolve) => {
            const req = indexedDB.open(dbName);
            req.onsuccess = (ev) => {
                const db = ev.target.result;
                if (!db.objectStoreNames.contains("presupuestos")) return resolve();
                const tx = db.transaction("presupuestos", "readwrite");
                const store = tx.objectStore("presupuestos");
                store.put(registroActualizado);
                tx.oncomplete = () => resolve();
                tx.onerror = () => resolve();
            };
            req.onerror = () => resolve();
        });
    } catch (err) {
        console.error("Error asegurando persistencia en IndexedDB:", err);
    }
};

export const presupuestos = {
    materiales: [],
    manoObraItems: [], 
    catalogo: [],
    garantiasDisponibles: [],

    async iniciar() { await this.load(); },
    
    async load(idPresupuesto = null) {
        this.render();
        await this.cargarClientes();
        await this.cargarCatalogo();
        await this.cargarGarantias();
        this.eventos();

        // 🚀 ENGANCHE INTELIGENTE DEL CÓMPUTO MÉTRICO
        if (!idPresupuesto) {
            this.verificarMaterialesComputados();
        }

        if (idPresupuesto) {
            try {
                const p = await getById("presupuestos", Number(idPresupuesto));

                if (p) {
                    document.getElementById("fecha").value = p.fecha || "";
                    document.getElementById("estado").value = p.estado || "Borrador";
                    this.manejarCambioEstado(p.estado);
                    
                    if (p.cliente) {
                        document.getElementById("cliente").value = p.cliente;
                    }

                    if (p.especialidades) {
                        document.querySelectorAll(".especialidad").forEach(cb => {
                            cb.checked = p.especialidades.includes(cb.value);
                        });
                    }

                    if (p.incluirIva !== undefined) {
                        const chkIva = document.getElementById("incluirIva");
                        if (chkIva) chkIva.checked = p.incluirIva;
                    }

                    if (p.estado === "Enviado" && document.getElementById("descripcionTrabajo")) {
                        document.getElementById("descripcionTrabajo").value = p.descripcionTrabajo || "";
                    } else if (p.estado === "Finalizado" && document.getElementById("garantiaVinculada")) {
                        document.getElementById("garantiaVinculada").value = p.garantíaId || "";
                    }

                    if (p.materiales && p.materiales.length > 0) {
                        const tbodyMat = document.querySelector("#tablaMateriales tbody");
                        tbodyMat.innerHTML = "";
                        p.materiales.forEach(mat => {
                            this.crearFilaMaterial();
                            const ultimaFila = tbodyMat.lastElementChild;
                            if (ultimaFila) {
                                ultimaFila.querySelector(".cantidad").value = mat.cantidad || 1;
                                const combo = ultimaFila.querySelector(".concepto");
                                combo.value = mat.idConcepto || "";
                                ultimaFila.querySelector(".precio").value = mat.precio || 0;
                                ultimaFila.querySelector(".total").value = mat.total || 0;
                            }
                        });
                    }

                    if (p.manoObraDetalle && p.manoObraDetalle.length > 0) {
                        const tbodyMO = document.querySelector("#tablaManoObra tbody");
                        tbodyMO.innerHTML = "";
                        p.manoObraDetalle.forEach(mo => {
                            this.crearFilaManoObra();
                            const ultimaFila = tbodyMO.lastElementChild;
                            if (ultimaFila) {
                                ultimaFila.querySelector(".mo-cantidad").value = mo.cantidad || 1;
                                ultimaFila.querySelector(".mo-unidad").value = mo.unidad || "-";
                                const comboMO = ultimaFila.querySelector(".mo-concepto");
                                comboMO.value = mo.idConcepto || "";
                                ultimaFila.querySelector(".mo-precio").value = mo.precio || 0;
                                ultimaFila.querySelector(".mo-total").value = mo.total || 0;
                            }
                        });
                    }

                    if (p.tiempo) {
                        document.getElementById("tiempoCantidad").value = p.tiempo.cantidad || 1;
                        document.getElementById("tiempoUnidad").value = p.tiempo.unidad || "Horas";
                    }

                    const btnGuardar = document.getElementById("btnGuardar");
                    btnGuardar.textContent = "🔄 Actualizar Presupuesto";
                    btnGuardar.replaceWith(btnGuardar.cloneNode(true));
                    
                    document.getElementById("btnGuardar").addEventListener("click", async () => {
                        const estadoSel = document.getElementById("estado").value;
                        let prefijoLetra = "B";
                        if (estadoSel === "Enviado") prefijoLetra = "E";
                        if (estadoSel === "Finalizado") prefijoLetra = "T";

                        const matchCod = String(p.numeroFormat || p.numero || "").match(/(\d{6,})$/);
                        const corrMensual = matchCod ? matchCod[1] : obtenerCorrelativoMensual(
                            (await getAll("presupuestos")) || [],
                            document.getElementById("fecha").value
                        ).formateado;

                        const especs = [];
                        document.querySelectorAll(".especialidad:checked").forEach(cb => especs.push(cb.value));

                        const materialesAct = [];
                        let totalMatAct = 0;
                        document.querySelectorAll("#tablaMateriales tbody tr").forEach(fila => {
                            const comboSel = fila.querySelector(".concepto");
                            if(comboSel && comboSel.value) {
                                const cantVal = Number(fila.querySelector(".cantidad").value || 0);
                                const precioVal = Number(fila.querySelector(".precio").value || 0);
                                const totalVal = cantVal * precioVal;
                                totalMatAct += totalVal;
                                materialesAct.push({
                                    amount: cantVal,
                                    cantidad: cantVal,
                                    idConcepto: comboSel.value,
                                    descripcion: comboSel.selectedOptions[0].text,
                                    precio: precioVal,
                                    total: totalVal
                                });
                            }
                        });

                        const manoObraAct = [];
                        let totalMOAct = 0;
                        document.querySelectorAll("#tablaManoObra tbody tr").forEach(fila => {
                            const comboSel = fila.querySelector(".mo-concepto");
                            if(comboSel && comboSel.value) {
                                const cantMO = Number(fila.querySelector(".mo-cantidad").value || 0);
                                const precioMO = Number(fila.querySelector(".mo-precio").value || 0);
                                const totalMO = cantMO * precioMO;
                                totalMOAct += totalMO;
                                manoObraAct.push({
                                    cantidad: cantMO,
                                    unidad: fila.querySelector(".mo-unidad").value,
                                    idConcepto: comboSel.value,
                                    descripcion: comboSel.selectedOptions[0].text,
                                    precio: precioMO,
                                    total: totalMO
                                });
                            }
                        });

                        const aplicarIvaAct = document.getElementById("incluirIva") ? document.getElementById("incluirIva").checked : true;
                        const subtotalAct = totalMatAct + totalMOAct;
                        const totalGeneralAct = Number((aplicarIvaAct ? (subtotalAct * 1.21) : subtotalAct).toFixed(2));

                        const datosActualizados = {
                            ...p,
                            id: p.id,
                            fecha: document.getElementById("fecha").value,
                            estado: estadoSel,
                            prefijo: prefijoLetra,
                            numeroFormat: `${prefijoLetra}-${corrMensual}`,
                            cliente: Number(document.getElementById("cliente").value),
                            especialidades: especs,
                            incluirIva: aplicarIvaAct,
                            descripcionTrabajo: document.getElementById("descripcionTrabajo") ? document.getElementById("descripcionTrabajo").value.trim() : "",
                            garantíaId: document.getElementById("garantiaVinculada") ? document.getElementById("garantiaVinculada").value : "",
                            materiales: materialesAct,
                            manoObraDetalle: manoObraAct,
                            totalGeneral: totalGeneralAct,
                            tiempo: {
                                cantidad: Number(document.getElementById("tiempoCantidad").value),
                                unidad: document.getElementById("tiempoUnidad").value
                            }
                        };

                        await guardarActualizacionSegura(datosActualizados);
                        alert("📝 ¡Presupuesto actualizado correctamente!");
                        const btnHistorial = document.querySelector('[data-view="historial"]');
                        if (btnHistorial) btnHistorial.click();
                    });

                    this.recalcularTotales();
                }
            } catch (err) {
                console.error("Error en edición:", err);
            }
        }
    },

    verificarMaterialesComputados() {
        const guardados = localStorage.getItem("materiales_computados");
        if (!guardados) return;

        try {
            const listaMateriales = JSON.parse(guardados);
            if (listaMateriales.length === 0) return;

            // 🚀 ENGANCHE INTELIGENTE PARA LOS 4 RUBROS
            const origen = localStorage.getItem("origen_computo") || "";
            document.querySelectorAll(".especialidad").forEach(cb => {
                if (origen === "albanileria" && cb.value === "Albañilería") {
                    cb.checked = true;
                } else if (origen === "construccion_seco" && cb.value === "Construcción Seco") {
                    cb.checked = true;
                } else if (origen === "electricidad" && cb.value === "Electricidad") {
                    cb.checked = true;
                } else if (origen === "refrigeracion" && cb.value === "Refrigeración") {
                    cb.checked = true;
                }
            });

            const tbodyMat = document.querySelector("#tablaMateriales tbody");
            if (tbodyMat) tbodyMat.innerHTML = "";

            listaMateriales.forEach(mat => {
                this.crearFilaMaterial();
                const fila = tbodyMat.lastElementChild;
                if (!fila) return;

                const combo = fila.querySelector(".concepto");
                const inputCantidad = fila.querySelector(".cantidad");
                const inputPrecio = fila.querySelector(".precio");
                const inputTotal = fila.querySelector(".total");

                const itemCatalogo = this.catalogo.find(item => String(item.id) === String(mat.id));

                inputCantidad.value = mat.cantidad;

                if (itemCatalogo) {
                    combo.value = itemCatalogo.id;
                    const precioActual = Number(itemCatalogo.precio || itemCatalogo.costo || 0);
                    inputPrecio.value = precioActual;
                    inputTotal.value = mat.cantidad * precioActual;
                } else {
                    inputPrecio.value = 0;
                    inputTotal.value = 0;
                    console.warn(`El material con ID "${mat.id}" no se encontró en el catálogo.`);
                }
            });

            this.recalcularTotales();
            localStorage.removeItem("materiales_computados");
            localStorage.removeItem("origen_computo");

        } catch (error) {
            console.error("Error al procesar materiales computados:", error);
        }
    },

    render() {
        document.getElementById("workspace").innerHTML = `
        <div class="card">
            <h2>Nuevo Presupuesto</h2>
            <br>
            
            <div style="display:flex; gap:20px;">
                <div style="flex:1;">
                    <label>Fecha</label><br>
                    <input type="date" id="fecha" style="width:100%;">
                </div>
                <div style="flex:1;">
                    <label>Estado del Presupuesto</label><br>
                    <select id="estado" style="width:100%;">
                        <option value="Borrador">Borrador (B-)</option>
                        <option value="Enviado">Enviado (E-)</option>
                        <option value="Finalizado">Finalizado (T-)</option>
                    </select>
                </div>
            </div>

            <br>
            <label>Cliente</label>
            <div style="display:flex; gap:10px;">
                <select id="cliente" style="flex:1;">
                    <option value="">Seleccione un cliente...</option>
                </select>
                <button id="btnNuevoCliente" style="cursor:pointer; font-weight:bold; background:#104E2E; color:white; border:none; padding:5px 10px; border-radius:4px;">+ Registrar Cliente</button>
            </div>
            
            <br>
            <label>Especialidades Requeridas</label><br>
            <div style="display:flex; gap:15px; margin-top:5px; flex-wrap:wrap;">
                <label><input type="checkbox" class="especialidad" value="Refrigeración"> Refrigeración</label>
                <label><input type="checkbox" class="especialidad" value="Electricidad"> Electricidad</label>
                <label><input type="checkbox" class="especialidad" value="Construcción Seco"> Construcción Seco</label>
                <label><input type="checkbox" class="especialidad" value="Albañilería"> Albañilería</label>
            </div>
        </div>

        <div id="contenedorDinamicoEstado"></div>

        <div class="card mt-3">
            <h3>📦 Cómputo de Materiales</h3>
            <table id="tablaMateriales" style="width:100%; margin-top:10px;">
                <thead>
                    <tr style="text-align:left;">
                        <th style="width:80px;">Cant.</th>
                        <th>Concepto / Material</th>
                        <th style="width:120px;">Precio Unit.</th>
                        <th style="width:120px;">Total</th>
                        <th style="width:40px;"></th>
                    </tr>
                </thead>
                <tbody></tbody>
            </table>
            <button id="btnFilaMaterial" class="mt-2" style="cursor:pointer;">+ Añadir Fila</button>
        </div>

        <div class="card mt-3">
            <h3>🛠️ Servicios Técnicos / Mano de Obra</h3>
            <table id="tablaManoObra" style="width:100%; margin-top:10px;">
                <thead>
                    <tr style="text-align:left;">
                        <th style="width:80px;">Cant.</th>
                        <th style="width:100px;">Unidad</th>
                        <th>Concepto de Trabajo (Catálogo)</th>
                        <th style="width:120px;">Precio Unit.</th>
                        <th style="width:120px;">Total</th>
                        <th style="width:40px;"></th>
                    </tr>
                </thead>
                <tbody></tbody>
            </table>
            <button id="btnFilaManoObra" class="mt-2" style="cursor:pointer;">+ Añadir Fila de Trabajo</button>
        </div>

        <div class="card mt-3">
            <h3>⏱️ Tiempos de Ejecución Estimados</h3>
            <div style="display:flex; gap:10px; margin-top:10px;">
                <input type="number" id="tiempoCantidad" value="1" style="width:80px;">
                <select id="tiempoUnidad">
                    <option value="Horas">Horas</option>
                    <option value="Días">Días</option>
                    <option value="Semanas">Semanas</option>
                </select>
            </div>
        </div>

        <div class="card mt-3 text-right" style="display:flex; justify-content:space-between; align-items:center; background:#e8f5e9; flex-wrap:wrap; gap:10px;">
            <div style="display:flex; align-items:center; gap:8px;">
                <label style="font-weight:bold; cursor:pointer; display:flex; align-items:center; gap:8px; font-size:15px; color:#1b5e20;">
                    <input type="checkbox" id="incluirIva" checked style="transform: scale(1.3); cursor:pointer;">
                    Aplicar IVA (21%)
                </label>
            </div>
            <div style="display:flex; align-items:center; gap:15px;">
                <h2 style="color:#1b5e20; margin:0;">TOTAL GENERAL:</h2>
                <h1 id="totalGeneralLabel" style="color:#1b5e20; margin:0;">$ 0,00</h1>
            </div>
        </div>

        <div class="mt-3" style="margin-bottom:30px; text-align:right; display:flex; justify-content:flex-end; gap:12px; flex-wrap: wrap;">
            <button id="btnReciboObrero" style="padding:12px 20px; font-size:15px; background:#1d4ed8; color:white; border:none; border-radius:4px; font-weight:bold; cursor:pointer;">👷 Recibo Obrero</button>
            <button id="btnListaCompras" style="padding:12px 20px; font-size:15px; background:#475569; color:white; border:none; border-radius:4px; font-weight:bold; cursor:pointer;">📋 Lista de Compras</button>
            <button id="btnPDF" style="padding:12px 25px; font-size:16px; background:#b71c1c; color:white; border:none; border-radius:4px; font-weight:bold; cursor:pointer;">📄 Crear PDF</button>
            <button id="btnGuardar" style="padding:12px 25px; font-size:16px; background:#104E2E; color:white; border:none; border-radius:4px; font-weight:bold; cursor:pointer;">💾 Guardar Presupuesto</button>
        </div>
        `;
        
        document.getElementById("fecha").value = new Date().toISOString().split('T')[0];
        this.manejarCambioEstado("Borrador");
    },

    async cargarClientes() {
        const select = document.getElementById("cliente");
        if (!select) return;
        try {
            const lista = await getAll("clientes");
            select.innerHTML = '<option value="">Seleccione un cliente...</option>';
            lista.sort((a,b) => a.nombre.localeCompare(b.nombre));
            lista.forEach(c => {
                const doc = c.numeroDocumento || "S/D";
                const ref = c.referencia || "Particular";
                const option = document.createElement("option");
                option.value = c.id;
                option.textContent = `${c.nombre} (${ref} - ${doc})`;
                select.appendChild(option);
            });
        } catch (e) { console.error(e); }
    },

    async cargarCatalogo() {
        try { this.catalogo = await getAll("catalogos"); } catch(e){ console.error(e); }
    },

    async cargarGarantias() {
        try { this.garantiasDisponibles = await getAll("garantias"); } catch(e){ console.error(e); }
    },

    manejarCambioEstado(estadoActual) {
        const contenedor = document.getElementById("contenedorDinamicoEstado");
        if (!contenedor) return;

        if (estadoActual === "Enviado") {
            contenedor.innerHTML = `
            <div class="card mt-3" style="border-left:5px solid #2196F3;">
                <h3>📝 Detalles / Observaciones del Envío</h3>
                <textarea id="descripcionTrabajo" rows="4" placeholder="Escribí aquí términos de validez, aclaraciones del servicio o formas de pago..." style="width:100%; margin-top:10px; padding:8px; box-sizing:border-box;"></textarea>
            </div>`;
        } else if (estadoActual === "Finalizado") {
            const especialidadesSeleccionadas = [];
            document.querySelectorAll(".especialidad:checked").forEach(cb => {
                especialidadesSeleccionadas.push(cb.value);
            });

            const garantiasFiltradas = this.garantiasDisponibles.filter(g => {
                if (especialidadesSeleccionadas.length === 0) return true;
                return especialidadesSeleccionadas.includes(g.especialidad);
            });

            let opcionesGarantia = garantiasFiltradas.map(g => 
                `<option value="${g.id}">${g.titulo || g.nombre} (${g.duracion || 'S/D'})</option>`
            ).join("");

            contenedor.innerHTML = `
            <div class="card mt-3" style="border-left:5px solid #616161;">
                <h3>📜 Vincular Certificado de Garantía</h3>
                <p class="text-muted">Garantías filtradas según las especialidades del trabajo requeridas.</p>
                <select id="garantiaVinculada" style="width:100%; margin-top:10px; padding:8px;">
                    <option value="">Ninguna garantía asociada...</option>
                    ${opcionesGarantia}
                </select>
            </div>`;
        } else {
            contenedor.innerHTML = "";
        }
    },

    eventos() {
        document.getElementById("estado").addEventListener("change", (e) => {
            this.manejarCambioEstado(e.target.value);
        });

        const chkIva = document.getElementById("incluirIva");
        if (chkIva) {
            chkIva.addEventListener("change", () => this.recalcularTotales());
        }

        document.getElementById("btnNuevoCliente").onclick = () => this.abrirModalCliente();
        document.getElementById("btnFilaMaterial").onclick = () => this.crearFilaMaterial();
        document.getElementById("btnFilaManoObra").onclick = () => this.crearFilaManoObra();
        document.getElementById("btnGuardar").onclick = () => this.guardarPresupuesto();
        document.getElementById("btnPDF").onclick = () => this.generarPDF();
        document.getElementById("btnListaCompras").onclick = () => this.generarPDFListaCompras();
        document.getElementById("btnReciboObrero").onclick = () => this.abrirModalReciboObrero();

        document.querySelectorAll(".especialidad").forEach(cb => {
            cb.addEventListener("change", () => {
                const estadoActual = document.getElementById("estado").value;
                if (estadoActual === "Finalizado") {
                    this.manejarCambioEstado("Finalizado");
                }
            });
        });
    },

    abrirModalReciboObrero() {
        const hoyArg = new Date().toLocaleDateString("es-AR");
        const fechaInput = document.getElementById("fecha")?.value || "";
        const { formateado: codigoRef } = obtenerCorrelativoMensual([], fechaInput);

        const modal = document.createElement("div");
        modal.id = "modalReciboObrero";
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
                <h3 style="margin-top:0; color:#104E2E;">👷 Recibo para Obrero</h3>
                <p style="font-size:13px; color:#475569; margin-bottom:14px;">Comprobante de pago por jornada, adelanto o tarea.</p>

                <label style="font-size:13px; font-weight:bold;">Nombre y Apellido del Obrero</label>
                <input id="obrNombre" type="text" placeholder="Ej: Juan Pérez" style="width:100%; padding:8px; margin:4px 0 12px; box-sizing:border-box; border:1px solid #cbd5e1; border-radius:4px;">

                <div style="display:flex; gap:10px;">
                    <div style="flex:1;">
                        <label style="font-size:13px; font-weight:bold;">DNI / CUIL</label>
                        <input id="obrDoc" type="text" placeholder="Ej: 30123456" style="width:100%; padding:8px; margin:4px 0 12px; box-sizing:border-box; border:1px solid #cbd5e1; border-radius:4px;">
                    </div>
                    <div style="flex:1;">
                        <label style="font-size:13px; font-weight:bold;">Fecha Emisión</label>
                        <input id="obrFecha" type="text" value="${hoyArg}" style="width:100%; padding:8px; margin:4px 0 12px; box-sizing:border-box; border:1px solid #cbd5e1; border-radius:4px;">
                    </div>
                </div>

                <div style="display:flex; gap:10px;">
                    <div style="flex:1;">
                        <label style="font-size:13px; font-weight:bold;">Monto Abonado ($)</label>
                        <input id="obrMonto" type="number" step="0.01" placeholder="0.00" style="width:100%; padding:8px; margin:4px 0 12px; box-sizing:border-box; border:1px solid #cbd5e1; border-radius:4px;">
                    </div>
                    <div style="flex:1;">
                        <label style="font-size:13px; font-weight:bold;">Medio de Pago</label>
                        <select id="obrMedio" style="width:100%; padding:8px; margin:4px 0 12px; box-sizing:border-box; border:1px solid #cbd5e1; border-radius:4px;">
                            <option value="Efectivo">Efectivo</option>
                            <option value="Transferencia">Transferencia</option>
                            <option value="Mercado Pago">Mercado Pago</option>
                        </select>
                    </div>
                </div>

                <label style="font-size:13px; font-weight:bold;">Concepto / Detalle del Trabajo</label>
                <textarea id="obrAclaracion" rows="3" placeholder="Ej: Pago de jornada / adelanto por obra..." style="width:100%; padding:8px; margin:4px 0 16px; box-sizing:border-box; border:1px solid #cbd5e1; border-radius:4px;">Pago correspondiente a tareas de obra / mano de obra.</textarea>

                <div style="display:flex; justify-content:flex-end; gap:10px;">
                    <button id="btnCancelarReciboObrero" style="padding:8px 14px; background:#e2e8f0; border:none; border-radius:4px; cursor:pointer; font-weight:bold;">Cancelar</button>
                    <button id="btnConfirmarReciboObrero" style="padding:8px 14px; background:#104E2E; color:white; border:none; border-radius:4px; cursor:pointer; font-weight:bold;">📄 Descargar Recibo</button>
                </div>
            </div>
        `;

        document.body.appendChild(modal);

        document.getElementById("btnCancelarReciboObrero").onclick = () => modal.remove();
        document.getElementById("btnConfirmarReciboObrero").onclick = async () => {
            const nombreObrero = document.getElementById("obrNombre").value.trim();
            if (!nombreObrero) {
                alert("⚠️ Ingresá el nombre del obrero.");
                return;
            }

            const docObrero = document.getElementById("obrDoc").value.trim();
            const fechaEmision = document.getElementById("obrFecha").value.trim() || hoyArg;
            const monto = Number(document.getElementById("obrMonto").value || 0);
            const medio = document.getElementById("obrMedio").value;
            const detalle = document.getElementById("obrAclaracion").value.trim();
            const numeroRecibo = `OBR-${codigoRef}`;

            guardarPagoObreroEnBanco({
                numero: numeroRecibo,
                fecha: fechaEmision,
                obreroNombre: nombreObrero,
                docObrero,
                monto,
                medioPago: medio,
                aclaracion: detalle
            });

            const { exportarPresupuestoPDF } = await import("./pdf.js");
            await exportarPresupuestoPDF({
                esRecibo: true,
                numero: numeroRecibo,
                fecha: fechaEmision,
                clienteNombre: nombreObrero,
                clienteDireccion: "",
                clienteTelefono: "",
                clienteTipoDoc: "DNI/CUIL",
                clienteNumDoc: docObrero,
                montoRecibido: monto,
                medioPago: medio,
                aclaracion: `Obrero: ${nombreObrero}${docObrero ? ` (${docObrero})` : ""} — ${detalle}`,
                logo: "./logo_083121.png"
            });

            modal.remove();
        };
    },

    crearFilaMaterial() {
        const tbody = document.querySelector("#tablaMateriales tbody");
        const tr = document.createElement("tr");

        let opcionesHTML = `<option value="">-- Seleccionar Material --</option>`;
        const materialesSolo = this.catalogo.filter(item => item.tipo === "material");
        
        materialesSolo.forEach(item => {
            opcionesHTML += `<option value="${item.id}" data-precio="${item.precio || item.costo || 0}">${item.concepto || item.nombre}</option>`;
        });

        tr.innerHTML = `
            <td><input type="number" class="cantidad" value="1" style="width:70px;"></td>
            <td><select class="concepto" style="width:100%;">${opcionesHTML}</select></td>
            <td><input type="number" class="precio" value="0" style="width:110px;"></td>
            <td><input type="number" class="total" value="0" style="width:110px;" disabled></td>
            <td><button class="btnBorrarFila" style="color:red; background:none; border:none; font-weight:bold; cursor:pointer;">❌</button></td>
        `;

        const combo = tr.querySelector(".concepto");
        const inputPrecio = tr.querySelector(".precio");
        const inputCantidad = tr.querySelector(".cantidad");
        const inputTotal = tr.querySelector(".total");

        combo.addEventListener("change", () => {
            const selected = combo.selectedOptions[0];
            const precio = selected ? (selected.dataset.precio || 0) : 0;
            inputPrecio.value = precio;
            inputTotal.value = precio * Number(inputCantidad.value);
            this.recalcularTotales();
        });

        inputPrecio.addEventListener("input", () => {
            inputTotal.value = Number(inputPrecio.value) * Number(inputCantidad.value);
            this.recalcularTotales();
        });

        inputCantidad.addEventListener("input", () => {
            inputTotal.value = Number(inputPrecio.value) * Number(inputCantidad.value);
            this.recalcularTotales();
        });

        tr.querySelector(".btnBorrarFila").onclick = () => {
            tr.remove();
            this.recalcularTotales();
        };

        tbody.appendChild(tr);
    },

    crearFilaManoObra() {
        const tbody = document.querySelector("#tablaManoObra tbody");
        const tr = document.createElement("tr");

        let opcionesHTML = `<option value="">-- Seleccionar Tarea / Servicio --</option>`;
        const manoObraSolo = this.catalogo.filter(item => item.tipo === "mano_obra");
        
        manoObraSolo.forEach(item => {
            opcionesHTML += `<option value="${item.id}" data-precio="${item.precio || item.costo || 0}">${item.concepto || item.nombre}</option>`;
        });

        tr.innerHTML = `
            <td><input type="number" class="mo-cantidad" value="1" style="width:70px;"></td>
            <td>
                <select class="mo-unidad" style="width:100%;">
                    <option value="Global">Global</option>
                    <option value="Hora">Hora</option>
                    <option value="Metro">Metro</option>
                    <option value="Unidad">Unidad</option>
                </select>
            </td>
            <td><select class="mo-concepto" style="width:100%;">${opcionesHTML}</select></td>
            <td><input type="number" class="mo-precio" value="0" style="width:110px;"></td>
            <td><input type="number" class="mo-total" value="0" style="width:110px;" disabled></td>
            <td><button class="btnBorrarMO" style="color:red; background:none; border:none; font-weight:bold; cursor:pointer;">❌</button></td>
        `;

        const comboMO = tr.querySelector(".mo-concepto");
        const inputCantidad = tr.querySelector(".mo-cantidad");
        const inputPrecio = tr.querySelector(".mo-precio");
        const inputTotal = tr.querySelector(".mo-total");

        const calcularFila = () => {
            inputTotal.value = Number(inputCantidad.value) * Number(inputPrecio.value);
            this.recalcularTotales();
        };

        comboMO.addEventListener("change", () => {
            const selected = comboMO.selectedOptions[0];
            const precio = selected ? (selected.dataset.precio || 0) : 0;
            inputPrecio.value = precio;
            calcularFila();
        });

        inputCantidad.addEventListener("input", calcularFila);
        inputPrecio.addEventListener("input", calcularFila);

        tr.querySelector(".btnBorrarMO").onclick = () => {
            tr.remove();
            this.recalcularTotales();
        };

        tbody.appendChild(tr);
    },

    recalcularTotales() {
        let totalMat = 0;
        document.querySelectorAll("#tablaMateriales tbody tr").forEach(tr => {
            totalMat += Number(tr.querySelector(".total").value || 0);
        });

        let totalMO = 0;
        document.querySelectorAll("#tablaManoObra tbody tr").forEach(tr => {
            totalMO += Number(tr.querySelector(".mo-total").value || 0);
        });

        const subtotal = totalMat + totalMO;
        const aplicarIva = document.getElementById("incluirIva") ? document.getElementById("incluirIva").checked : true;
        const totalGral = aplicarIva ? (subtotal * 1.21) : subtotal;

        document.getElementById("totalGeneralLabel").textContent = `$ ${totalGral.toLocaleString("es-AR", { minimumFractionDigits: 2 })}`;
    },

    async generarPDFListaCompras() {
        const idCliente = document.getElementById("cliente").value;
        if (!idCliente) {
            alert("⚠️ Por favor, seleccione un cliente antes de exportar la Lista de Compras.");
            return;
        }

        const clienteSelect = document.getElementById("cliente");
        const clienteNombreText = clienteSelect.options[clienteSelect.selectedIndex].text;

        const { getById } = await import("./storage.js");
        const clienteData = await getById("clientes", Number(idCliente)) || {};

        const materialesParaExportar = [];
        document.querySelectorAll("#tablaMateriales tbody tr").forEach(fila => {
            const combo = fila.querySelector(".concepto");
            if(combo && combo.value) {
                materialesParaExportar.push({
                    cantidad: fila.querySelector(".cantidad").value,
                    concepto: combo.selectedOptions[0].text
                });
            }
        });

        const manoObraParaExportar = [];
        document.querySelectorAll("#tablaManoObra tbody tr").forEach(fila => {
            const combo = fila.querySelector(".mo-concepto");
            if(combo && combo.value) {
                manoObraParaExportar.push({
                    cantidad: fila.querySelector(".mo-cantidad").value,
                    unidad: fila.querySelector(".mo-unidad").value,
                    concepto: combo.selectedOptions[0].text
                });
            }
        });

        try {
            const { exportarListaComprasPDF } = await import("./listaComprasPdf.js");
            
            await exportarListaComprasPDF({
                fecha: document.getElementById("fecha").value,
                clienteNombre: clienteData.nombre || clienteNombreText,
                clienteDireccion: clienteData.direccion || "S/D",
                clienteTelefono: clienteData.telefono || "S/D",
                materiales: materialesParaExportar,
                manoObra: manoObraParaExportar
            });
        } catch (err) {
            console.error("Error al ejecutar el módulo aislado de lista de compras:", err);
            alert("❌ No se pudo descargar la lista de compras de forma aislada.");
        }
    },

    async guardarPresupuesto() {
        const idCliente = document.getElementById("cliente").value;
        if (!idCliente) {
            alert("Por favor, selecciona un cliente.");
            return;
        }

        const fechaValor = document.getElementById("fecha").value;
        const listaExistente = (await getAll("presupuestos")) || [];
        const { formateado: correlativoMensual } = obtenerCorrelativoMensual(listaExistente, fechaValor);
        const estadoSel = document.getElementById("estado").value;

        let prefijoLetra = "B";
        if (estadoSel === "Enviado") prefijoLetra = "E";
        if (estadoSel === "Finalizado") prefijoLetra = "T";

        const numeroPresupuestoConLetra = `${prefijoLetra}-${correlativoMensual}`;
        const specs = [];
        document.querySelectorAll(".especialidad:checked").forEach(cb => specs.push(cb.value));

        let totalMat = 0;
        document.querySelectorAll("#tablaMateriales tbody tr").forEach(tr => { totalMat += Number(tr.querySelector(".total").value || 0); });
        let totalMO = 0;
        document.querySelectorAll("#tablaManoObra tbody tr").forEach(tr => { totalMO += Number(tr.querySelector(".mo-total").value || 0); });

        const aplicarIva = document.getElementById("incluirIva") ? document.getElementById("incluirIva").checked : true;
        const subtotal = totalMat + totalMO;

        const datos = {
            id: Date.now(),
            numero: correlativoMensual,
            numeroFormat: numeroPresupuestoConLetra,
            fecha: fechaValor,
            estado: estadoSel,
            cliente: Number(idCliente),
            especialidades: specs,
            incluirIva: aplicarIva,
            descripcionTrabajo: document.getElementById("descripcionTrabajo") ? document.getElementById("descripcionTrabajo").value.trim() : "",
            garantíaId: document.getElementById("garantiaVinculada") ? document.getElementById("garantiaVinculada").value : "",
            materiales: [],
            manoObraDetalle: [],
            totalGeneral: Number((aplicarIva ? (subtotal * 1.21) : subtotal).toFixed(2)),
            tiempo: { 
                cantidad: Number(document.getElementById("tiempoCantidad").value),
                unidad: document.getElementById("tiempoUnidad").value
            }
        };

        document.querySelectorAll("#tablaMateriales tbody tr").forEach(fila => {
            const comboSel = fila.querySelector(".concepto");
            if(comboSel && comboSel.value) {
                datos.materiales.push({
                    amount: Number(fila.querySelector(".cantidad").value),
                    cantidad: Number(fila.querySelector(".cantidad").value),
                    idConcepto: comboSel.value,
                    descripcion: comboSel.selectedOptions[0].text,
                    precio: Number(fila.querySelector(".precio").value),
                    total: Number(fila.querySelector(".total").value)
                });
            }
        });

        document.querySelectorAll("#tablaManoObra tbody tr").forEach(fila => {
            const comboSel = fila.querySelector(".mo-concepto");
            if(comboSel && comboSel.value) {
                datos.manoObraDetalle.push({
                    cantidad: Number(fila.querySelector(".mo-cantidad").value),
                    unidad: fila.querySelector(".mo-unidad").value,
                    idConcepto: comboSel.value,
                    descripcion: comboSel.selectedOptions[0].text,
                    precio: Number(fila.querySelector(".mo-precio").value),
                    total: Number(fila.querySelector(".mo-total").value)
                });
            }
        });

        try {
            await save("presupuestos", datos);
            alert(`✅ Presupuesto guardado con éxito: ${numeroPresupuestoConLetra}`);
            this.load();
        } catch (error) {
            console.error(error);
            alert("No se pudo guardar el presupuesto.");
        }
    }, 

    cargarLibreriaPDF() {
        return new Promise((resolve) => {
            if (typeof html2pdf !== "undefined") return resolve();
            const script = document.createElement("script");
            script.src = "https://cdnjs.cloudflare.com/ajax/libs/html2pdf.js/0.10.1/html2pdf.bundle.min.js";
            script.onload = () => resolve();
            document.head.appendChild(script);
        });
    },

    async generarPDF() {
        const idCliente = document.getElementById("cliente").value;
        if (!idCliente) {
            alert("⚠️ Seleccioná un cliente antes de exportar el PDF.");
            return;
        }

        const { getById, getAll } = await import("./storage.js");
        const { exportarPresupuestoPDF } = await import("./pdf.js");

        const fechaValor = document.getElementById("fecha").value;
        const presupuestosExistentes = (await getAll("presupuestos")) || [];
        const { formateado: correlativoMensual } = obtenerCorrelativoMensual(presupuestosExistentes, fechaValor);
        const estadoSel = document.getElementById("estado") ? document.getElementById("estado").value : "Borrador";
        let letra = "B";
        if (estadoSel === "Enviado") letra = "E";
        if (estadoSel === "Finalizado") letra = "T";
        const numeroRealPresupuesto = `${letra}-${correlativoMensual}`;

        const clienteData = await getById("clientes", Number(idCliente)) || {};

        let totalMaterialesNeto = 0;
        document.querySelectorAll("#tablaMateriales tbody tr").forEach(tr => {
            const inputTotal = tr.querySelector(".total");
            if (inputTotal) totalMaterialesNeto += Number(inputTotal.value || 0);
        });

        let totalManoObraNeto = 0;
        const manoObraItemsDetalle = [];

        document.querySelectorAll("#tablaManoObra tbody tr").forEach(tr => {
            const comboSel = tr.querySelector(".mo-concepto");
            if (comboSel && comboSel.value) {
                const cant = Number(tr.querySelector(".mo-cantidad").value || 1);
                const un = tr.querySelector(".mo-unidad").value || "";
                const prec = Number(tr.querySelector(".mo-precio").value || 0);
                const tot = Number(tr.querySelector(".mo-total").value || 0);

                totalManoObraNeto += tot;

                manoObraItemsDetalle.push({
                    concepto: comboSel.selectedOptions[0].text,
                    cantidad: cant,
                    unidad: un,
                    precio: prec,
                    total: tot
                });
            }
        });

        const aplicarIva = document.getElementById("incluirIva") ? document.getElementById("incluirIva").checked : true;

        const ivaMateriales = aplicarIva ? (totalMaterialesNeto * 0.21) : 0;
        const ivaManoObra = aplicarIva ? (totalManoObraNeto * 0.21) : 0;

        const columnaTotalNeto = totalMaterialesNeto + totalManoObraNeto;
        const columnaTotalIva = ivaMateriales + ivaManoObra;
        const totalAPagarFinal = columnaTotalNeto + columnaTotalIva;

        const fechaInput = fechaValor.split("-").reverse().join("/");
        const tiempoCant = document.getElementById("tiempoCantidad").value || "1";
        const tiempoUnidad = document.getElementById("tiempoUnidad").value || "Días";
        const observacionesInput = document.getElementById("descripcionTrabajo") ? document.getElementById("descripcionTrabajo").value.trim() : "";
        const logoPath  = "./logo_083121.png";
        
        const paqueteDatos = {
            numero: numeroRealPresupuesto,
            fecha: fechaInput,
            clienteNombre: clienteData.nombre || '',
            clienteDireccion: clienteData.direccion || '',
            clienteTelefono: clienteData.telefono || '',
            clienteTipoDoc: clienteData.tipoDocumento || 'CUIL/CUIT',
            clienteNumDoc: clienteData.numeroDocumento || '',
            manoObraItems: manoObraItemsDetalle,
            incluirIva: aplicarIva,
            totalMaterialesNeto: totalMaterialesNeto,
            totalManoObraNeto: totalManoObraNeto,
            ivaMateriales: ivaMateriales,
            ivaManoObra: ivaManoObra,
            columnaTotalNeto: columnaTotalNeto,
            columnaTotalIva: columnaTotalIva,
            totalAPagarFinal: totalAPagarFinal,
            tiempoCant: tiempoCant,
            tiempoUnidadTexto: tiempoUnidad === 'Días' ? 'uno' : tiempoCant,
            tiempoUnidadPlural: tiempoUnidad === 'Días' ? (Number(tiempoCant) === 1 ? 'DIA' : 'DIAS') : tiempoUnidad.toUpperCase(),
            logo: logoPath,
            observaciones: observacionesInput,
            esFactura: estadoSel === "Facturado",
            garantiaAplica: "Texto personalizado de cuando aplica...",
            garantiaExclusiones: "Texto personalizado de exclusiones..."
        };

        await exportarPresupuestoPDF(paqueteDatos);
    },

    abrirModalCliente() {
        const modalContainer = document.createElement("div");
        modalContainer.id = "dynamicModalContainer";
        Object.assign(modalContainer.style, {
            position: "fixed",
            top: "0",
            left: "0",
            width: "100vw",
            height: "100vh",
            backgroundColor: "rgba(0, 0, 0, 0.5)",
            display: "flex",
            justifyContent: "center",
            alignItems: "center",
            zIndex: "99999"
        });

        modalContainer.innerHTML = `
        <div style="background: white; padding: 25px; border-radius: 8px; width: 500px; max-width: 90%; max-height: 85vh; overflow-y: auto; box-shadow: 0px 4px 10px rgba(0,0,0,0.3); font-family: sans-serif;">
            <h2 style="color: #104E2E; margin-top:0; display:flex; align-items:center; gap:10px;">👤 Registrar Nuevo Cliente</h2>
            <p style="color: gray; font-size: 13px; margin-bottom:20px;">Los datos se guardarán directamente en tu base de datos central.</p>
            
            <label style="font-weight:bold; font-size:14px;">Nombre y Apellido</label><br>
            <input id="cliNombre" type="text" style="width:100%; padding:8px; margin-top:4px; margin-bottom:15px; box-sizing:border-box; border:1px solid #ccc; border-radius:4px;"><br>

            <div style="display:flex; gap:15px; margin-bottom:15px;">
                <div style="flex:1;">
                    <label style="font-weight:bold; font-size:14px;">📍 Referencia (Zona/Localidad)</label><br>
                    <select id="cliReferencia" style="width:100%; padding:8px; margin-top:4px; border:1px solid #ccc; border-radius:4px;">
                        <option value="Resistencia">Resistencia</option>
                        <option value="Fontana">Fontana</option>
                        <option value="Barranqueras">Barranqueras</option>
                        <option value="Puerto Vilelas">Puerto Vilelas</option>
                        <option value="Particular">Particular (Sin Zona)</option>
                        <option value="Interior Chaco">Interior / Chaco</option>
                    </select>
                </div>
                <div style="flex:1;">
                    <label style="font-weight:bold; font-size:14px;">🏢 Tipo Documento</label><br>
                    <select id="cliTipo" style="width:100%; padding:8px; margin-top:4px; border:1px solid #ccc; border-radius:4px;">
                        <option value="X">🏠 Particular (Consumidor Final / X)</option>
                        <option value="CUIT">🏭 Comercio (CUIT)</option>
                        <option value="CUIL">💼 Profesional / Empleado (CUIL)</option>
                    </select>
                </div>
            </div>

            <label style="font-weight:bold; font-size:14px;">Teléfono</label><br>
            <input id="cliTelefono" type="text" placeholder="Ej: 3624XXXXXX" style="width:100%; padding:8px; margin-top:4px; margin-bottom:15px; box-sizing:border-box; border:1px solid #ccc; border-radius:4px;"><br>

            <label style="font-weight:bold; font-size:14px;">Dirección</label><br>
            <input id="cliDireccion" type="text" style="width:100%; padding:8px; margin-top:4px; margin-bottom:15px; box-sizing:border-box; border:1px solid #ccc; border-radius:4px;"><br>

            <label style="font-weight:bold; font-size:14px;">Número de Documento / CUIT</label><br>
            <input id="cliNumero" type="text" value="X" placeholder="Escribí el número o X si no tiene" style="width:100%; padding:8px; margin-top:4px; margin-bottom:15px; box-sizing:border-box; border:1px solid #ccc; border-radius:4px;"><br>

            <label style="font-weight:bold; font-size:14px;">Observaciones</label><br>
            <textarea id="cliObs" rows="2" style="width:100%; padding:8px; margin-top:4px; margin-bottom:20px; box-sizing:border-box; border:1px solid #ccc; border-radius:4px; resize:vertical;"></textarea><br>

            <div style="display:flex; justify-content: flex-end; gap:10px;">
                <button id="cancelarCliente" style="padding:10px 15px; background:#ccc; border:none; border-radius:4px; cursor:pointer; font-weight:bold;">Cancelar</button>
                <button id="guardarCliente" style="padding:10px 15px; background:#104E2E; color:white; border:none; border-radius:4px; cursor:pointer; font-weight:bold;">💾 Guardar Cliente</button>
            </div>
        </div>
        `;

        document.body.appendChild(modalContainer);

        document.getElementById("cliTipo").addEventListener("change", e => {
            const campoNum = document.getElementById("cliNumero");
            if (e.target.value === "X") {
                campoNum.value = "X";
            } else if (campoNum.value === "X") {
                campoNum.value = "";
            }
        });

        document.getElementById("cancelarCliente").onclick = () => {
            modalContainer.remove();
        };

        document.getElementById("guardarCliente").onclick = async () => {
            const nombre = document.getElementById("cliNombre").value.trim();
            const referencia = document.getElementById("cliReferencia").value;
            const telefono = document.getElementById("cliTelefono").value.trim();
            const direccion = document.getElementById("cliDireccion").value.trim();
            const tipoDocumento = document.getElementById("cliTipo").value;
            const numeroDocumento = document.getElementById("cliNumero").value.trim();
            const observaciones = document.getElementById("cliObs").value.trim();

            if (!nombre) {
                alert("Ingrese el nombre del cliente.");
                return;
            }

            try {
                const clientesActuales = await getAll("clientes");
                let proximoId = 1;
                if (clientesActuales.length > 0) {
                    const ids = clientesActuales.map(c => Number(c.id || 0));
                    proximoId = Math.max(...ids) + 1;
                }

                const nuevoCliente = {
                    id: proximoId,
                    nombre: nombre,
                    referencia: referencia,
                    telefono: telefono,
                    direccion: direccion,
                    tipoDocumento: tipoDocumento,
                    numeroDocumento: numeroDocumento,
                    observaciones: observaciones
                };

                await save("clientes", nuevoCliente);
                alert(`🎉 Cliente "${nombre}" registrado con éxito.`);
                modalContainer.remove();
                await this.cargarClientes();
                document.getElementById("cliente").value = nuevoCliente.id;
            } catch(err) { 
                console.error("Error al guardar cliente:", err); 
                alert("Ocurrió un error al intentar registrar el cliente.");
            }
        };
    }
};

export default presupuestos;

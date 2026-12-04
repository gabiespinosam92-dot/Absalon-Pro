import { getAll, save, remove } from "./storage.js";

const CLAVE_GARANTIAS_EMITIDAS = "absalon_garantias_emitidas";

const calcularFechaVencimientoISO = (fechaEmisionStr, duracionStr) => {
    const base = fechaEmisionStr ? new Date(`${fechaEmisionStr}T12:00:00`) : new Date();
    if (isNaN(base.getTime())) return fechaEmisionStr || "";

    const txt = String(duracionStr || "").toLowerCase().trim();
    const match = txt.match(/(\d+)/);
    const cantidad = match ? Number(match[1]) : 30;

    const venc = new Date(base.getFullYear(), base.getMonth(), base.getDate());
    if (txt.includes("año") || txt.includes("ano")) {
        venc.setFullYear(venc.getFullYear() + cantidad);
    } else if (txt.includes("mes")) {
        venc.setMonth(venc.getMonth() + cantidad);
    } else if (txt.includes("semana")) {
        venc.setDate(venc.getDate() + cantidad * 7);
    } else {
        venc.setDate(venc.getDate() + cantidad);
    }

    const y = venc.getFullYear();
    const m = String(venc.getMonth() + 1).padStart(2, "0");
    const d = String(venc.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
};

const parseFechaLocal = (fechaStr) => {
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
};

const evaluarEstadoGarantia = (vencimientoStr) => {
    const fechaVenc = parseFechaLocal(vencimientoStr);
    const hoy = new Date();
    const inicioHoy = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate());

    if (!fechaVenc) {
        return {
            estado: "vigente",
            etiqueta: "Vigente",
            diasRestantes: 999,
            colorFondo: "#dcfce7",
            colorTexto: "#166534",
            colorBorde: "#86efac",
            badgeBg: "#16a34a"
        };
    }

    const diffDias = Math.round((fechaVenc - inicioHoy) / (1000 * 60 * 60 * 24));

    if (diffDias < 0) {
        return {
            estado: "vencida",
            etiqueta: `Vencida (hace ${Math.abs(diffDias)} d)`,
            diasRestantes: diffDias,
            colorFondo: "#f1f5f9",
            colorTexto: "#475569",
            colorBorde: "#fca5a5",
            badgeBg: "#dc2626"
        };
    }

    if (diffDias <= 15) {
        return {
            estado: "proxima",
            etiqueta: diffDias === 0 ? "Vence hoy" : `Por vencer (${diffDias} d)`,
            diasRestantes: diffDias,
            colorFondo: "#fef9c3",
            colorTexto: "#854d0e",
            colorBorde: "#fde047",
            badgeBg: "#ca8a04"
        };
    }

    return {
        estado: "vigente",
        etiqueta: `Vigente (${diffDias} d)`,
        diasRestantes: diffDias,
        colorFondo: "#f0fdf4",
        colorTexto: "#166534",
        colorBorde: "#86efac",
        badgeBg: "#16a34a"
    };
};

const leerEmitidas = () => {
    try {
        const raw = localStorage.getItem(CLAVE_GARANTIAS_EMITIDAS);
        const arr = raw ? JSON.parse(raw) : [];
        return Array.isArray(arr) ? arr : [];
    } catch (e) {
        return [];
    }
};

const guardarEmitida = (nueva) => {
    const lista = leerEmitidas();
    lista.unshift(nueva);
    localStorage.setItem(CLAVE_GARANTIAS_EMITIDAS, JSON.stringify(lista));
    return lista;
};

const eliminarEmitida = (id) => {
    const lista = leerEmitidas().filter(item => String(item.id) !== String(id));
    localStorage.setItem(CLAVE_GARANTIAS_EMITIDAS, JSON.stringify(lista));
    return lista;
};

export const garantias = {
    datos: [],
    clientes: [],
    presupuestos: [],
    emitidas: [],
    pestanaActiva: "emitidas",
    filtroEstado: "todas",

    async iniciar() {
        await this.cargarGarantias();
        await this.cargarApoyos();
        this.render();
        this.eventos();
    },

    async cargarGarantias() {
        try {
            this.datos = (await getAll("garantias")) || [];
        } catch (error) {
            console.error("Error al cargar las garantías:", error);
            this.datos = [];
        }
        this.emitidas = leerEmitidas();
    },

    async cargarApoyos() {
        try {
            this.clientes = (await getAll("clientes")) || [];
            this.presupuestos = (await getAll("presupuestos")) || [];
        } catch (error) {
            console.error("Error al cargar clientes/presupuestos en garantías:", error);
            this.clientes = [];
            this.presupuestos = [];
        }
    },

    _obtenerNombreClientePorId(ref) {
        if (!ref) return "";
        const c = this.clientes.find(
            cli => String(cli.id) === String(ref) || String(cli.nombre).toLowerCase() === String(ref).toLowerCase()
        );
        return c ? c.nombre : String(ref);
    },

    render() {
        const main = document.getElementById("workspace");
        if (!main) return;

        const hoyISO = new Date().toISOString().split("T")[0];
        const vencDefault = calcularFechaVencimientoISO(hoyISO, "165 días");

        const opcionesClientes = this.clientes
            .slice()
            .sort((a, b) => String(a.nombre || "").localeCompare(String(b.nombre || "")))
            .map(c => `<option value="${c.id}" data-nombre="${c.nombre}">${c.nombre}</option>`)
            .join("");

        const opcionesPresupuestos = this.presupuestos
            .slice()
            .reverse()
            .map(p => {
                const num = p.numeroFormat || p.numero || p.id;
                const cliNom = this._obtenerNombreClientePorId(p.cliente);
                return `<option value="${num}" data-cliente="${cliNom}">${num}${cliNom ? ` — ${cliNom}` : ""}</option>`;
            })
            .join("");

        const opcionesPlantillas = this.datos
            .map(g => `<option value="${g.id}" data-duracion="${g.duracion || "165 días"}" data-titulo="${g.titulo || g.nombre}">${g.titulo || g.nombre} (${g.duracion || "S/D"})</option>`)
            .join("");

        const tabEmitidasStyle = this.pestanaActiva === "emitidas"
            ? "background:#104E2E; color:white; border:1px solid #104E2E;"
            : "background:white; color:#104E2E; border:1px solid #104E2E;";

        const tabGestionStyle = this.pestanaActiva === "gestion"
            ? "background:#104E2E; color:white; border:1px solid #104E2E;"
            : "background:white; color:#104E2E; border:1px solid #104E2E;";

        main.innerHTML = `
            <div class="workspace">
                <div class="welcome-card" style="border-left: 5px solid #104E2E; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:12px;">
                    <div>
                        <h2 style="margin:0;">🛡️ Garantías y Control de Vencimientos</h2>
                        <p style="margin:4px 0 0 0;">Revisá las garantías emitidas por color de vencimiento o emití y administrá plantillas.</p>
                    </div>
                    <div style="display:flex; gap:8px; flex-wrap:wrap;">
                        <button type="button" id="btnTabEmitidas" style="${tabEmitidasStyle} padding:8px 14px; border-radius:6px; cursor:pointer; font-weight:bold;">
                            📋 Garantías Emitidas (${this.emitidas.length})
                        </button>
                        <button type="button" id="btnTabGestion" style="${tabGestionStyle} padding:8px 14px; border-radius:6px; cursor:pointer; font-weight:bold;">
                            📜 Emitir y Plantillas
                        </button>
                    </div>
                </div>

                <!-- PESTAÑA 1: GARANTÍAS EMITIDAS CON SEMÁFORO -->
                <div id="panelGarantiasEmitidas" style="display: ${this.pestanaActiva === "emitidas" ? "block" : "none"}; margin-top: 20px;">
                    <div class="dashboard-card" style="border-top: 4px solid #104E2E;">
                        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:12px; margin-bottom:14px;">
                            <div>
                                <h3 style="margin:0; color:#104E2E;">🚦 Garantías Emitidas por Estado</h3>
                                <p style="margin:4px 0 0 0; font-size:13px; color:#64748b;">
                                    <span style="color:#166534; font-weight:bold;">● Verde:</span> Vigente &nbsp;|&nbsp;
                                    <span style="color:#854d0e; font-weight:bold;">● Amarillo:</span> Faltan 15 días o menos para vencer &nbsp;|&nbsp;
                                    <span style="color:#b91c1c; font-weight:bold;">● Rojo / Gris:</span> Vencida / Expirada
                                </p>
                            </div>
                            <div style="display:flex; gap:6px; flex-wrap:wrap;">
                                <button type="button" class="btn-filtro-garantia" data-filtro="todas" style="padding:6px 10px; border-radius:4px; border:1px solid #cbd5e1; background:${this.filtroEstado === "todas" ? "#1e293b" : "white"}; color:${this.filtroEstado === "todas" ? "white" : "#334155"}; cursor:pointer; font-size:12px; font-weight:bold;">Todas</button>
                                <button type="button" class="btn-filtro-garantia" data-filtro="vigente" style="padding:6px 10px; border-radius:4px; border:1px solid #86efac; background:${this.filtroEstado === "vigente" ? "#16a34a" : "#f0fdf4"}; color:${this.filtroEstado === "vigente" ? "white" : "#166534"}; cursor:pointer; font-size:12px; font-weight:bold;">🟢 Vigentes</button>
                                <button type="button" class="btn-filtro-garantia" data-filtro="proxima" style="padding:6px 10px; border-radius:4px; border:1px solid #fde047; background:${this.filtroEstado === "proxima" ? "#ca8a04" : "#fef9c3"}; color:${this.filtroEstado === "proxima" ? "white" : "#854d0e"}; cursor:pointer; font-size:12px; font-weight:bold;">🟡 Por vencer (≤15d)</button>
                                <button type="button" class="btn-filtro-garantia" data-filtro="vencida" style="padding:6px 10px; border-radius:4px; border:1px solid #fca5a5; background:${this.filtroEstado === "vencida" ? "#dc2626" : "#fef2f2"}; color:${this.filtroEstado === "vencida" ? "white" : "#991b1b"}; cursor:pointer; font-size:12px; font-weight:bold;">🔴 Vencidas</button>
                            </div>
                        </div>

                        <div style="overflow-x: auto;">
                            <table style="width:100%; border-collapse: collapse; text-align: left;">
                                <thead>
                                    <tr style="border-bottom: 2px solid #e5e7eb; background:#f9fafb;">
                                        <th style="padding:10px;">Estado</th>
                                        <th style="padding:10px;">Cliente</th>
                                        <th style="padding:10px;">N° Presupuesto</th>
                                        <th style="padding:10px;">Cobertura</th>
                                        <th style="padding:10px;">Vencimiento</th>
                                        <th style="padding:10px; text-align:right;">Acción</th>
                                    </tr>
                                </thead>
                                <tbody id="lista-garantias-emitidas">
                                    ${this.renderFilasEmitidas()}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>

                <!-- PESTAÑA 2: EMITIR GARANTÍA Y PLANTILLAS -->
                <div id="panelGestionGarantias" style="display: ${this.pestanaActiva === "gestion" ? "block" : "none"}; margin-top: 20px;">
                    <div class="dashboard-card" style="border-left: 4px solid #104E2E;">
                        <h3 style="margin-bottom: 12px; color: #104E2E;">📌 Emitir Garantía a Cliente / Presupuesto</h3>
                        <form id="form-emitir-garantia" style="display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 12px; align-items: end;">
                            <div>
                                <label style="display:block; margin-bottom:5px; font-weight:bold;">Cliente:</label>
                                <select id="emision-cliente-select" style="width:100%; padding:8px; border:1px solid #ccc; border-radius:4px; margin-bottom:6px;">
                                    <option value="">Seleccionar cliente...</option>
                                    ${opcionesClientes}
                                </select>
                                <input type="text" id="emision-cliente" placeholder="O escribí el nombre del cliente" style="width:100%; padding:7px; border:1px solid #cbd5e1; border-radius:4px;" required>
                            </div>

                            <div>
                                <label style="display:block; margin-bottom:5px; font-weight:bold;">N° de Presupuesto:</label>
                                <select id="emision-presupuesto-select" style="width:100%; padding:8px; border:1px solid #ccc; border-radius:4px; margin-bottom:6px;">
                                    <option value="">Seleccionar presupuesto...</option>
                                    ${opcionesPresupuestos}
                                </select>
                                <input type="text" id="emision-presupuesto" placeholder="Ej: T-261201" style="width:100%; padding:7px; border:1px solid #cbd5e1; border-radius:4px;" required>
                            </div>

                            <div>
                                <label style="display:block; margin-bottom:5px; font-weight:bold;">Plantilla / Cobertura:</label>
                                <select id="emision-plantilla" style="width:100%; padding:8px; border:1px solid #ccc; border-radius:4px; margin-bottom:6px;">
                                    <option value="">Garantía estándar (165 días)</option>
                                    ${opcionesPlantillas}
                                </select>
                                <input type="text" id="emision-titulo" placeholder="Ej: Garantía de trabajo" value="Garantía de Obra" style="width:100%; padding:7px; border:1px solid #cbd5e1; border-radius:4px;">
                            </div>

                            <div>
                                <label style="display:block; margin-bottom:5px; font-weight:bold;">Emisión y Vencimiento:</label>
                                <input type="date" id="emision-fecha" value="${hoyISO}" style="width:100%; padding:7px; border:1px solid #cbd5e1; border-radius:4px; margin-bottom:6px;" required>
                                <input type="date" id="emision-vencimiento" value="${vencDefault}" style="width:100%; padding:7px; border:1px solid #104E2E; border-radius:4px; font-weight:bold;" required>
                            </div>

                            <div>
                                <button type="submit" style="width:100%; background:#104E2E; color:white; border:none; padding:10px 14px; border-radius:4px; cursor:pointer; font-weight:bold;">
                                    💾 Guardar Garantía Emitida
                                </button>
                            </div>
                        </form>
                    </div>

                    <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 20px; margin-top: 20px;">
                        <div class="dashboard-card" style="height: fit-content;">
                            <h3 id="form-titulo" style="margin-bottom: 15px; color: #104E2E;">📜 Nueva Plantilla</h3>
                            <form id="form-garantia" style="display: flex; flex-direction: column; gap: 12px;">
                                <input type="hidden" id="garantia-id">
                                
                                <div>
                                    <label style="display:block; margin-bottom:5px; font-weight:bold;">Título:</label>
                                    <input type="text" id="garantia-titulo" style="width:100%; padding:8px; border:1px solid #ccc; border-radius:4px;" placeholder="Ej: Garantía de Compresor R600a" required>
                                </div>

                                <div>
                                    <label style="display:block; margin-bottom:5px; font-weight:bold;">Especialidad / Rubro:</label>
                                    <select id="garantia-especialidad" style="width:100%; padding:8px; border:1px solid #ccc; border-radius:4px;" required>
                                        <option value="">Seleccioná un rubro...</option>
                                        <option value="Refrigeración">Refrigeración</option>
                                        <option value="Electricidad">Electricidad</option>
                                        <option value="Construcción Seco">Construcción Seco</option>
                                        <option value="Albañilería">Albañilería</option>
                                    </select>
                                </div>

                                <div>
                                    <label style="display:block; margin-bottom:5px; font-weight:bold;">Duración:</label>
                                    <input type="text" id="garantia-duracion" style="width:100%; padding:8px; border:1px solid #ccc; border-radius:4px;" placeholder="Ej: 6 meses / 165 días / 1 año" required>
                                </div>

                                <div>
                                    <label style="display:block; margin-bottom:5px; font-weight:bold;">Texto Completo de la Garantía:</label>
                                    <textarea id="garantia-texto" rows="5" style="width:100%; padding:8px; border:1px solid #ccc; border-radius:4px; font-family:sans-serif;" placeholder="Detallá los términos de cobertura técnica..." required></textarea>
                                </div>

                                <div style="display:flex; gap:10px;">
                                    <button type="submit" class="menu-item" style="background:#104E2E; color:white; border:none; padding:10px; border-radius:4px; cursor:pointer; flex:1; justify-content:center;">Guardar Plantilla</button>
                                    <button type="button" id="btn-cancelar" style="background:#6b7280; color:white; border:none; padding:10px; border-radius:4px; cursor:pointer; display:none;">X</button>
                                </div>
                            </form>
                        </div>

                        <div class="dashboard-card">
                            <h3 style="margin-bottom: 15px;">📋 Plantillas Guardadas</h3>
                            <div style="overflow-x: auto;">
                                <table style="width:100%; border-collapse: collapse; text-align: left;">
                                    <thead>
                                        <tr style="border-bottom: 2px solid #e5e7eb; background:#f9fafb;">
                                            <th style="padding:10px;">Título</th>
                                            <th style="padding:10px;">Rubro</th>
                                            <th style="padding:10px;">Tiempo</th>
                                            <th style="padding:10px; text-align:right;">Acciones</th>
                                        </tr>
                                    </thead>
                                    <tbody id="lista-garantias">
                                        ${this.renderFilas()}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        `;
    },

    renderFilasEmitidas() {
        if (!this.emitidas || this.emitidas.length === 0) {
            return `<tr><td colspan="6" style="padding:16px; text-align:center; color:#6b7280;">Todavía no hay garantías emitidas guardadas.</td></tr>`;
        }

        const filtradas = this.emitidas.filter(item => {
            if (this.filtroEstado === "todas") return true;
            const info = evaluarEstadoGarantia(item.vencimiento);
            return info.estado === this.filtroEstado;
        });

        if (filtradas.length === 0) {
            return `<tr><td colspan="6" style="padding:16px; text-align:center; color:#6b7280;">No hay garantías en este filtro de color.</td></tr>`;
        }

        return filtradas.map(item => {
            const info = evaluarEstadoGarantia(item.vencimiento);
            const vencFmt = item.vencimiento ? item.vencimiento.split("-").reverse().join("/") : "-";
            return `
                <tr style="border-bottom: 1px solid ${info.colorBorde}; background:${info.colorFondo}; color:${info.colorTexto};">
                    <td style="padding:10px;">
                        <span style="background:${info.badgeBg}; color:white; padding:3px 8px; border-radius:10px; font-size:11px; font-weight:bold; white-space:nowrap;">
                            ${info.etiqueta}
                        </span>
                    </td>
                    <td style="padding:10px;"><b>${item.cliente || "-"}</b></td>
                    <td style="padding:10px;">${item.presupuesto || "-"}</td>
                    <td style="padding:10px;">${item.titulo || "Garantía"}</td>
                    <td style="padding:10px;"><b>${vencFmt}</b></td>
                    <td style="padding:10px; text-align:right;">
                        <button class="btn-eliminar-emitida" data-id="${item.id}" style="border:none; background:none; cursor:pointer;">🗑️</button>
                    </td>
                </tr>
            `;
        }).join("");
    },

    renderFilas() {
        if (this.datos.length === 0) {
            return `<tr><td colspan="4" style="padding:20px; text-align:center; color:#6b7280;">No hay plantillas de garantía creadas.</td></tr>`;
        }

        return this.datos.map(g => {
            let colorBadge = "#6b7280";
            if (g.especialidad === "Refrigeración") colorBadge = "#0284c7";
            if (g.especialidad === "Electricidad") colorBadge = "#d97706";
            if (g.especialidad === "Construcción Seco") colorBadge = "#16a34a";
            if (g.especialidad === "Albañilería") colorBadge = "#7c3aed";

            return `
                <tr style="border-bottom: 1px solid #e5e7eb;">
                    <td style="padding:10px;"><b>${g.titulo}</b></td>
                    <td style="padding:10px;"><span style="background:${colorBadge}; color:white; padding:2px 6px; border-radius:4px; font-size:11px;">${g.especialidad}</span></td>
                    <td style="padding:10px;">${g.duracion}</td>
                    <td style="padding:10px; text-align:right;">
                        <button class="btn-editar" data-id="${g.id}" style="border:none; background:none; cursor:pointer; margin-right:5px;">✏️</button>
                        <button class="btn-eliminar" data-id="${g.id}" style="border:none; background:none; cursor:pointer;">🗑️</button>
                    </td>
                </tr>
            `;
        }).join("");
    },

    eventos() {
        const btnTabEmitidas = document.getElementById("btnTabEmitidas");
        const btnTabGestion = document.getElementById("btnTabGestion");

        if (btnTabEmitidas) {
            btnTabEmitidas.onclick = () => {
                this.pestanaActiva = "emitidas";
                this.render();
                this.eventos();
            };
        }

        if (btnTabGestion) {
            btnTabGestion.onclick = () => {
                this.pestanaActiva = "gestion";
                this.render();
                this.eventos();
            };
        }

        document.querySelectorAll(".btn-filtro-garantia").forEach(btn => {
            btn.onclick = () => {
                this.filtroEstado = btn.dataset.filtro || "todas";
                this.render();
                this.eventos();
            };
        });

        const selCli = document.getElementById("emision-cliente-select");
        const inpCli = document.getElementById("emision-cliente");
        const selPres = document.getElementById("emision-presupuesto-select");
        const inpPres = document.getElementById("emision-presupuesto");
        const selPlant = document.getElementById("emision-plantilla");
        const inpTit = document.getElementById("emision-titulo");
        const inpFec = document.getElementById("emision-fecha");
        const inpVenc = document.getElementById("emision-vencimiento");
        const formEmitir = document.getElementById("form-emitir-garantia");

        const actualizarVencimientoSugerido = () => {
            const opt = selPlant?.selectedOptions?.[0];
            const durStr = opt ? (opt.dataset.duracion || "165 días") : "165 días";
            if (inpFec && inpVenc) {
                inpVenc.value = calcularFechaVencimientoISO(inpFec.value, durStr);
            }
        };

        if (selCli && inpCli) {
            selCli.onchange = () => {
                const nom = selCli.selectedOptions?.[0]?.dataset?.nombre || "";
                if (nom) inpCli.value = nom;
            };
        }

        if (selPres && inpPres) {
            selPres.onchange = () => {
                if (selPres.value) {
                    inpPres.value = selPres.value;
                    const cliPres = selPres.selectedOptions?.[0]?.dataset?.cliente || "";
                    if (cliPres && inpCli && !inpCli.value.trim()) {
                        inpCli.value = cliPres;
                    }
                }
            };
        }

        if (selPlant) {
            selPlant.onchange = () => {
                const opt = selPlant.selectedOptions?.[0];
                if (opt && opt.value && inpTit) {
                    inpTit.value = opt.dataset.titulo || inpTit.value;
                }
                actualizarVencimientoSugerido();
            };
        }

        if (inpFec) {
            inpFec.onchange = actualizarVencimientoSugerido;
        }

        if (formEmitir) {
            formEmitir.onsubmit = (e) => {
                e.preventDefault();
                const cliente = inpCli?.value.trim() || "";
                const presupuesto = inpPres?.value.trim() || "";
                const titulo = inpTit?.value.trim() || "Garantía de Obra";
                const fechaEmision = inpFec?.value || new Date().toISOString().split("T")[0];
                const vencimiento = inpVenc?.value || fechaEmision;

                if (!cliente || !presupuesto) {
                    alert("Completá el nombre del cliente y el número de presupuesto.");
                    return;
                }

                this.emitidas = guardarEmitida({
                    id: Date.now(),
                    cliente,
                    presupuesto,
                    titulo,
                    fechaEmision,
                    vencimiento
                });

                this.pestanaActiva = "emitidas";
                this.render();
                this.eventos();
                alert("✅ Garantía guardada en Garantías Emitidas.");
            };
        }

        const listaEmitidas = document.getElementById("lista-garantias-emitidas");
        if (listaEmitidas) {
            listaEmitidas.onclick = (e) => {
                const btnDel = e.target.closest(".btn-eliminar-emitida");
                if (btnDel) {
                    this.emitidas = eliminarEmitida(btnDel.dataset.id);
                    this.render();
                    this.eventos();
                }
            };
        }

        const form = document.getElementById("form-garantia");
        if (!form) return;

        form.onsubmit = async (e) => {
            e.preventDefault();
            
            const idInput = document.getElementById("garantia-id").value;
            const titulo = document.getElementById("garantia-titulo").value.trim();
            const especialidad = document.getElementById("garantia-especialidad").value;
            const duracion = document.getElementById("garantia-duracion").value.trim();
            const textoGarantia = document.getElementById("garantia-texto").value.trim();

            const nuevaGarantia = { titulo, especialidad, duracion, textoGarantia };
            
            if (idInput) {
                nuevaGarantia.id = Number(idInput);
            }

            await save("garantias", nuevaGarantia);
            await this.cargarGarantias();
            this.render();
            this.eventos();
        };

        document.getElementById("lista-garantias").onclick = async (e) => {
            const btnEditar = e.target.closest(".btn-editar");
            const btnEliminar = e.target.closest(".btn-eliminar");

            if (btnEditar) {
                const id = btnEditar.dataset.id;
                const g = this.datos.find(item => item.id == id);
                if (g) {
                    document.getElementById("garantia-id").value = g.id;
                    document.getElementById("garantia-titulo").value = g.titulo;
                    document.getElementById("garantia-especialidad").value = g.especialidad;
                    document.getElementById("garantia-duracion").value = g.duracion;
                    document.getElementById("garantia-texto").value = g.textoGarantia;
                    document.getElementById("form-titulo").innerText = "✏️ Editar Plantilla";
                    document.getElementById("btn-cancelar").style.display = "block";
                }
            }

            if (btnEliminar) {
                if (confirm("¿Borrar esta plantilla de garantía?")) {
                    const idABorrar = Number(btnEliminar.dataset.id);
                    await remove("garantias", idABorrar);
                    await this.cargarGarantias();
                    this.render();
                    this.eventos();
                }
            }
        };

        document.getElementById("btn-cancelar").onclick = () => {
            form.reset();
            document.getElementById("garantia-id").value = "";
            document.getElementById("form-titulo").innerText = "📜 Nueva Plantilla";
            document.getElementById("btn-cancelar").style.display = "none";
        };
    }
};

export default garantias;

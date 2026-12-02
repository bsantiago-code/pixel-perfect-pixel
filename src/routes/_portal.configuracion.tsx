import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Edit2, Plus, X, Mail } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth";
import { api } from "@/lib/api";
import {
  CONFIG_DEFAULTS,
  lista,
  useApiMutation,
  useCatalogos,
  useAlmacenamiento,
  useConfig,
  useCorreos,
  useLogs,
  useRoles,
  useUsuarios,
  type Config,
} from "@/lib/queries";
import { DIAS_ALERTA } from "@/lib/alertas";
import { CONCEPTOS_CONTABLES, CUENTAS_FIJAS, claveCuentaConcepto } from "@/lib/sap";
import { showErrorDialog } from "@/components/ErrorDialog";
import { Paginacion, usePaginacion } from "@/components/portal/Paginacion";
import type { Sociedad, Role, CorreoSimulado } from "@/lib/store";
import { Switch } from "@/components/ui/switch";
import { DateField, Modal } from "./_portal.solicitar";

// Normaliza el nombre capturado a un identificador consistente con el resto
// de los roles (snake_case, sin acentos) — se usa como comparación en varias
// partes de la app (p. ej. permisos de administrador).
const COMBINING_MARKS = new RegExp("[\\u0300-\\u036f]", "g");

function slugifyRole(s: string): string {
  return s
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(COMBINING_MARKS, "")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

export const Route = createFileRoute("/_portal/configuracion")({
  head: () => ({ meta: [{ title: "Configuración — CKL" }] }),
  component: Configuracion,
});

const ESTADO_CORREO: Record<string, string> = {
  simulado: "Simulado (sin servidor SMTP)",
  omitido: "Omitido (correos desactivados)",
  pendiente: "Enviando…",
  enviado: "Enviado",
  error: "Error al enviar",
};

// Lista editable de palabras (chips): se agregan con Enter o el botón y se quitan con la X.
function ListaPalabras({
  titulo,
  palabras,
  onChange,
}: {
  titulo: string;
  palabras: string[];
  onChange: (v: string[]) => void;
}) {
  const [nueva, setNueva] = useState("");
  const agregar = () => {
    const t = nueva.trim();
    if (!t) return;
    if (palabras.some((p) => p.toLowerCase() === t.toLowerCase())) {
      setNueva("");
      return showErrorDialog(`"${t}" ya está en la lista de ${titulo.toLowerCase()}.`);
    }
    onChange([...palabras, t]);
    setNueva("");
  };
  return (
    <div>
      <label className="ckl-label">{titulo} ({palabras.length})</label>
      <div className="flex gap-2">
        <input
          className="ckl-input"
          value={nueva}
          placeholder="Agregar palabra"
          onChange={(e) => setNueva(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              agregar();
            }
          }}
        />
        <button type="button" onClick={agregar} className="ckl-btn-outline" aria-label={`Agregar a ${titulo}`}>
          <Plus size={14} />
        </button>
      </div>
      <div className="mt-2 flex max-h-40 flex-wrap gap-1.5 overflow-y-auto">
        {palabras.map((p) => (
          <span key={p} className="inline-flex items-center gap-1 rounded-full border bg-secondary px-2 py-0.5 text-xs">
            {p}
            <button
              type="button"
              onClick={() => onChange(palabras.filter((x) => x !== p))}
              aria-label={`Quitar ${p}`}
              className="text-muted-foreground hover:text-foreground"
            >
              <X size={12} />
            </button>
          </span>
        ))}
        {palabras.length === 0 && <span className="text-xs text-muted-foreground">Sin palabras.</span>}
      </div>
    </div>
  );
}

// Vista de apoyo (solo lectura): correos informativos "enviados" (simulados, aún sin
// servidor de correo) y bitácora de eventos. Con la base de datos conectada, los logs
// se guardan en una tabla `logs`.
function BitacoraNotificaciones() {
  const correos = lista(useCorreos().data);
  // Los últimos 500 eventos (el servidor acepta hasta 1000), paginados en la tabla.
  const logs = lista(useLogs({ limit: 500 }).data);
  const users = lista(useUsuarios().data);
  const [correo, setCorreo] = useState<CorreoSimulado | null>(null);
  const nombre = (id: string | null) => users.find((u) => u.id === id)?.nombre ?? "—";
  const fh = (iso: string) => new Date(iso).toLocaleString("es-MX", { dateStyle: "short", timeStyle: "short" });
  const ultimosLogs = [...logs].sort((a, b) => b.fecha.localeCompare(a.fecha));
  const { visibles: paginaCorreos, paginacion: pagCorreos } = usePaginacion(correos);
  const { visibles: paginaLogs, paginacion: pagLogs } = usePaginacion(ultimosLogs);

  return (
    <div className="ckl-card p-5">
      <h3 className="text-base font-semibold">Bitácora de notificaciones</h3>
      <p className="mt-1 text-xs text-muted-foreground">
        Correos informativos a Compras por montos manuales de hotel (simulados: aún no hay servidor de
        correo) y eventos registrados.
      </p>

      <div className="mt-4 text-sm font-semibold">Correos ({correos.length})</div>
      <div className="mt-2 overflow-x-auto rounded-lg border">
        <table className="w-full text-xs">
          <thead className="bg-secondary text-left text-muted-foreground">
            <tr>
              <th className="p-2">Fecha</th>
              <th className="p-2">Para</th>
              <th className="p-2">Asunto</th>
              <th className="p-2">Estado</th>
            </tr>
          </thead>
          <tbody>
            {paginaCorreos.map((c) => (
              <tr
                key={c.id}
                className="cursor-pointer border-t hover:bg-secondary/50"
                onClick={() => setCorreo(c)}
              >
                <td className="whitespace-nowrap p-2">{fh(c.fecha)}</td>
                <td className="p-2">{c.para}</td>
                <td className="p-2">{c.asunto}</td>
                <td className="p-2">{ESTADO_CORREO[c.estado] ?? c.estado}</td>
              </tr>
            ))}
            {correos.length === 0 && (
              <tr>
                <td colSpan={4} className="p-4 text-center text-muted-foreground">
                  Sin correos.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <Paginacion {...pagCorreos} />

      <div className="mt-5 text-sm font-semibold">Logs (últimos {ultimosLogs.length})</div>
      <div className="mt-2 overflow-x-auto rounded-lg border">
        <table className="w-full text-xs">
          <thead className="bg-secondary text-left text-muted-foreground">
            <tr>
              <th className="p-2">Fecha</th>
              <th className="p-2">Tipo</th>
              <th className="p-2">Usuario</th>
              <th className="p-2">Detalle</th>
            </tr>
          </thead>
          <tbody>
            {paginaLogs.map((l) => (
              <tr key={l.id} className="border-t align-top">
                <td className="whitespace-nowrap p-2">{fh(l.fecha)}</td>
                <td className="p-2 font-mono">{l.tipo}</td>
                <td className="p-2">{nombre(l.usuario_id)}</td>
                <td className="max-w-[360px] break-words p-2 text-muted-foreground">
                  {JSON.stringify(l.detalle)}
                </td>
              </tr>
            ))}
            {ultimosLogs.length === 0 && (
              <tr>
                <td colSpan={4} className="p-4 text-center text-muted-foreground">
                  Sin eventos.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <Paginacion {...pagLogs} />

      {correo && (
        <Modal onClose={() => setCorreo(null)}>
          <h3 className="pr-6 text-base font-semibold">{correo.asunto}</h3>
          <div className="mt-1 text-xs text-muted-foreground">
            {correo.remitente ? `De: ${correo.remitente} · ` : ""}Para: {correo.para} · {fh(correo.fecha)} ·{" "}
            {ESTADO_CORREO[correo.estado] ?? correo.estado}
          </div>
          {correo.estado === "error" && correo.detalle_error && (
            <div className="mt-2 rounded-md border border-red-200 bg-red-50 p-2 text-xs text-red-700">
              {correo.detalle_error}
            </div>
          )}
          <pre className="mt-3 whitespace-pre-wrap rounded-md bg-secondary p-3 text-xs">{correo.cuerpo}</pre>
        </Modal>
      )}
    </div>
  );
}

function Configuracion() {
  const { hasPerm, role } = useAuth();
  const { data: config } = useConfig();
  const { data: almacenamiento } = useAlmacenamiento();
  // Escribe, lee y elimina un archivo de prueba en el almacén externo (Google Drive / carpeta).
  const probarAlmacen = useApiMutation(() => api.post<{ ok: boolean; detalle: string }>("/almacenamiento/probar"), {
    onSuccess: (r) => toast.success(r.detalle),
  });
  const sociedades = lista(useCatalogos().data?.sociedades);
  const roles = lista(useRoles().data);
  const users = lista(useUsuarios().data);
  const [draft, setDraft] = useState<Config>({ ...CONFIG_DEFAULTS, smtp_password: "" });
  const [edit, setEdit] = useState<Sociedad | null>(null);
  const [editRole, setEditRole] = useState<{ nombre: string; copyFrom: number } | null>(null);
  useEffect(() => {
    if (config) setDraft({ ...CONFIG_DEFAULTS, smtp_password: "", ...config });
  }, [config]);

  const guardarCfg = useApiMutation((c: Config) => api.put("/config", { ...c, smtp_password: c.smtp_password || undefined }), {
    onSuccess: () => toast.success("Configuración guardada."),
  });
  // Manda ya el recordatorio semanal a Tesorería (prueba); respeta el interruptor de alertas y el buzón de pruebas.
  const probarTesoreria = useApiMutation(
    () =>
      api.post<{ estado: string; para: string[]; redirigido: boolean; personas: number; total: number }>(
        "/alertas/tesoreria/probar",
      ),
    {
      onSuccess: (r) =>
        r.estado === "omitido"
          ? toast.info("Alertas apagadas: el aviso de Tesorería solo quedó registrado como “Omitido” en Correos.")
          : toast.success(
              `Alerta de Tesorería ${r.estado === "simulado" ? "registrada (sin SMTP)" : "enviada"} a ${r.para.join(", ")}${r.redirigido ? " (buzón de pruebas)" : ""}.`,
            ),
    },
  );
  // Envía un correo real con los valores del formulario (sin necesidad de guardar antes).
  const probarCorreo = useApiMutation(
    (c: Config) =>
      api.post<{ ok: boolean; para: string; remitente: string }>("/config/probar-correo", {
        smtp_servidor: c.smtp_servidor,
        smtp_puerto: c.smtp_puerto,
        smtp_usuario: c.smtp_usuario,
        smtp_password: c.smtp_password || undefined,
        smtp_cifrado: c.smtp_cifrado,
        smtp_remitente: c.smtp_remitente,
      }),
    { onSuccess: (r) => toast.success(`Correo de prueba enviado a ${r.para} como "${r.remitente}".`) },
  );
  const guardarSoc = useApiMutation(
    (s: Sociedad) => (s.id === 0 ? api.post("/sociedades", s) : api.put(`/sociedades/${s.id}`, s)),
    {
      onSuccess: () => {
        toast.success("Sociedad guardada.");
        setEdit(null);
      },
    },
  );
  const crearRol = useApiMutation(
    (v: { nombre: string; copiarDe: number }) => api.post("/roles", v),
    {
      onSuccess: (_r, v) => {
        toast.success(`Rol "${v.nombre}" creado. Ajusta sus permisos en Permisos.`);
        setEditRole(null);
      },
    },
  );
  const borrarRol = useApiMutation((id: number) => api.del(`/roles/${id}`), {
    onSuccess: () => toast.success("Rol eliminado."),
  });

  if (!hasPerm("configurar_montos")) {
    return <div className="ckl-card p-8 text-center text-sm">Sin permiso para acceder.</div>;
  }

  const saveCfg = () => guardarCfg.mutate(draft);

  const saveSoc = (s: Sociedad) => guardarSoc.mutate(s);

  const saveRole = () => {
    if (!editRole) return;
    const nombre = slugifyRole(editRole.nombre);
    if (!nombre) return showErrorDialog("Captura un nombre para el rol.");
    if (roles.some((r) => r.nombre === nombre)) return showErrorDialog("Ya existe un rol con ese nombre.");
    crearRol.mutate({ nombre, copiarDe: editRole.copyFrom });
  };

  const deleteRole = (r: Role) => {
    const enUso = users.filter((u) => u.rol_id === r.id).length;
    if (enUso > 0) {
      return showErrorDialog(
        `No se puede eliminar "${r.nombre}": ${enUso} usuario(s) lo tienen asignado.`,
      );
    }
    if (!confirm(`¿Eliminar el rol "${r.nombre}"? Esta acción no se puede deshacer.`)) return;
    borrarRol.mutate(r.id);
  };

  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <div className="ckl-card p-5">
        <h3 className="text-base font-semibold">Montos y reglas</h3>
        <div className="mt-4 space-y-3">
          <div><label className="ckl-label">Monto comida diario ($)</label><input type="number" className="ckl-input" value={draft.monto_comida_diario} onChange={(e) => setDraft({ ...draft, monto_comida_diario: +e.target.value })} /></div>
          <div><label className="ckl-label">Umbral Finanzas ($)</label><input type="number" className="ckl-input" value={draft.umbral_finanzas} onChange={(e) => setDraft({ ...draft, umbral_finanzas: +e.target.value })} /></div>
          <div>
            <label className="ckl-label">Día de depósito</label>
            <select className="ckl-input" value={draft.dia_deposito} onChange={(e) => setDraft({ ...draft, dia_deposito: e.target.value })}>
              {["Lunes", "Martes", "Miércoles", "Jueves", "Viernes"].map((d) => <option key={d}>{d}</option>)}
            </select>
            <p className="mt-1 text-[11px] text-muted-foreground">Día del corte de Pagos pendientes: Finanzas deposita los hoteles de la semana siguiente.</p>
          </div>
          <div>
            <label className="ckl-label">Pagos de hotel por depósito desde</label>
            <DateField value={draft.pagos_hotel_desde} onChange={(v) => setDraft({ ...draft, pagos_hotel_desde: v })} />
            <p className="mt-1 text-[11px] text-muted-foreground">Solo los hospedajes que empiezan en esta fecha o después aparecen en Pagos pendientes (los anteriores se pagaron con tarjeta corporativa).</p>
          </div>
          <div><label className="ckl-label">Email compras</label><input className="ckl-input" value={draft.email_compras} onChange={(e) => setDraft({ ...draft, email_compras: e.target.value })} /></div>
          <div className="flex items-center justify-between gap-4 rounded-lg border p-3">
            <div>
              <div className="text-sm font-semibold">Bloquear folio por cambio de monto en hotel</div>
              <div className="text-xs text-muted-foreground">
                Si está activo, un folio con monto manual de hotel pendiente de revisión de Compras, o
                rechazado por Compras, no se puede autorizar. Desactivado: la revisión es solo
                informativa.
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={!!draft.bloquear_folio_monto_hotel}
              aria-label="Bloquear folio por cambio de monto en hotel"
              onClick={() =>
                setDraft({ ...draft, bloquear_folio_monto_hotel: !draft.bloquear_folio_monto_hotel })
              }
              className="relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors"
              style={{ background: draft.bloquear_folio_monto_hotel ? "var(--color-primary)" : "#ccc" }}
            >
              <span
                className="inline-block h-4 w-4 transform rounded-full bg-white transition-transform"
                style={{ transform: draft.bloquear_folio_monto_hotel ? "translateX(18px)" : "translateX(2px)" }}
              />
            </button>
          </div>
          <div className="flex items-center justify-between gap-4 rounded-lg border p-3">
            <div>
              <div className="text-sm font-semibold">Verificar facturas con el SAT</div>
              <div className="text-xs text-muted-foreground">
                Al subir un XML se consulta al SAT y se rechaza el CFDI cancelado o no encontrado. Si el SAT
                no responde, la factura se acepta y queda como pendiente de verificar.
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={draft.sat_validacion_activa !== false}
              aria-label="Verificar facturas con el SAT"
              onClick={() => setDraft({ ...draft, sat_validacion_activa: draft.sat_validacion_activa === false })}
              className="relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors"
              style={{ background: draft.sat_validacion_activa !== false ? "var(--color-primary)" : "#ccc" }}
            >
              <span
                className="inline-block h-4 w-4 transform rounded-full bg-white transition-transform"
                style={{ transform: draft.sat_validacion_activa !== false ? "translateX(18px)" : "translateX(2px)" }}
              />
            </button>
          </div>
          <div className="flex items-center justify-between gap-4 rounded-lg border p-3">
            <div>
              <div className="text-sm font-semibold">Bloquear autorización sin presupuesto</div>
              <div className="text-xs text-muted-foreground">
                Si está activo, no se puede autorizar un folio que exceda el disponible del presupuesto
                de su departamento (o cuyo departamento no tenga presupuesto para esa fecha).
                Desactivado: quien autoriza solo ve el aviso y queda registrado en la bitácora.
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={!!draft.bloquear_autorizacion_sin_presupuesto}
              aria-label="Bloquear autorización sin presupuesto"
              onClick={() =>
                setDraft({
                  ...draft,
                  bloquear_autorizacion_sin_presupuesto: !draft.bloquear_autorizacion_sin_presupuesto,
                })
              }
              className="relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors"
              style={{ background: draft.bloquear_autorizacion_sin_presupuesto ? "var(--color-primary)" : "#ccc" }}
            >
              <span
                className="inline-block h-4 w-4 transform rounded-full bg-white transition-transform"
                style={{
                  transform: draft.bloquear_autorizacion_sin_presupuesto ? "translateX(18px)" : "translateX(2px)",
                }}
              />
            </button>
          </div>
        </div>
        <button onClick={saveCfg} className="ckl-btn-primary mt-4">Guardar</button>
      </div>

      <div className="ckl-card p-5 lg:col-span-2">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h3 className="text-base font-semibold">Alertas del flujo de viáticos</h3>
            <p className="mt-1 text-xs text-muted-foreground">
              Correos automáticos del flujo de Solicitud (jefe inmediato → Finanzas → solicitante) y de Comprobación
              (usuario ↔ seguimiento), más el recordatorio semanal a Tesorería. Requiere también el “Envío de correos”
              y el SMTP de Parámetros de notificación.
            </p>
          </div>
          <Switch
            aria-label="Enviar alertas del flujo de viáticos"
            checked={!!draft.alertas_viaticos_activo}
            onCheckedChange={(v) => setDraft({ ...draft, alertas_viaticos_activo: v })}
          />
        </div>
        <div
          className="mt-3 rounded-md p-2 text-xs"
          style={
            draft.alertas_viaticos_activo
              ? { background: "#D8F3DC", color: "#2D6A4F" }
              : { background: "#FEF3C7", color: "#B45309" }
          }
        >
          {draft.alertas_viaticos_activo
            ? "Encendido: las alertas se envían a sus destinatarios reales (o al buzón de pruebas si lo capturas)."
            : "Apagado: no se envía ningún correo del flujo. Cada aviso solo queda registrado como “Omitido” en la lista de Correos."}
        </div>
        <div className="mt-4 grid gap-3 lg:grid-cols-2">
          <div className="lg:col-span-2">
            <label className="ckl-label" htmlFor="alertas-buzon">Buzón de pruebas (opcional)</label>
            <input
              id="alertas-buzon"
              className="ckl-input"
              type="email"
              placeholder="pruebas@cklass.net"
              value={draft.alertas_buzon_pruebas}
              onChange={(e) => setDraft({ ...draft, alertas_buzon_pruebas: e.target.value })}
            />
            <p className="mt-1 text-[11px] text-muted-foreground">
              Si lo capturas, TODAS las alertas (aunque estén encendidas) se envían solo a este buzón con el asunto
              “[PRUEBA → destinatarios reales]”. Déjalo vacío para enviar a los destinatarios reales.
            </p>
          </div>
          <div>
            <label className="ckl-label" htmlFor="alertas-fin">Finanzas (segunda autorización)</label>
            <input
              id="alertas-fin"
              className="ckl-input"
              value={draft.alertas_finanzas_destinatarios}
              onChange={(e) => setDraft({ ...draft, alertas_finanzas_destinatarios: e.target.value })}
            />
            <p className="mt-1 text-[11px] text-muted-foreground">
              Se avisa cuando el jefe autoriza y el monto requiere a Finanzas. Varios correos separados por coma.
            </p>
          </div>
          <div>
            <label className="ckl-label" htmlFor="alertas-comp">Seguimiento de comprobación</label>
            <input
              id="alertas-comp"
              className="ckl-input"
              value={draft.alertas_comprobacion_responsable}
              onChange={(e) => setDraft({ ...draft, alertas_comprobacion_responsable: e.target.value })}
            />
            <p className="mt-1 text-[11px] text-muted-foreground">
              Persona que da seguimiento: se le avisa al completarse una comprobación y al cargar un depósito sobrante.
            </p>
          </div>
          <div className="lg:col-span-2">
            <label className="ckl-label" htmlFor="alertas-tes">Tesorería (recordatorio semanal)</label>
            <input
              id="alertas-tes"
              className="ckl-input"
              value={draft.alertas_tesoreria_destinatarios}
              onChange={(e) => setDraft({ ...draft, alertas_tesoreria_destinatarios: e.target.value })}
            />
          </div>
          <div>
            <label className="ckl-label" htmlFor="alertas-dia">Día del recordatorio</label>
            <select
              id="alertas-dia"
              className="ckl-input"
              value={draft.alertas_tesoreria_dia}
              onChange={(e) => setDraft({ ...draft, alertas_tesoreria_dia: Number(e.target.value) })}
            >
              {DIAS_ALERTA.map((d, i) => (
                <option key={d} value={i}>{d}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="ckl-label" htmlFor="alertas-hora">Hora (hora de México)</label>
            <input
              id="alertas-hora"
              className="ckl-input"
              type="time"
              value={draft.alertas_tesoreria_hora}
              onChange={(e) => setDraft({ ...draft, alertas_tesoreria_hora: e.target.value })}
            />
          </div>
          <div className="lg:col-span-2">
            <label className="ckl-label" htmlFor="alertas-url">Dirección del portal (para los enlaces, opcional)</label>
            <input
              id="alertas-url"
              className="ckl-input"
              placeholder="https://viaticos.cklass.net"
              value={draft.portal_url}
              onChange={(e) => setDraft({ ...draft, portal_url: e.target.value })}
            />
          </div>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <button onClick={saveCfg} className="ckl-btn-primary">Guardar</button>
          <button
            type="button"
            className="ckl-btn-outline"
            disabled={probarTesoreria.isPending}
            onClick={() => probarTesoreria.mutate()}
          >
            Enviar alerta de Tesorería de prueba
          </button>
        </div>
        <p className="mt-2 text-[11px] text-muted-foreground">
          La prueba usa lo ya guardado (guarda antes de probar) y respeta el interruptor y el buzón de pruebas.
        </p>
      </div>

      <div className="ckl-card p-5 lg:col-span-2">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h3 className="text-base font-semibold">Contabilización a SAP</h3>
            <p className="mt-1 text-xs text-muted-foreground">
              Al compensar un viaje se envía a SAP el asiento de sus facturas: el IVA, las retenciones y los
              importes salen del XML, y la cuenta del gasto sale del concepto del viático. Si SAP no confirma, el
              viaje no se compensa. El folio viaja como texto, sin “#”.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={!!draft.sap_contabilizacion_activa}
            aria-label="Contabilizar en SAP al compensar"
            onClick={() => setDraft({ ...draft, sap_contabilizacion_activa: !draft.sap_contabilizacion_activa })}
            className="relative mt-1 inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors"
            style={{ background: draft.sap_contabilizacion_activa ? "var(--color-primary)" : "#ccc" }}
          >
            <span
              className="inline-block h-4 w-4 transform rounded-full bg-white transition-transform"
              style={{ transform: draft.sap_contabilizacion_activa ? "translateX(18px)" : "translateX(2px)" }}
            />
          </button>
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-[14rem_1fr] sm:items-end">
          <div>
            <label className="ckl-label" htmlFor="sap-modo">Modo de envío</label>
            <select
              id="sap-modo"
              className="ckl-input"
              value={draft.sap_modo}
              onChange={(e) => setDraft({ ...draft, sap_modo: e.target.value === "real" ? "real" : "simulado" })}
            >
              <option value="simulado">Simulado (pruebas)</option>
              <option value="real">Real (SAP)</option>
            </select>
          </div>
          <p className="text-xs text-muted-foreground">
            En modo simulado SAP “confirma” sin enviar nada y las cuentas vacías no bloquean. En modo real se
            exige que todas las cuentas del asiento estén capturadas y que el servidor tenga la dirección del
            servicio de SAP (SAP_URL).
          </p>
        </div>
        <div className="mt-5 text-sm font-semibold">Cuentas contables por concepto del viático</div>
        <div className="mt-2 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {CONCEPTOS_CONTABLES.map((c) => (
            <div key={c}>
              <label className="ckl-label" htmlFor={`cta-${c}`}>{c}</label>
              <input
                id={`cta-${c}`}
                className="ckl-input font-mono"
                maxLength={30}
                placeholder="Cuenta contable"
                value={draft.sap_cuentas?.[claveCuentaConcepto(c)] ?? ""}
                onChange={(e) =>
                  setDraft({ ...draft, sap_cuentas: { ...draft.sap_cuentas, [claveCuentaConcepto(c)]: e.target.value } })
                }
              />
            </div>
          ))}
        </div>
        <div className="mt-5 text-sm font-semibold">Impuestos y contrapartida</div>
        <div className="mt-2 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {CUENTAS_FIJAS.map((c) => (
            <div key={c.clave}>
              <label className="ckl-label" htmlFor={`cta-${c.clave}`}>{c.etiqueta}</label>
              <input
                id={`cta-${c.clave}`}
                className="ckl-input font-mono"
                maxLength={30}
                placeholder="Cuenta contable"
                value={draft.sap_cuentas?.[c.clave] ?? ""}
                onChange={(e) => setDraft({ ...draft, sap_cuentas: { ...draft.sap_cuentas, [c.clave]: e.target.value } })}
              />
            </div>
          ))}
        </div>
        <button onClick={saveCfg} className="ckl-btn-primary mt-4">Guardar</button>
      </div>

      <div className="ckl-card p-5 lg:col-span-2">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h3 className="text-base font-semibold">Almacenamiento de facturas</h3>
            <p className="mt-1 text-xs text-muted-foreground">
              Dónde se guardan los archivos XML y PDF de los comprobantes. Se configura con variables de
              entorno (STORAGE_DRIVER y credenciales en .env.local); ver docs/almacenamiento-google-drive.md.
            </p>
          </div>
          <button
            onClick={() => probarAlmacen.mutate(undefined)}
            disabled={probarAlmacen.isPending || almacenamiento?.driver === "db"}
            className="ckl-btn-outline shrink-0"
          >
            {probarAlmacen.isPending ? "Probando…" : "Probar almacenamiento"}
          </button>
        </div>
        {almacenamiento && (
          <div className="mt-3 grid gap-3 text-sm sm:grid-cols-3">
            <div>
              <div className="text-xs text-muted-foreground">Destino actual</div>
              <div className="font-semibold">
                {{ db: "Base de datos", local: "Carpeta del servidor", drive: "Google Drive" }[almacenamiento.driver]}
              </div>
              <div className="break-all text-xs text-muted-foreground">{almacenamiento.destino}</div>
            </div>
            <div>
              <div className="text-xs text-muted-foreground">Archivos en el almacén externo</div>
              <div className="font-semibold">{almacenamiento.archivos_en_almacen}</div>
            </div>
            <div>
              <div className="text-xs text-muted-foreground">Archivos aún en la base de datos</div>
              <div className="font-semibold">{almacenamiento.archivos_en_bd}</div>
            </div>
          </div>
        )}
        {almacenamiento?.driver === "db" && (
          <p className="mt-3 rounded-md border bg-secondary p-2 text-xs text-muted-foreground">
            Los archivos se guardan en la base de datos hasta que se configure Google Drive (o una carpeta).
          </p>
        )}
        {almacenamiento && almacenamiento.driver !== "db" && almacenamiento.archivos_en_bd > 0 && (
          <p className="mt-3 rounded-md border bg-secondary p-2 text-xs text-muted-foreground">
            Hay {almacenamiento.archivos_en_bd} archivo(s) anteriores en la base de datos. Para moverlos al almacén
            externo, un administrador del servidor corre <span className="font-mono">npm run storage:migrar</span>.
          </p>
        )}
      </div>

      <div className="ckl-card p-5 lg:col-span-2">
        <h3 className="text-base font-semibold">Productos no permitidos en facturas</h3>
        <p className="mt-1 text-xs text-muted-foreground">
          Al subir un comprobante, el XML se rechaza si algún concepto contiene estas palabras (o si
          trae IEPS o una clave SAT de alcohol, tabaco o higiene personal). La limpieza institucional
          sí se permite.
        </p>
        <div className="mt-4 grid gap-5 md:grid-cols-3">
          <ListaPalabras
            titulo="Alcohol"
            palabras={draft.palabras_prohibidas_alcohol}
            onChange={(v) => setDraft({ ...draft, palabras_prohibidas_alcohol: v })}
          />
          <ListaPalabras
            titulo="Tabaco y vapeadores"
            palabras={draft.palabras_prohibidas_tabaco}
            onChange={(v) => setDraft({ ...draft, palabras_prohibidas_tabaco: v })}
          />
          <ListaPalabras
            titulo="Higiene personal"
            palabras={draft.palabras_prohibidas_higiene}
            onChange={(v) => setDraft({ ...draft, palabras_prohibidas_higiene: v })}
          />
        </div>
        <button onClick={saveCfg} className="ckl-btn-primary mt-4">Guardar</button>
      </div>

      <div className="ckl-card p-5">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-semibold">Sociedades</h3>
          <button onClick={() => setEdit({ id: 0, nombre: "", rfc: "", regimen: "601 - Gral. Personas Morales", cp: "", UsoCFDI: "G03 - Gastos en General", sociedad_sap: "" })} className="ckl-btn-outline"><Plus size={14} /> Agregar</button>
        </div>
        <div className="mt-3 divide-y">
          {sociedades.map((s) => (
            <div key={s.id} className="flex items-center justify-between py-3">
              <div>
                <div className="text-sm font-semibold">{s.nombre}</div>
                <div className="text-xs text-muted-foreground">{s.rfc} · SAP {s.sociedad_sap}</div>
              </div>
              <button onClick={() => setEdit(s)} className="rounded p-1.5 hover:bg-secondary"><Edit2 size={14} /></button>
            </div>
          ))}
        </div>
      </div>

      <div className="ckl-card p-5 lg:col-span-2">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-semibold">Roles</h3>
          <button
            onClick={() => setEditRole({ nombre: "", copyFrom: roles[0]?.id ?? 0 })}
            className="ckl-btn-outline"
          >
            <Plus size={14} /> Agregar rol
          </button>
        </div>
        <p className="mt-1 text-xs text-muted-foreground">
          Crea un rol copiando los permisos de uno existente; después ajusta el detalle en la sección
          "Permisos".
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          {roles.map((r) => (
            <span
              key={r.id}
              className="ckl-badge inline-flex items-center gap-1.5"
              style={{ background: "#F1F3F5", color: "#333" }}
            >
              {r.nombre}
              <button
                onClick={() => deleteRole(r)}
                className="rounded-full p-0.5 hover:bg-black/10"
                title={`Eliminar rol ${r.nombre}`}
              >
                <X size={11} />
              </button>
            </span>
          ))}
        </div>
      </div>

      {role?.nombre === "administrador" && (
        <div className="ckl-card p-5 lg:col-span-2">
          <h3 className="text-base font-semibold">Automatizaciones</h3>
          <p className="mt-1 text-xs text-muted-foreground">
            Define umbrales y los canales por los que se notifica al equipo.
          </p>

          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            <div>
              <label className="ckl-label">Comprobación atrasada (días)</label>
              <input
                type="number"
                className="ckl-input"
                value={draft.dias_comprobacion_atrasada}
                onChange={(e) =>
                  setDraft({ ...draft, dias_comprobacion_atrasada: +e.target.value })
                }
              />
            </div>
            <div>
              <label className="ckl-label">Autorización pendiente (días)</label>
              <input
                type="number"
                className="ckl-input"
                value={draft.dias_autorizacion_pendiente}
                onChange={(e) =>
                  setDraft({ ...draft, dias_autorizacion_pendiente: +e.target.value })
                }
              />
            </div>
            <div>
              <label className="ckl-label">Recordatorio de viaje (días antes)</label>
              <input
                type="number"
                className="ckl-input"
                value={draft.dias_recordatorio_viaje}
                onChange={(e) => setDraft({ ...draft, dias_recordatorio_viaje: +e.target.value })}
              />
            </div>
          </div>

          <div className="mt-6 border-t pt-5">
            <div className="flex items-center justify-between gap-4">
              <div>
                <div className="text-sm font-semibold">Envío de correos</div>
                <div className="text-xs text-muted-foreground">
                  Enviar resumen de alertas a los destinatarios configurados.
                </div>
              </div>
              <Switch
                checked={draft.notif_email_activo}
                onCheckedChange={(v) => setDraft({ ...draft, notif_email_activo: v })}
              />
            </div>
            <div className="mt-3">
              <label className="ckl-label">Destinatarios (separados por coma)</label>
              <input
                className="ckl-input"
                value={draft.notif_email_destinatarios}
                onChange={(e) => setDraft({ ...draft, notif_email_destinatarios: e.target.value })}
                placeholder="alonso.perez@cklass.net, jose.alcala@cklass.net"
              />
              <p className="mt-1 text-[11px] text-muted-foreground">
                Se notificará a estos correos cuando se envíe el resumen de alertas.
              </p>
            </div>
          </div>

          <div className="mt-6 border-t pt-5">
            <div className="flex items-center justify-between gap-4">
              <div>
                <div className="text-sm font-semibold">Parámetros SMTP</div>
                <div className="text-xs text-muted-foreground">
                  Configura el servidor SMTP para el envío real de correos.
                </div>
              </div>
              <button
                onClick={() => probarCorreo.mutate(draft)}
                disabled={probarCorreo.isPending}
                className="ckl-btn-outline shrink-0"
              >
                <Mail size={14} /> {probarCorreo.isPending ? "Enviando…" : "Probar correo"}
              </button>
            </div>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <div>
                <label className="ckl-label">Servidor SMTP</label>
                <input
                  className="ckl-input"
                  value={draft.smtp_servidor}
                  onChange={(e) => setDraft({ ...draft, smtp_servidor: e.target.value })}
                  placeholder="smtp.gmail.com"
                />
              </div>
              <div>
                <label className="ckl-label">Puerto SMTP</label>
                <input
                  type="number"
                  className="ckl-input"
                  value={draft.smtp_puerto}
                  onChange={(e) => setDraft({ ...draft, smtp_puerto: +e.target.value })}
                />
              </div>
              <div>
                <label className="ckl-label">Usuario SMTP</label>
                <input
                  className="ckl-input"
                  value={draft.smtp_usuario}
                  onChange={(e) => setDraft({ ...draft, smtp_usuario: e.target.value })}
                  placeholder="smtp@cklass.com"
                />
              </div>
              <div>
                <label className="ckl-label">Contraseña SMTP</label>
                <input
                  type="password"
                  className="ckl-input"
                  value={draft.smtp_password ?? ""}
                  onChange={(e) => setDraft({ ...draft, smtp_password: e.target.value })}
                  autoComplete="new-password"
                  placeholder={draft.smtp_password_configurada ? "•••••••• (guardada)" : ""}
                />
                {draft.smtp_password_configurada && (
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    Ya hay una contraseña guardada (cifrada). Déjalo vacío para conservarla o escribe una nueva.
                  </p>
                )}
              </div>
              <div className="sm:col-span-2">
                <label className="ckl-label">Remitente (opcional)</label>
                <input
                  className="ckl-input"
                  maxLength={100}
                  value={draft.smtp_remitente}
                  onChange={(e) => setDraft({ ...draft, smtp_remitente: e.target.value })}
                  placeholder="Portal de Viáticos CKL"
                />
                <p className="mt-1 text-[11px] text-muted-foreground">
                  Nombre que verá quien reciba el correo. Si lo dejas vacío se muestra solo el correo del
                  usuario SMTP.
                </p>
              </div>
              <div className="sm:col-span-2">
                <label className="ckl-label">Tipo de cifrado</label>
                <select
                  className="ckl-input"
                  value={draft.smtp_cifrado}
                  onChange={(e) => setDraft({ ...draft, smtp_cifrado: e.target.value })}
                >
                  <option value="SSL">SSL</option>
                  <option value="TLS">TLS</option>
                </select>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  Elige SSL para conexión directa o TLS para STARTTLS.
                </p>
              </div>
            </div>
          </div>

          <div className="mt-6 space-y-4 border-t pt-5">
            <div className="flex items-center justify-between gap-4">
              <div>
                <div className="text-sm font-semibold">Notificaciones en plataforma</div>
                <div className="text-xs text-muted-foreground">
                  Mostrar avisos en el ícono de la barra superior.
                </div>
              </div>
              <Switch
                checked={draft.notif_plataforma_activo}
                onCheckedChange={(v) => setDraft({ ...draft, notif_plataforma_activo: v })}
              />
            </div>
            <div className="flex items-center justify-between gap-4">
              <div>
                <div className="text-sm font-semibold">Revisión automática</div>
                <div className="text-xs text-muted-foreground">
                  Recalcular alertas en cuanto cambian los datos.
                </div>
              </div>
              <Switch
                checked={draft.revision_automatica_activo}
                onCheckedChange={(v) => setDraft({ ...draft, revision_automatica_activo: v })}
              />
            </div>
          </div>

          <button onClick={saveCfg} className="ckl-btn-primary mt-6">Guardar automatizaciones</button>
        </div>
      )}

      {edit && (
        <Modal onClose={() => setEdit(null)}>
          <h3 className="mb-3 text-lg font-semibold">{edit.id ? "Editar" : "Nueva"} sociedad</h3>
          <div className="grid grid-cols-2 gap-3">
            {(["nombre", "rfc", "regimen", "cp", "UsoCFDI", "sociedad_sap"] as const).map((k) => (
              <div key={k} className={k === "nombre" || k === "regimen" ? "col-span-2" : ""}>
                <label className="ckl-label">{k}</label>
                <input className="ckl-input" value={(edit as any)[k]} onChange={(e) => setEdit({ ...edit, [k]: e.target.value })} />
              </div>
            ))}
          </div>
          <div className="mt-5 flex justify-end gap-2">
            <button onClick={() => setEdit(null)} className="ckl-btn-ghost">Cancelar</button>
            <button onClick={() => saveSoc(edit)} className="ckl-btn-primary">Guardar</button>
          </div>
        </Modal>
      )}

      <BitacoraNotificaciones />

      {editRole && (
        <Modal onClose={() => setEditRole(null)}>
          <h3 className="mb-3 text-lg font-semibold">Nuevo rol</h3>
          <div className="space-y-3">
            <div>
              <label className="ckl-label">Nombre del rol</label>
              <input
                className="ckl-input"
                value={editRole.nombre}
                onChange={(e) => setEditRole({ ...editRole, nombre: e.target.value })}
                placeholder="Ej. Compras Corporativas"
              />
            </div>
            <div>
              <label className="ckl-label">Copiar permisos de</label>
              <select
                className="ckl-input"
                value={editRole.copyFrom}
                onChange={(e) => setEditRole({ ...editRole, copyFrom: +e.target.value })}
              >
                {roles.map((r) => <option key={r.id} value={r.id}>{r.nombre}</option>)}
              </select>
            </div>
          </div>
          <div className="mt-5 flex justify-end gap-2">
            <button onClick={() => setEditRole(null)} className="ckl-btn-ghost">Cancelar</button>
            <button onClick={saveRole} className="ckl-btn-primary">Guardar</button>
          </div>
        </Modal>
      )}
    </div>
  );
}

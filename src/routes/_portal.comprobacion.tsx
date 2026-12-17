import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import {
  Upload,
  Paperclip,
  Scale,
  Trash2,
  Eye,
  Download,
  Search,
  ChevronDown,
  CheckCircle2,
  RefreshCw,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth";
import { showErrorDialog } from "@/components/ErrorDialog";
import { Paginacion, Paginado, usePaginacion } from "@/components/portal/Paginacion";
import { CompensarViajeDialog, ResumenCompensado } from "@/components/portal/CompensarViajeDialog";
import { api } from "@/lib/api";
import {
  lista,
  useApiMutation,
  useComprobantes,
  useDepositos,
  useFacturas,
  useCompensaciones,
  useResumenCompensacion,
  useSolicitudes,
  useUsuarios,
} from "@/lib/queries";
import {
  fmtMoney,
  avanceComprobacion,
  avanceValidacion,
  agruparFacturas,
  conceptoRequierePar,
  type Deposito,
  type Factura,
  type Solicitud,
  type ComprobanteGasto,
} from "@/lib/store";
import {
  SubirComprobanteDialog,
  type ArchivosComprobante,
} from "@/components/portal/SubirComprobanteDialog";

export const Route = createFileRoute("/_portal/comprobacion")({
  // solicitudId: folio a dejar seleccionado al llegar (p. ej. desde "Comprobar gastos" en Estatus).
  validateSearch: (search: Record<string, unknown>): { solicitudId?: string } => {
    const solicitudId = typeof search.solicitudId === "string" ? search.solicitudId : undefined;
    return solicitudId ? { solicitudId } : {};
  },
  head: () => ({ meta: [{ title: "Comprobación — CKL" }] }),
  component: Comprobacion,
});

// El servidor sirve el archivo con su Content-Type: se abre en pestaña nueva.
function verFactura(f: Factura) {
  if (f.url) window.open(f.url, "_blank");
}

function descargarFactura(f: Factura) {
  if (!f.url) return;
  const a = document.createElement("a");
  a.href = f.url;
  a.download = f.archivo;
  a.click();
}

const RENGLON_BG: Record<string, string> = {
  comprobado: "#D8F3DC",
  parcialmente_comprobado: "#DBEAFE",
  pendiente: "#FEF3C7",
  no_aplica: "#F1F3F5",
};
const RENGLON_FG: Record<string, string> = {
  comprobado: "#2D6A4F",
  parcialmente_comprobado: "#1D4ED8",
  pendiente: "#B45309",
  no_aplica: "#666",
};

function Comprobacion() {
  const { user, role, hasPerm } = useAuth();
  // Compras Corporativas (validar_comprobacion, sin comprobar) revisa folios ya
  // comprobados: no sube ni elimina facturas, solo marca Validado y deja Notas.
  const puedeComprobar = hasPerm("comprobar");
  const validador = hasPerm("validar_comprobacion");
  const soloValidador = validador && !puedeComprobar;
  // Gestor de vuelos solo debe ver/comprobar el concepto "Avión" de cada
  // folio — el resto (Hotel, Transporte foráneo terrestre, Transporte local,
  // Comida, Vales) y las secciones de No deducibles/Depósito sobrante no le
  // corresponden.
  const soloAvion = role?.nombre === "gestor_vuelos";
  const { data: solicitudesData, isLoading: cargandoSol } = useSolicitudes(false);
  const solicitudes = lista(solicitudesData);
  const { data: usersData } = useUsuarios();
  const users = lista(usersData);
  const { data: comprobantesData } = useComprobantes(false);
  const comprobantes = lista(comprobantesData);
  // Fichas de depósito sobrante de todos los folios del alcance: suman al comprobado de cada folio.
  const depositos = lista(useDepositos(false).data);
  // El servidor ya devuelve solo los folios del alcance del rol (sin ventana de fechas).
  // El validador solo ve folios comprobados por completo (los que ya puede revisar).
  const cerradas = useMemo(
    () =>
      solicitudes
        .filter((s) => s.estatus === "Cerrado")
        .filter((s) => !soloValidador || avanceComprobacion(comprobantes, s.folio, false, depositos).completo),
    [solicitudes, comprobantes, depositos, soloValidador],
  );
  const nav = useNavigate();
  const { solicitudId } = Route.useSearch();
  // Folio que se abre sin uno elegido: el primero que falta atender (por comprobar, o por validar para
  // Compras); si no hay, el primero de la lista.
  const porDefecto = (
    cerradas.find((s) =>
      soloValidador
        ? !avanceValidacion(comprobantes, s.folio).completa
        : !avanceComprobacion(comprobantes, s.folio, false, depositos).completo,
    ) ?? cerradas[0]
  )?.id ?? "";
  const [sidState, setSid] = useState<string>(() =>
    cerradas.some((c) => c.id === solicitudId) ? solicitudId! : porDefecto,
  );
  // Si el folio guardado ya no está en el alcance del usuario, cae al de por omisión.
  const sid = cerradas.some((c) => c.id === sidState) ? sidState : porDefecto;
  // Si la URL trae (o cambia a) un solicitudId válido, ese folio queda seleccionado. Depende de `cerradas` (no solo
  // de las solicitudes) porque para Compras la lista también espera a comprobantes y depósitos: si el folio de la URL
  // aún no aparece cuando llegan las solicitudes, se selecciona en cuanto la lista lo incluye.
  useEffect(() => {
    if (solicitudId && cerradas.some((c) => c.id === solicitudId)) {
      setSid(solicitudId);
    }
  }, [solicitudId, cerradas]);
  // Selección manual: actualiza el estado y refleja el folio en la URL (sin apilar historial).
  const selectFolio = (id: string) => {
    setSid(id);
    nav({ to: "/comprobacion", search: { solicitudId: id }, replace: true });
  };
  const sel = cerradas.find((s) => s.id === sid);
  const rows = useMemo(
    () =>
      comprobantes
        .filter((c) => c.solicitud_id === sel?.folio) // solicitud_id del renglón = folio
        .filter((c) => !soloAvion || c.concepto === "Avión"),
    [comprobantes, sel, soloAvion],
  );
  const { data: facturasData } = useFacturas(sid || null);
  const fs = lista(facturasData);
  const [log, setLog] = useState<string[]>([]);
  // Viaje compensado: sus comprobantes quedan congelados (sin subir, quitar ni validar).
  const { data: compensacionesData } = useCompensaciones();
  const compensacion = lista(compensacionesData).find((c) => c.solicitud_id === sel?.folio);
  const compensado = !!compensacion;
  const [compensando, setCompensando] = useState(false);
  // Saldo a favor del empleado = lo facturado por encima de lo solicitado (gasto excedente). Lo calcula el
  // servidor con la misma regla que "Compensar viaje"; aquí solo se suman los conceptos visibles en la tabla
  // (el gestor de vuelos solo ve Avión). Ya compensado, se muestra la cifra que quedó registrada.
  const { data: resumenData } = useResumenCompensacion(sid || null);
  const saldoAFavor = useMemo(() => {
    if (compensacion) return compensacion.monto_excedente;
    const visibles = new Set(rows.map((r) => r.concepto));
    const total = (resumenData?.resumen.conceptos ?? [])
      .filter((c) => visibles.has(c.concepto))
      .reduce((a, c) => a + c.excedente, 0);
    return Math.round(total * 100) / 100;
  }, [compensacion, resumenData, rows]);

  const addLog = (line: string) =>
    setLog((l) => [`${new Date().toTimeString().slice(0, 8)} ${line}`, ...l].slice(0, 50));

  // Un renglón se identifica por (folio, concepto): ambos van codificados en la URL (#, acentos, espacios).
  const urlRenglon = (r: { solicitud_id: string; concepto: string }) =>
    `/comprobacion/renglones/${encodeURIComponent(r.solicitud_id)}/${encodeURIComponent(r.concepto)}`;

  // El diálogo se cierra en cuanto el servidor guarda; la tabla y las facturas se recargan después.
  // (Si se intenta subir otra vez el mismo archivo antes de que llegue la recarga, el servidor lo rechaza.)
  const subirMut = useApiMutation(
    (v: { r: ComprobanteGasto; fd: FormData }) =>
      api.post<{ renglon: unknown; uuid: string; total: number; excedente: number }>(
        `${urlRenglon(v.r)}/facturas`,
        v.fd,
      ),
    { recargarEnSegundoPlano: true },
  );
  const [adjuntando, setAdjuntando] = useState<ComprobanteGasto | null>(null);

  // Procesa el comprobante de un concepto desde el diálogo "Adjuntar": para los conceptos
  // con factura exige el par XML + PDF y solo entonces suma al comprobado (el monto sale del
  // Total del XML); los vales llevan un solo archivo (foto o PDF). Si algo no valida no se
  // guarda nada. Devuelve true si se guardó (el diálogo se cierra).
  const subirComprobante = async (
    concepto: ComprobanteGasto,
    archivos: ArchivosComprobante,
  ): Promise<boolean> => {
    if (!sel) return false;
    const esVales = concepto.concepto === "Vales";
    if (esVales ? !archivos.pdf : !archivos.xml || !archivos.pdf) {
      showErrorDialog(
        esVales
          ? "Sube una foto o un PDF de los vales."
          : "Para comprobar este concepto debes subir el XML y el PDF juntos.",
      );
      return false;
    }
    for (const f of [archivos.xml, archivos.pdf]) {
      if (f && fs.some((x) => x.archivo === f.name)) {
        addLog(`✖ Archivo duplicado: ${f.name}`);
        showErrorDialog(`El archivo "${f.name}" ya fue cargado para esta solicitud.`);
        return false;
      }
    }

    // El servidor valida Emisor/RFC del receptor, lee el Total y aplica el monto.
    const fd = new FormData();
    if (!esVales && archivos.xml) fd.append("xml", archivos.xml);
    if (archivos.pdf) fd.append("pdf", archivos.pdf);
    try {
      const r = await subirMut.mutateAsync({ r: concepto, fd });
      addLog(
        esVales
          ? `✔ Comprobante de vales cargado: ${archivos.pdf!.name}`
          : `✔ XML + PDF verificados para "${concepto.concepto}". UUID: ${r.uuid} · Total ${fmtMoney(r.total)}` +
              (r.excedente > 0 ? ` · ${fmtMoney(r.excedente)} por encima de lo solicitado (gasto excedente)` : ""),
      );
      toast.success(
        r.excedente > 0
          ? `Comprobante de "${concepto.concepto}" cargado. ${fmtMoney(r.excedente)} quedan como gasto excedente: Finanzas/Compras decidirán si se reembolsa al compensar el viaje.`
          : `Comprobante de "${concepto.concepto}" cargado y verificado.`,
      );
      return true;
    } catch (e) {
      addLog(`✖ ${e instanceof Error ? e.message : "No se pudo cargar el comprobante"}`);
      return false;
    }
  };

  // ── Validación de Compras Corporativas
  const validacionMut = useApiMutation(
    (v: { r: ComprobanteGasto; body: { validado?: boolean; nota?: string }; msg: string }) =>
      api.patch(`${urlRenglon(v.r)}/validacion`, v.body),
    { onSuccess: (_r, v) => toast.success(v.msg) },
  );

  const toggleValidado = (r: ComprobanteGasto) => {
    if (r.validado) {
      validacionMut.mutate({
        r,
        body: { validado: false },
        msg: `Validación de "${r.concepto}" retirada.`,
      });
    } else {
      validacionMut.mutate({ r, body: { validado: true }, msg: `"${r.concepto}" validado.` });
    }
  };

  const guardarNota = (r: ComprobanteGasto, texto: string) => {
    const t = texto.trim();
    if ((r.nota_validacion ?? "") === t) return;
    validacionMut.mutate({ r, body: { nota: t }, msg: "Nota guardada." });
  };

  // Elimina el comprobante completo (XML + PDF); el servidor revierte el monto del renglón.
  const eliminarMut = useApiMutation(
    (g: Factura[]) => api.del(`/comprobacion/facturas/${g[0].par_id ?? g[0].id}`),
    {
      onSuccess: (_r, g) =>
        toast.success(g.length > 1 ? "Comprobante eliminado (XML y PDF)." : "Archivo eliminado."),
    },
  );
  const removeGrupo = (g: Factura[]) => eliminarMut.mutate(g);

  // Depósito sobrante: ficha bancaria + monto; suma al comprobado del folio (sin acción a SAP por ahora).
  // solicitud_id de los depósitos = folio (como el de los renglones y facturas).
  const depositosFolio = useMemo(() => depositos.filter((d) => d.solicitud_id === sel?.folio), [depositos, sel]);
  const subirDepositoMut = useApiMutation(
    (v: { solicitudId: string; fd: FormData }) =>
      api.post<Deposito>(`/comprobacion/solicitudes/${v.solicitudId}/depositos`, v.fd),
    { onSuccess: (d) => toast.success(`Depósito sobrante de ${fmtMoney(d.monto)} cargado y sumado al comprobado.`) },
  );
  const eliminarDepositoMut = useApiMutation(
    (d: Deposito) => api.del(`/comprobacion/depositos/${d.id}`),
    { onSuccess: () => toast.success("Depósito eliminado.") },
  );

  // Reverifica con el SAT un comprobante que quedó "SAT pendiente" (sin volver a subir los archivos).
  const verificarSatMut = useApiMutation(
    (g: Factura[]) =>
      api.post<{ estado: string; eliminado: boolean }>(
        `/comprobacion/facturas/${g[0].par_id ?? g[0].id}/verificar-sat`,
      ),
    {
      onSuccess: (r) => {
        if (r.estado === "Vigente") toast.success("El SAT confirmó que la factura está vigente.");
        else if (r.eliminado)
          showErrorDialog(
            r.estado === "Cancelado"
              ? "El CFDI está cancelado ante el SAT. Se quitó el comprobante; carga una factura vigente."
              : "El SAT no encontró este CFDI. Se quitó el comprobante; verifica el XML y vuelve a cargarlo.",
          );
        else toast.info("El SAT sigue sin responder. Intenta verificar de nuevo más tarde.");
      },
    },
  );
  const verificarSat = (g: Factura[]) => verificarSatMut.mutate(g);
  const satPendiente = (g: Factura[]) => g.some((f) => f.sat_estado === "Pendiente");

  if (!sel && cargandoSol)
    return (
      <div className="ckl-card p-8 text-center text-sm text-muted-foreground">Cargando…</div>
    );
  if (!sel)
    return (
      <div className="ckl-card p-8 text-center text-sm text-muted-foreground">
        {soloValidador
          ? "No hay folios comprobados por validar."
          : "No hay solicitudes cerradas para comprobar."}
      </div>
    );

  const totSol = rows.reduce((a, r) => a + r.monto_solicitado, 0);
  const totDep = soloAvion ? 0 : depositosFolio.reduce((a, d) => a + d.monto, 0);
  const totComp = Math.round((rows.reduce((a, r) => a + r.monto_comprobado, 0) + totDep) * 100) / 100;
  // Estatus global: comprobado solo cuando el total comprobado (con depósitos) iguala al total solicitado.
  const comprobado = totSol > 0 && totComp === totSol;

  // Mismo criterio que "comprobado" arriba, pero para cualquier folio del
  // listado (no solo el seleccionado) — así el selector puede pintar en
  // verde los que ya están completos.
  const avanceDe = (solicitudId: string) =>
    avanceComprobacion(comprobantes, solicitudId, soloAvion, depositos);
  const validacionDe = (solicitudId: string) => avanceValidacion(comprobantes, solicitudId);
  const validacion = validacionDe(sel.folio); // avanceValidacion recibe el FOLIO (con sid —id interno— nunca coincidía)
  const insignia = !comprobado
    ? { texto: "Pendiente de comprobar", bg: "#FEF3C7", fg: "#B45309" }
    : validacion.completa
      ? { texto: "Validado por Compras", bg: "#BBF7D0", fg: "#14532D" }
      : { texto: soloValidador ? "Por validar" : "Comprobado", bg: "#D8F3DC", fg: "#2D6A4F" };
  const duenoDe = (s: Solicitud) => users.find((u) => u.id === s.user_id)?.nombre ?? "—";
  const nombreDe = (id?: string) => users.find((u) => u.id === id)?.nombre ?? "Compras";
  // Nadie valida ni compensa su propio viaje (el servidor también lo impide).
  const esPropio = sel.user_id === user?.id;
  const puedeValidar = validador && !esPropio;
  // El gestor de vuelos solo quita o reverifica comprobantes de Avión.
  const puedeEditarGrupo = (g: Factura[]) =>
    puedeComprobar && !compensado && (!soloAvion || g.every((f) => f.concepto === "Avión"));
  // Un renglón solo se puede validar cuando ya está comprobado por completo.
  const validable = (r: ComprobanteGasto) =>
    !compensado && r.monto_solicitado > 0 && r.status_renglon === "comprobado";

  // Qué pasa con el saldo a favor: lo decide Finanzas/Compras (permiso compensar_viaje) al compensar el viaje,
  // que solo se habilita con el folio comprobado al 100 % y validado por Compras.
  const puedeDecidirSaldo =
    !compensado && !esPropio && hasPerm("compensar_viaje") && comprobado && validacion.completa;
  const estadoSaldo = () => {
    if (compensacion) {
      const texto =
        compensacion.decision === "reembolsar"
          ? `Se reembolsa ${fmtMoney(compensacion.monto_reembolso)}`
          : compensacion.decision === "no_reembolsar"
            ? "No se reembolsa"
            : "Sin saldo a favor";
      const verde = compensacion.decision === "reembolsar";
      return (
        <span
          className="ckl-badge"
          style={{ background: verde ? "#D8F3DC" : "#F1F5F9", color: verde ? "#2D6A4F" : "#475569" }}
        >
          {texto}
        </span>
      );
    }
    if (saldoAFavor <= 0) return null;
    return (
      <span className="inline-flex flex-wrap items-center gap-2">
        <span className="ckl-badge" style={{ background: "#FEF3C7", color: "#B45309" }}>
          Pendiente de decisión de Finanzas
        </span>
        {puedeDecidirSaldo && (
          <button onClick={() => setCompensando(true)} className="ckl-btn-outline text-xs">
            <Scale size={12} /> Decidir
          </button>
        )}
      </span>
    );
  };

  const celdaValidado = (r: ComprobanteGasto) => {
    if (puedeValidar && validable(r)) {
      return (
        <label className="inline-flex cursor-pointer items-center p-1.5" title="Marcar como validado">
          <input
            type="checkbox"
            className="h-5 w-5 cursor-pointer accent-[#2D6A4F]"
            checked={!!r.validado}
            onChange={() => toggleValidado(r)}
            aria-label={`Validar ${r.concepto}`}
          />
        </label>
      );
    }
    return r.validado ? (
      <span
        className="inline-flex items-center gap-1 text-xs font-semibold"
        style={{ color: "#2D6A4F" }}
        title={`Validado por ${nombreDe(r.validado_por)}${r.validado_fecha ? " el " + r.validado_fecha : ""}`}
      >
        <CheckCircle2 size={16} /> Validado
      </span>
    ) : (
      <span className="text-xs text-muted-foreground">—</span>
    );
  };

  const celdaNota = (r: ComprobanteGasto) => {
    if (puedeValidar && validable(r)) {
      return (
        <input
          // key con la nota guardada: el campo se refresca si cambia desde otro lado
          key={r.concepto + "|" + (r.nota_validacion ?? "")}
          className="ckl-input min-w-[150px]"
          defaultValue={r.nota_validacion ?? ""}
          placeholder="Observación (opcional)"
          maxLength={300}
          onBlur={(e) => guardarNota(r, e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
          }}
        />
      );
    }
    return r.nota_validacion ? (
      <span
        className="inline-block max-w-[260px] rounded px-2 py-1 text-xs"
        style={{ background: "#FEF3C7", color: "#92400E" }}
      >
        {r.nota_validacion}
      </span>
    ) : (
      <span className="text-xs text-muted-foreground">—</span>
    );
  };

  const botonesAdjuntar = (r: ComprobanteGasto) => {
    const esVales = r.concepto === "Vales";
    if (!puedeComprobar || compensado || r.status_renglon === "no_aplica") {
      return <span className="text-xs text-muted-foreground">—</span>;
    }
    if (r.status_renglon === "comprobado") {
      // Concepto ya cubierto: se puede registrar lo que se gastó de más (no suma al comprobado; se decide al
      // compensar el viaje). Los vales no, porque aún no se captura su importe.
      if (esVales || !(r.monto_solicitado > 0)) {
        return <span className="text-xs text-muted-foreground">—</span>;
      }
      return (
        <button
          onClick={() => setAdjuntando(r)}
          className="inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium text-muted-foreground hover:bg-secondary"
          title="Registrar una factura por encima de lo solicitado (gasto excedente)"
          aria-label={`Registrar gasto extra de ${r.concepto}`}
        >
          <Paperclip size={14} /> Gasto extra
        </button>
      );
    }
    return (
      <button
        onClick={() => setAdjuntando(r)}
        className="inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-semibold hover:bg-secondary"
        style={{ color: "var(--color-primary)", borderColor: "var(--color-primary)" }}
        title={esVales ? "Adjuntar foto o PDF de los vales" : "Adjuntar XML y PDF"}
        aria-label={`Adjuntar comprobante de ${r.concepto}`}
      >
        <Paperclip size={14} /> Adjuntar
      </button>
    );
  };
  // Un comprobante = XML + PDF (par) o un archivo suelto (vales / heredado).
  const grupos = agruparFacturas(fs);
  const estadoGrupo = (g: Factura[]) => {
    const concepto = g[0].concepto ?? "";
    if (g.some((f) => f.status === "Incompleto") || (g.length === 1 && concepto && conceptoRequierePar(concepto) && !g[0].par_id && g[0].status !== "Error")) {
      const falta = g[0].tipo === "XML" ? "PDF" : "XML";
      return { texto: `Incompleto · falta ${falta}`, bg: "#FEF3C7", fg: "#B45309" };
    }
    if (g.some((f) => f.status === "Error")) return { texto: "Error", bg: "#FEE9EA", fg: "#E30613" };
    if (g.some((f) => f.sat_estado === "Pendiente")) return { texto: "SAT pendiente", bg: "#FEF3C7", fg: "#B45309" };
    return { texto: "Verificado", bg: "#D8F3DC", fg: "#2D6A4F" };
  };
  const badgeRenglon = (r: ComprobanteGasto) => (
    <span
      className="ckl-badge"
      style={{ background: RENGLON_BG[r.status_renglon], color: RENGLON_FG[r.status_renglon] }}
    >
      {r.status_renglon.replace(/_/g, " ")}
    </span>
  );

  return (
    <div className="grid gap-5 lg:grid-cols-[320px_minmax(0,1fr)] lg:items-start">
      <FolioPicker
        solicitudes={cerradas}
        selectedId={sid}
        avanceDe={avanceDe}
        validacionDe={validacionDe}
        soloValidador={soloValidador}
        duenoDe={new Set(cerradas.map((c) => c.user_id)).size > 1 ? duenoDe : undefined}
        onSelect={selectFolio}
      />
      <div className="min-w-0 space-y-5">
      <div className="ckl-card p-4 text-xs text-muted-foreground">
        <span className="text-sm font-semibold text-foreground">{sel.folio}</span> · {duenoDe(sel)} ·{" "}
        {sel.empresa} · {sel.tipo_viaje} · {sel.fecha}
      </div>

      {compensacion && (
        <ResumenCompensado c={compensacion} quien={nombreDe(compensacion.compensado_por)} />
      )}
      {!compensado && !esPropio && hasPerm("compensar_viaje") && comprobado && validacion.completa && (
        <div
          className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3 text-xs"
          style={{ background: "#EEF2FF", borderColor: "#6366F1", color: "#3730A3" }}
        >
          <span>Este viaje ya está comprobado y validado por Compras: falta compensarlo.</span>
          <button onClick={() => setCompensando(true)} className="ckl-btn-primary">
            <Scale size={14} /> Compensar viaje
          </button>
        </div>
      )}
      {compensando && (
        <CompensarViajeDialog
          solicitud={sel}
          onClose={() => setCompensando(false)}
          onListo={() => setCompensando(false)}
        />
      )}

      {/* Tabla */}
      <div className="ckl-card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b p-4">
          <span className="text-sm font-semibold">Tabla de comprobación</span>
          <div className="flex flex-wrap items-center gap-2">
            {comprobado && validacion.total > 0 && (
              <span className="text-xs text-muted-foreground">
                Validados {validacion.validados} de {validacion.total}
              </span>
            )}
            <span className="ckl-badge" style={{ background: insignia.bg, color: insignia.fg }}>
              {insignia.texto}
            </span>
          </div>
        </div>
        {soloValidador && (
          <p className="border-b bg-secondary/50 px-4 py-2 text-xs text-muted-foreground">
            Revisa las facturas en <b>Facturas cargadas</b> (ver / descargar), marca <b>Validado</b>{" "}
            en cada concepto cuando sean correctas y deja una <b>Nota</b> si hay observaciones.
          </p>
        )}

        {/* Móvil (< 768 px): tarjetas apiladas en lugar de tabla de 8 columnas. */}
        <ul className="divide-y md:hidden">
          {rows.map((r) => {
            const dif = r.monto_comprobado - r.monto_solicitado;
            return (
              <li key={r.concepto} className="space-y-2 p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-medium">{r.concepto}</span>
                  {badgeRenglon(r)}
                </div>
                <div className="grid grid-cols-3 gap-2 text-xs">
                  <div>
                    <div className="text-muted-foreground">Solicitado</div>
                    <div className="font-semibold">{fmtMoney(r.monto_solicitado)}</div>
                  </div>
                  <div>
                    <div className="text-muted-foreground">Comprobado</div>
                    <div className="font-semibold">{fmtMoney(r.monto_comprobado)}</div>
                  </div>
                  <div>
                    <div className="text-muted-foreground">Dif.</div>
                    <div className="font-semibold" style={{ color: dif < 0 ? "#E30613" : "#2D6A4F" }}>
                      {fmtMoney(dif)}
                    </div>
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-muted-foreground">Validado</span>
                    {celdaValidado(r)}
                  </div>
                  {!soloValidador && botonesAdjuntar(r)}
                </div>
                <div>{celdaNota(r)}</div>
              </li>
            );
          })}
          {totDep > 0 && (
            <li className="flex justify-between p-3 text-sm">
              <span>Depósito sobrante</span>
              <span className="font-semibold">{fmtMoney(totDep)}</span>
            </li>
          )}
          <li className="flex justify-between bg-secondary p-3 text-sm font-semibold">
            <span>Totales</span>
            <span>
              {fmtMoney(totComp)} / {fmtMoney(totSol)}
            </span>
          </li>
          <li className="space-y-2 bg-secondary p-3 text-sm">
            <div className="flex justify-between font-semibold">
              <span title="Gasto comprobado por encima de lo solicitado">Saldo a favor</span>
              <span style={{ color: saldoAFavor > 0 ? "#2D6A4F" : undefined }}>
                {fmtMoney(saldoAFavor)}
              </span>
            </div>
            {estadoSaldo()}
          </li>
        </ul>

        <div className="hidden overflow-x-auto md:block">
          <table className="w-full text-sm">
            <thead className="bg-secondary text-left text-xs text-muted-foreground">
              <tr>
                <th className="p-3">Concepto</th>
                <th className="p-3 text-right">Solicitado</th>
                <th className="p-3 text-right">Comprobado</th>
                <th className="p-3 text-right">Dif.</th>
                <th className="p-3">Estatus</th>
                <th className="p-3">Validado</th>
                <th className="p-3">Nota</th>
                {!soloValidador && <th className="p-3">Adjuntar</th>}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const dif = r.monto_comprobado - r.monto_solicitado;
                return (
                  <tr key={r.concepto} className="border-t">
                    <td className="p-3">{r.concepto}</td>
                    <td className="p-3 text-right">{fmtMoney(r.monto_solicitado)}</td>
                    <td className="p-3 text-right">{fmtMoney(r.monto_comprobado)}</td>
                    <td
                      className="p-3 text-right font-semibold"
                      style={{ color: dif < 0 ? "#E30613" : "#2D6A4F" }}
                    >
                      {fmtMoney(dif)}
                    </td>
                    <td className="p-3">{badgeRenglon(r)}</td>
                    <td className="p-3">{celdaValidado(r)}</td>
                    <td className="p-3">{celdaNota(r)}</td>
                    {!soloValidador && <td className="p-3">{botonesAdjuntar(r)}</td>}
                  </tr>
                );
              })}
              {totDep > 0 && (
                <tr className="border-t">
                  <td className="p-3">Depósito sobrante</td>
                  <td className="p-3 text-right">—</td>
                  <td className="p-3 text-right">{fmtMoney(totDep)}</td>
                  <td className="p-3 text-right">—</td>
                  <td className="p-3 text-xs text-muted-foreground" colSpan={soloValidador ? 3 : 4}>
                    Se suma al comprobado del folio
                  </td>
                </tr>
              )}
              <tr className="border-t bg-secondary font-semibold">
                <td className="p-3">Totales</td>
                <td className="p-3 text-right">{fmtMoney(totSol)}</td>
                <td className="p-3 text-right">{fmtMoney(totComp)}</td>
                <td className="p-3 text-right">{fmtMoney(totComp - totSol)}</td>
                <td></td>
                <td></td>
                <td></td>
                {!soloValidador && <td></td>}
              </tr>
              <tr className="bg-secondary font-semibold">
                <td className="p-3" title="Gasto comprobado por encima de lo solicitado">
                  Saldo a favor
                </td>
                <td></td>
                <td
                  className="p-3 text-right"
                  style={{ color: saldoAFavor > 0 ? "#2D6A4F" : undefined }}
                >
                  {fmtMoney(saldoAFavor)}
                </td>
                <td className="p-3" colSpan={soloValidador ? 4 : 5}>
                  {estadoSaldo()}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      {/* Validación */}
      {puedeComprobar && (
      <div className="ckl-card p-4">
        <div className="text-sm font-semibold">Validación de comprobantes</div>
        <p className="mt-1 text-xs text-muted-foreground">
          Presiona <b>Adjuntar</b> en el concepto y sube el <b>XML y el PDF juntos</b>: solo cuando
          están los dos archivos el comprobante cuenta y suma a lo comprobado. Los <b>vales</b> se
          comprueban con una sola foto o PDF (sin XML). La gasolina no se comprueba.
        </p>
        <div className="mt-3">
          <div className="mb-1 text-xs font-semibold text-muted-foreground">Log de validación</div>
          <div className="max-h-[120px] overflow-auto rounded-md border bg-secondary p-2 font-mono text-[11px]">
            {log.length === 0 ? (
              <span className="text-muted-foreground">Sin actividad…</span>
            ) : (
              log.map((l, i) => <div key={i}>{l}</div>)
            )}
          </div>
        </div>
      </div>

      )}

      <div className="ckl-card overflow-hidden">
        <div className="border-b p-4 text-sm font-semibold">Facturas cargadas</div>
        <Paginado items={grupos} className="border-t px-3">
          {(paginaGrupos) => (
        <>
        {/* Móvil (< 768 px): tarjetas apiladas en lugar de tabla de 8 columnas. */}
        <ul className="divide-y md:hidden">
          {grupos.length === 0 && (
            <li className="p-6 text-center text-xs text-muted-foreground">Sin facturas</li>
          )}
          {paginaGrupos.map((g) => {
            const f = g[0];
            const concepto = f.concepto ?? "—";
            const est = estadoGrupo(g);
            return (
              <li key={f.id} className="p-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    {g.map((x) => (
                      <span key={x.id} className="ckl-badge" style={{ background: "#F1F3F5", color: "#333" }}>
                        {x.tipo}
                      </span>
                    ))}
                    <span className="text-sm font-medium">{concepto}</span>
                  </div>
                  <span className="ckl-badge" style={{ background: est.bg, color: est.fg }}>
                    {est.texto}
                  </span>
                </div>
                {g.map((x) => (
                  <div key={x.id} className="mt-1 flex items-center justify-between gap-2">
                    <span className="min-w-0 break-all text-xs">{x.archivo}</span>
                    <span className="flex shrink-0 gap-0.5">
                      <button title="Ver" aria-label={`Ver ${x.tipo}`} className="rounded p-2 hover:bg-secondary" onClick={() => verFactura(x)}>
                        <Eye size={16} />
                      </button>
                      <button title="Descargar" aria-label={`Descargar ${x.tipo}`} className="rounded p-2 hover:bg-secondary" onClick={() => descargarFactura(x)}>
                        <Download size={16} />
                      </button>
                    </span>
                  </div>
                ))}
                <div className="mt-0.5 break-all font-mono text-[11px] text-muted-foreground">{f.uuid}</div>
                <div className="mt-1 flex items-center justify-between">
                  <span className="text-xs text-muted-foreground">
                    {f.fecha} · <b className="text-foreground">{fmtMoney(f.total)}</b>
                  </span>
                  {puedeEditarGrupo(g) && satPendiente(g) && (
                    <button
                      title="Verificar con SAT"
                      aria-label="Verificar con SAT"
                      disabled={verificarSatMut.isPending}
                      className="rounded p-2 hover:bg-secondary disabled:opacity-50"
                      onClick={() => verificarSat(g)}
                    >
                      <RefreshCw size={16} />
                    </button>
                  )}
                  {puedeEditarGrupo(g) && (
                    <button title="Eliminar" aria-label="Eliminar comprobante" className="rounded p-2 hover:bg-secondary" onClick={() => removeGrupo(g)}>
                      <Trash2 size={16} />
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
        <div className="hidden overflow-x-auto md:block">
          <table className="w-full text-sm">
            <thead className="bg-secondary text-left text-xs text-muted-foreground">
              <tr>
                <th className="p-3">Tipo</th>
                <th className="p-3">Concepto</th>
                <th className="p-3">Fecha</th>
                <th className="p-3">UUID</th>
                <th className="p-3">Archivo</th>
                <th className="p-3 text-right">Total</th>
                <th className="p-3">Estatus</th>
                <th className="p-3"></th>
              </tr>
            </thead>
            <tbody>
              {grupos.length === 0 && (
                <tr>
                  <td colSpan={8} className="p-6 text-center text-xs text-muted-foreground">
                    Sin facturas
                  </td>
                </tr>
              )}
              {paginaGrupos.map((g) => {
                const f = g[0];
                const concepto = f.concepto ?? "—";
                const est = estadoGrupo(g);
                return (
                  <tr key={f.id} className="border-t align-top">
                    <td className="p-3">
                      <div className="flex flex-col items-start gap-1">
                        {g.map((x) => (
                          <span key={x.id} className="ckl-badge" style={{ background: "#F1F3F5", color: "#333" }}>
                            {x.tipo}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="p-3 text-xs">{concepto}</td>
                    <td className="p-3 text-xs">{f.fecha}</td>
                    <td className="p-3 font-mono text-[11px]">{f.uuid}</td>
                    <td className="p-3 text-xs">
                      {g.map((x) => (
                        <div key={x.id} className="py-0.5">{x.archivo}</div>
                      ))}
                    </td>
                    <td className="p-3 text-right font-semibold">{fmtMoney(f.total)}</td>
                    <td className="p-3">
                      <span className="ckl-badge" style={{ background: est.bg, color: est.fg }}>
                        {est.texto}
                      </span>
                    </td>
                    <td className="p-3">
                      <div className="flex items-start gap-2">
                        <div className="space-y-0.5">
                          {g.map((x) => (
                            <div key={x.id} className="flex items-center gap-0.5">
                              <button title="Ver" aria-label={`Ver ${x.tipo}`} className="rounded p-1 hover:bg-secondary" onClick={() => verFactura(x)}>
                                <Eye size={14} />
                              </button>
                              <button title="Descargar" aria-label={`Descargar ${x.tipo}`} className="rounded p-1 hover:bg-secondary" onClick={() => descargarFactura(x)}>
                                <Download size={14} />
                              </button>
                            </div>
                          ))}
                        </div>
                        {puedeEditarGrupo(g) && satPendiente(g) && (
                          <button
                            title="Verificar con SAT"
                            aria-label="Verificar con SAT"
                            disabled={verificarSatMut.isPending}
                            className="rounded p-1 hover:bg-secondary disabled:opacity-50"
                            onClick={() => verificarSat(g)}
                          >
                            <RefreshCw size={14} />
                          </button>
                        )}
                        {puedeEditarGrupo(g) && (
                          <button
                            title="Eliminar"
                            aria-label="Eliminar comprobante"
                            className="rounded p-1 hover:bg-secondary"
                            onClick={() => removeGrupo(g)}
                          >
                            <Trash2 size={14} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        </>
          )}
        </Paginado>
      </div>

      {!soloAvion && (puedeComprobar || depositosFolio.length > 0) && (
        <div className={puedeComprobar ? "grid gap-5 lg:grid-cols-2" : "grid gap-5"}>
          {puedeComprobar && (
            <div className="ckl-card p-4">
              <div className="text-sm font-semibold">No deducibles</div>
              <div className="mt-3 grid grid-cols-3 gap-2">
                <input className="ckl-input" placeholder="Monto" />
                <input className="ckl-input" placeholder="Establecimiento" />
                <input className="ckl-input" placeholder="Lugar" />
              </div>
              <button className="ckl-btn-outline mt-3" onClick={() => toast.success("Foto adjunta.")}>
                <Upload size={14} /> Adjuntar foto
              </button>
            </div>
          )}
          <DepositoSobrante
            depositos={depositosFolio}
            pendiente={Math.max(0, Math.round((totSol - totComp) * 100) / 100)}
            puedeCargar={puedeComprobar && !compensado}
            cargando={subirDepositoMut.isPending || eliminarDepositoMut.isPending}
            onCargar={async (monto, archivo) => {
              const fd = new FormData();
              fd.append("monto", String(monto));
              fd.append("archivo", archivo);
              try {
                const d = await subirDepositoMut.mutateAsync({ solicitudId: sel.id, fd });
                addLog(`✔ Depósito sobrante cargado: ${d.archivo} · ${fmtMoney(d.monto)}`);
                return true;
              } catch (e) {
                addLog(`✖ ${e instanceof Error ? e.message : "No se pudo cargar el depósito"}`);
                return false;
              }
            }}
            onEliminar={(d) => eliminarDepositoMut.mutate(d)}
          />
        </div>
      )}
      </div>
      {adjuntando && (
        <SubirComprobanteDialog
          renglon={adjuntando}
          onClose={() => setAdjuntando(null)}
          onSubir={(a) => subirComprobante(adjuntando, a)}
        />
      )}
    </div>
  );
}

// Tarjeta "Depósito sobrante": el viajero reintegra lo que no gastó y sube la ficha bancaria (PDF/JPG/PNG).
// Cada depósito suma al comprobado del folio; el tope es lo que aún falta por comprobar. Sin acción a SAP por ahora.
function DepositoSobrante({
  depositos,
  pendiente,
  puedeCargar,
  cargando,
  onCargar,
  onEliminar,
}: {
  depositos: Deposito[];
  pendiente: number;
  puedeCargar: boolean;
  cargando: boolean;
  onCargar: (monto: number, archivo: File) => Promise<boolean>;
  onEliminar: (d: Deposito) => void;
}) {
  const [monto, setMonto] = useState("");
  const [archivo, setArchivo] = useState<File | null>(null);
  const [claveInput, setClaveInput] = useState(0); // reinicia el <input type="file"> tras cargar

  const cargar = async () => {
    const m = Number(monto);
    if (!(m > 0)) {
      showErrorDialog("Captura el monto a reintegrar (mayor a cero).");
      return;
    }
    if (!archivo) {
      showErrorDialog("Selecciona la ficha de depósito (PDF, JPG o PNG).");
      return;
    }
    if (!/\.(pdf|jpe?g|png)$/i.test(archivo.name)) {
      showErrorDialog("La ficha de depósito debe ser un PDF, JPG o PNG.");
      return;
    }
    if (m > pendiente) {
      showErrorDialog(
        pendiente > 0
          ? `El depósito (${fmtMoney(m)}) excede lo pendiente por comprobar del folio (${fmtMoney(pendiente)}).`
          : "Este folio ya está comprobado por completo; no hay sobrante que reintegrar.",
      );
      return;
    }
    if (await onCargar(m, archivo)) {
      setMonto("");
      setArchivo(null);
      setClaveInput((k) => k + 1);
    }
  };

  return (
    <div className="ckl-card p-4" style={{ borderLeft: "4px solid var(--color-primary)" }}>
      <div className="text-sm font-semibold">Depósito sobrante</div>
      {puedeCargar && (
        <>
          <div className="mt-2 rounded-md p-2 text-xs" style={{ background: "#FEF3C7", color: "#D97706" }}>
            Es obligatorio reintegrar el sobrante con comprobante bancario. El monto se suma a lo comprobado
            {pendiente > 0 ? ` (máximo ${fmtMoney(pendiente)}, lo que falta por comprobar).` : "."}
          </div>
          <div className="mt-3 flex gap-2">
            <input
              className="ckl-input"
              type="number"
              inputMode="decimal"
              min="0"
              step="0.01"
              placeholder="Monto a reintegrar"
              aria-label="Monto a reintegrar"
              value={monto}
              onChange={(e) => setMonto(e.target.value)}
            />
            <button className="ckl-btn-primary shrink-0" disabled={cargando} onClick={cargar}>
              <Upload size={14} /> Cargar
            </button>
          </div>
          <input
            key={claveInput}
            className="ckl-input mt-2 w-full"
            type="file"
            accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
            aria-label="Ficha de depósito"
            onChange={(e) => setArchivo(e.target.files?.[0] ?? null)}
          />
        </>
      )}
      {depositos.length > 0 ? (
        <ul className="mt-3 divide-y text-sm">
          {depositos.map((d) => (
            <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <div className="min-w-0">
                <div className="font-semibold">{fmtMoney(d.monto)}</div>
                <div className="truncate text-xs text-muted-foreground">
                  {d.archivo}
                  {d.fecha ? ` · ${d.fecha.slice(8, 10)}/${d.fecha.slice(5, 7)}/${d.fecha.slice(0, 4)}` : ""}
                  {d.creado_por_nombre ? ` · ${d.creado_por_nombre}` : ""}
                </div>
              </div>
              <div className="flex gap-1">
                <button
                  title="Ver ficha"
                  aria-label="Ver ficha de depósito"
                  className="rounded p-1 hover:bg-secondary"
                  onClick={() => window.open(d.url, "_blank")}
                >
                  <Eye size={14} />
                </button>
                {puedeCargar && (
                  <button
                    title="Eliminar"
                    aria-label="Eliminar depósito"
                    disabled={cargando}
                    className="rounded p-1 hover:bg-secondary disabled:opacity-50"
                    onClick={() => onEliminar(d)}
                  >
                    <Trash2 size={14} />
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <div className="mt-3 text-xs text-muted-foreground">Aún no hay depósitos cargados en este folio.</div>
      )}
    </div>
  );
}

// Opciones del filtro del panel de folios; la primera es la de por omisión (lo que falta atender).
const FILTROS_COMPROBADOR = ["Pendientes por comprobar", "Comprobados", "Todos"];
const FILTROS_VALIDADOR = ["Por validar", "Validados", "Todos"];

// Panel maestro: tarjetas de folios con buscador y barra de avance de comprobación.
// En móvil (< 1024 px) se colapsa al folio elegido y se despliega con "Cambiar folio".
function FolioPicker({
  solicitudes,
  selectedId,
  avanceDe,
  validacionDe,
  soloValidador,
  duenoDe,
  onSelect,
}: {
  solicitudes: Solicitud[];
  selectedId: string;
  avanceDe: (solicitudId: string) => ReturnType<typeof avanceComprobacion>;
  validacionDe: (solicitudId: string) => ReturnType<typeof avanceValidacion>;
  soloValidador: boolean;
  duenoDe?: (s: Solicitud) => string;
  onSelect: (id: string) => void;
}) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  // Filtro por omisión: solo lo que falta atender (por comprobar, o por validar para Compras).
  const opcionesFiltro = soloValidador ? FILTROS_VALIDADOR : FILTROS_COMPROBADOR;
  const [filtro, setFiltro] = useState<string>(opcionesFiltro[0]);
  const selected = solicitudes.find((s) => s.id === selectedId);

  const visibles = useMemo(() => {
    const t = q.trim().toLowerCase();
    return solicitudes.filter((s) => {
      if (t && ![s.folio, s.destino_resumen, s.fecha, s.empresa].some((v) => v.toLowerCase().includes(t)))
        return false;
      const hecho = soloValidador ? validacionDe(s.folio).completa : avanceDe(s.folio).completo;
      if (filtro === opcionesFiltro[0]) return !hecho; // Pendientes por comprobar / Por validar
      if (filtro === opcionesFiltro[1]) return hecho; // Comprobados / Validados
      return true;
    });
  }, [solicitudes, q, filtro, opcionesFiltro, soloValidador, avanceDe, validacionDe]);
  const { visibles: paginaFolios, paginacion } = usePaginacion(visibles);

  const renderCard = (s: Solicitud) => {
    const a = avanceDe(s.folio);
    const v = validacionDe(s.folio);
    const activo = s.id === selectedId;
    const tag = !a.completo
      ? { t: "Pendiente", bg: "#FEF3C7", fg: "#B45309" }
      : v.completa
        ? { t: "Validado", bg: "#BBF7D0", fg: "#14532D" }
        : { t: soloValidador ? "Por validar" : "Comprobado", bg: "#D8F3DC", fg: "#2D6A4F" };
    return (
      <div
        className="w-full rounded-lg border p-3 text-left"
        style={{
          borderColor: activo ? "var(--color-primary)" : "var(--color-border)",
          background: activo ? "var(--color-primary-soft)" : "white",
        }}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="font-mono text-xs font-semibold">{s.folio}</span>
          <span
            className="ckl-badge"
            style={{ background: tag.bg, color: tag.fg }}
          >
            {a.completo && <CheckCircle2 size={11} />}[{tag.t}]
          </span>
        </div>
        <div className="mt-1 truncate text-sm font-medium">{s.destino_resumen}</div>
        {duenoDe && <div className="truncate text-xs text-muted-foreground">{duenoDe(s)}</div>}
        <div className="mt-0.5 flex items-center justify-between text-xs text-muted-foreground">
          <span>{s.fecha}</span>
          <span className="font-semibold text-foreground">{fmtMoney(s.monto_total)}</span>
        </div>
        <div className="mt-2">
          <div className="mb-1 flex justify-between text-[11px] text-muted-foreground">
            <span>
              {fmtMoney(a.comprobado)} de {fmtMoney(a.solicitado)}
            </span>
            <span className="font-semibold">{a.pct}%</span>
          </div>
          <div
            role="progressbar"
            aria-valuenow={a.pct}
            aria-valuemin={0}
            aria-valuemax={100}
            className="h-1.5 overflow-hidden rounded-full bg-secondary"
          >
            <div
              className="h-full rounded-full transition-all"
              style={{ width: `${a.pct}%`, background: a.completo ? "#2D6A4F" : "#E30613" }}
            />
          </div>
        </div>
      </div>
    );
  };

  return (
    <aside className="ckl-picker ckl-card p-3 lg:sticky lg:top-4">
      <label className="ckl-label">Folio</label>

      {/* Móvil: folio seleccionado + botón para desplegar el listado */}
      {selected && (
        <div className="space-y-2 lg:hidden">
          {renderCard(selected)}
          <button
            type="button"
            onClick={() => setOpen((o) => !o)}
            className="ckl-btn-outline w-full justify-center"
            aria-expanded={open}
          >
            {open ? "Ocultar folios" : "Cambiar folio"}
            <ChevronDown size={14} className={open ? "rotate-180" : ""} />
          </button>
        </div>
      )}

      <div className={`${open ? "block" : "hidden"} mt-3 lg:mt-0 lg:block`}>
        <div className="relative">
          <Search
            className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground"
            size={15}
          />
          <input
            className="ckl-input pl-8"
            placeholder="Buscar folio, destino o fecha..."
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        <select
          className="ckl-input mt-2"
          value={filtro}
          onChange={(e) => setFiltro(e.target.value)}
          aria-label="Mostrar folios"
        >
          {opcionesFiltro.map((o) => (
            <option key={o}>{o}</option>
          ))}
        </select>
        <ul className="mt-3 max-h-80 space-y-2 overflow-y-auto pr-0.5 lg:max-h-[65vh]">
          {paginaFolios.map((s) => (
            <li key={s.id}>
              <button
                type="button"
                className="block w-full"
                onClick={() => {
                  onSelect(s.id);
                  setOpen(false);
                }}
              >
                {renderCard(s)}
              </button>
            </li>
          ))}
          {visibles.length === 0 && (
            <li className="p-4 text-center text-xs text-muted-foreground">
              {filtro === opcionesFiltro[0] && !q.trim()
                ? soloValidador
                  ? "No tienes folios por validar."
                  : "No tienes folios pendientes por comprobar."
                : "Sin resultados"}
            </li>
          )}
        </ul>
        <Paginacion {...paginacion} />
      </div>
    </aside>
  );
}

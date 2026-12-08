// Hooks de lectura (TanStack Query) sobre la API. Todo lo que antes salía de localStorage
// (useLocalStorage / lsGet) se consulta aquí; las listas llegan ya filtradas por el alcance del rol.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api, reportApiError } from "./api";
import { PALABRAS_DEFAULT } from "./palabras-prohibidas";
import type { PayloadSap } from "./sap";
import { ENDPOINTS_SAP, SAP_URL_BASE_QAS } from "./sap-endpoints";
import type {
  Autorizacion,
  Compensacion,
  ComprobanteGasto,
  Deposito,
  ResumenCompensacion,
  Convenio,
  CorreoSimulado,
  Departamento,
  DepositoHotel,
  Factura,
  PagosPendientes,
  Hotel,
  LogEvento,
  Presupuesto,
  PresupuestoFolio,
  RenglonGasto,
  RevisionMontoManual,
  Role,
  Sociedad,
  Solicitud,
  User,
} from "./store";

const VACIO: never[] = [];

// Datos de los listados se refrescan al volver a la ventana; los contadores del menú y la
// campanita además se sondean (ver `POLL_MS`).
export const POLL_MS = 30_000;

export type Catalogos = {
  sociedades: Sociedad[];
  hoteles: Hotel[];
  origenes: string[];
  estados: string[];
};

export type Config = {
  monto_comida_diario: number;
  umbral_finanzas: number;
  dia_deposito: string;
  email_compras: string;
  dias_comprobacion_atrasada: number;
  dias_autorizacion_pendiente: number;
  dias_recordatorio_viaje: number;
  notif_email_activo: boolean;
  notif_email_destinatarios: string;
  smtp_servidor: string;
  smtp_puerto: number;
  smtp_usuario: string;
  smtp_password?: string; // solo se envía al guardar; el servidor nunca la devuelve (va cifrada en BD)
  smtp_password_configurada?: boolean; // true si ya hay una contraseña SMTP guardada
  smtp_cifrado: string;
  smtp_remitente: string;
  notif_plataforma_activo: boolean;
  revision_automatica_activo: boolean;
  bloquear_folio_monto_hotel: boolean;
  sat_validacion_activa: boolean;
  // Integración con SAP: interruptor y modo del asiento al compensar (en pausa) y endpoints OData. Las rutas son relativas
  // a la URL base (o URL completa). Las credenciales salen del .env del servidor: aquí solo llega si están y el usuario.
  sap_contabilizacion_activa: boolean;
  sap_modo: "simulado" | "real";
  sap_url_base: string;
  sap_ep_prealta: string;
  sap_ep_anticipo_efectivo: string;
  sap_ep_anticipo_tarjetas: string;
  sap_ep_anticipo_proveedor: string;
  sap_credenciales?: { configuradas: boolean; usuario: string };
  // Alertas por correo del flujo de viáticos (apagadas por omisión). Listas de correos separadas por coma.
  alertas_viaticos_activo: boolean;
  alertas_buzon_pruebas: string;
  alertas_finanzas_destinatarios: string;
  alertas_tesoreria_destinatarios: string;
  alertas_comprobacion_responsable: string;
  alertas_tesoreria_dia: number; // 0 = domingo … 6 = sábado
  alertas_tesoreria_hora: string; // hh:mm, hora de México
  portal_url: string;
  bloquear_autorizacion_sin_presupuesto: boolean;
  pagos_hotel_desde: string; // yyyy-mm-dd: hospedajes desde esta fecha se pagan por depósito
  palabras_prohibidas_alcohol: string[];
  palabras_prohibidas_tabaco: string[];
  palabras_prohibidas_higiene: string[];
};

export const CONFIG_DEFAULTS: Config = {
  monto_comida_diario: 450,
  umbral_finanzas: 5000,
  dia_deposito: "Viernes",
  email_compras: "",
  dias_comprobacion_atrasada: 7,
  dias_autorizacion_pendiente: 3,
  dias_recordatorio_viaje: 2,
  notif_email_activo: true,
  notif_email_destinatarios: "",
  smtp_servidor: "",
  smtp_puerto: 587,
  smtp_usuario: "",
  smtp_cifrado: "TLS",
  smtp_remitente: "",
  notif_plataforma_activo: true,
  revision_automatica_activo: true,
  bloquear_folio_monto_hotel: false,
  sat_validacion_activa: true,
  sap_contabilizacion_activa: false,
  sap_modo: "simulado",
  sap_url_base: SAP_URL_BASE_QAS,
  sap_ep_prealta: ENDPOINTS_SAP[0].porOmision,
  sap_ep_anticipo_efectivo: ENDPOINTS_SAP[1].porOmision,
  sap_ep_anticipo_tarjetas: ENDPOINTS_SAP[2].porOmision,
  sap_ep_anticipo_proveedor: ENDPOINTS_SAP[3].porOmision,
  alertas_viaticos_activo: false,
  alertas_buzon_pruebas: "",
  alertas_finanzas_destinatarios: "alberto.felix@cklass.net",
  alertas_tesoreria_destinatarios:
    "alberto.felix@cklass.net, teresa.garcia@cklass.net, jorge.martinez@cklass.net, mariana.fernandez@cklass.net",
  alertas_comprobacion_responsable: "jessica.morales@cklass.net",
  alertas_tesoreria_dia: 4,
  alertas_tesoreria_hora: "17:00",
  portal_url: "",
  bloquear_autorizacion_sin_presupuesto: false,
  pagos_hotel_desde: "",
  palabras_prohibidas_alcohol: PALABRAS_DEFAULT.alcohol,
  palabras_prohibidas_tabaco: PALABRAS_DEFAULT.tabaco,
  palabras_prohibidas_higiene: PALABRAS_DEFAULT.higiene,
};

/** Destino tal como lo guarda/regresa la API (hoteles, transportes, vales y automóvil anidados). */
export type DestinoApi = {
  id: string;
  solicitud_id?: string;
  estado: string;
  fecha_inicio: string;
  fecha_fin: string;
  hoteles: {
    id: string;
    fecha_inicio: string;
    fecha_fin: string;
    monto: number;
    manual: boolean;
    hotel_id: number;
    tipo_habitacion?: "sencilla" | "doble";
    motivo_cambio?: string;
  }[];
  foraneo: { id: string; tipo: string; monto: number }[];
  local: { id: string; tipo: string; monto: number }[];
  otros: { id: string; concepto: string; monto: number }[];
  automovil: { gasolina: number; caseta: number };
};

export type SolicitudDetalle = {
  solicitud: Solicitud;
  destinos: DestinoApi[];
  autorizaciones: Autorizacion[];
  // Solo para quien autoriza o administra presupuestos.
  presupuesto?: PresupuestoFolio;
};

export type Bloqueo = { mensaje: string | null; folios: string[]; motivo?: "no_autorizado" | "folios" | null };

/** Cuenta creada desde el Pre-Registro. Los datos bancarios solo llegan a quien tiene gestionar_preregistros. */
export type Preregistro = {
  usuario_id: string;
  nombre: string;
  correo: string;
  rfc: string;
  sociedad: string;
  jefe_id: string | null;
  jefe_nombre: string | null;
  autorizado_viajar: boolean;
  fecha: string;
  puede_habilitar: boolean;
  banco?: string;
  cuenta?: string;
  clabe?: string;
  /** Comparación automática de la CLABE con el texto de la carátula adjunta. */
  clabe_en_caratula?: "coincide" | "no_encontrada" | "no_verificable" | null;
  tiene_caratula?: boolean;
};
/** Sociedades del formulario de Pre-Registro (endpoint público: aún no hay sesión). */
export const useSociedadesPublicas = () =>
  useQuery({ queryKey: ["sociedades-publicas"], queryFn: () => api.get<{ nombre: string }[]>("/prealtas/sociedades") });
export const usePreregistros = (enabled = true) =>
  useQuery({
    queryKey: ["preregistros"],
    queryFn: () => api.get<Preregistro[]>("/preregistros"),
    enabled,
    refetchInterval: POLL_MS,
  });
export const useJefesPosibles = (enabled = true) =>
  useQuery({
    queryKey: ["preregistros", "jefes"],
    queryFn: () => api.get<{ id: string; nombre: string }[]>("/preregistros/jefes"),
    enabled,
  });

/** `ventana=false` quita el límite de 2/4 meses (p. ej. Comprobación). */
const q = (ventana: boolean) => (ventana ? "" : "?ventana=0");

export const useCatalogos = () =>
  useQuery({ queryKey: ["catalogos"], queryFn: () => api.get<Catalogos>("/catalogos") });

export const useConfig = () =>
  useQuery({ queryKey: ["config"], queryFn: () => api.get<Config>("/config") });

export const useRoles = () =>
  useQuery({ queryKey: ["roles"], queryFn: () => api.get<Role[]>("/roles") });

export const useUsuarios = () =>
  useQuery({ queryKey: ["usuarios"], queryFn: () => api.get<User[]>("/usuarios") });

export const useSolicitudes = (ventana = true, opts: { poll?: boolean } = {}) =>
  useQuery({
    queryKey: ["solicitudes", ventana],
    queryFn: () => api.get<Solicitud[]>(`/solicitudes${q(ventana)}`),
    refetchInterval: opts.poll ? POLL_MS : false,
  });

export const useAutorizaciones = (ventana = true) =>
  useQuery({ queryKey: ["autorizaciones", ventana], queryFn: () => api.get<Autorizacion[]>(`/autorizaciones${q(ventana)}`) });

export const useComprobantes = (ventana = true) =>
  useQuery({ queryKey: ["comprobantes", ventana], queryFn: () => api.get<ComprobanteGasto[]>(`/comprobantes${q(ventana)}`) });

// Fichas de depósito sobrante del alcance del usuario (suman al comprobado del folio en avanceComprobacion).
export const useDepositos = (ventana = true) =>
  useQuery({
    queryKey: ["depositos", ventana],
    queryFn: () => api.get<Deposito[]>(`/comprobacion/depositos${q(ventana)}`),
  });

export const useDestinos = (ventana = true, enabled = true) =>
  useQuery({ queryKey: ["destinos", ventana], queryFn: () => api.get<DestinoApi[]>(`/destinos${q(ventana)}`), enabled });

export const useSolicitudDetalle = (id: string | null | undefined) =>
  useQuery({
    queryKey: ["solicitud", id],
    queryFn: () => api.get<SolicitudDetalle>(`/solicitudes/${id}`),
    enabled: !!id,
  });

export const useBloqueoNuevaSolicitud = (enabled = true) =>
  useQuery({
    queryKey: ["bloqueo"],
    queryFn: () => api.get<Bloqueo>("/solicitudes/bloqueo"),
    enabled,
    refetchInterval: POLL_MS,
  });

// Compensaciones de los folios del alcance del usuario (marca "Compensado" en Estatus y Comprobación).
export const useCompensaciones = () =>
  useQuery({ queryKey: ["compensaciones"], queryFn: () => api.get<Compensacion[]>("/compensaciones") });

// Resumen por concepto (solicitado / comprobado / facturado / excedente) y la compensación, si ya existe.
export const useResumenCompensacion = (solicitudId: string | null | undefined) =>
  useQuery({
    queryKey: ["compensacion", solicitudId],
    queryFn: () =>
      api.get<{ resumen: ResumenCompensacion; compensacion: Compensacion | null }>(
        `/solicitudes/${solicitudId}/compensacion`,
      ),
    enabled: !!solicitudId,
  });

// Vista previa del asiento a SAP al compensar (y estado del último envío); con la contabilización apagada solo trae activo:false.
export type VistaSap = {
  activo: boolean;
  modo: "simulado" | "real";
  payload?: PayloadSap;
  faltantes?: string[];
  advertencias?: string[];
  bloqueos?: string[];
  envio: { estado: string; documento_sap: string | null; error: string | null; intentos: number; enviado_at: string | null } | null;
};
export const useVistaSap = (solicitudId: string | null | undefined) =>
  useQuery({
    queryKey: ["contabilizacion", solicitudId],
    queryFn: () => api.get<VistaSap>(`/solicitudes/${solicitudId}/contabilizacion`),
    enabled: !!solicitudId,
  });

export const useFacturas = (solicitudId: string | null | undefined) =>
  useQuery({
    queryKey: ["facturas", solicitudId],
    queryFn: () => api.get<Factura[]>(`/facturas?solicitud_id=${solicitudId}`),
    enabled: !!solicitudId,
  });

export const useDepartamentos = () =>
  useQuery({ queryKey: ["departamentos"], queryFn: () => api.get<Departamento[]>("/departamentos") });

export type PresupuestosResp = { presupuestos: Presupuesto[]; usuarios_sin_departamento: number };
export const usePresupuestos = (enabled = true) =>
  useQuery({ queryKey: ["presupuestos"], queryFn: () => api.get<PresupuestosResp>("/presupuestos"), enabled });

export type FolioPresupuesto = {
  id: string;
  folio: string;
  fecha: string;
  estatus: Solicitud["estatus"];
  monto_total: number;
  destino_resumen: string;
  usuario: string;
};
export const useFoliosPresupuesto = (id: string | null) =>
  useQuery({
    queryKey: ["presupuesto-folios", id],
    queryFn: () => api.get<FolioPresupuesto[]>(`/presupuestos/${id}/folios`),
    enabled: !!id,
  });

// Pagos pendientes de hotel (Finanzas). `corte` = cualquier fecha de la semana del corte (yyyy-mm-dd);
// sin ella, el corte de hoy.
export const usePagosPendientes = (corte: string | null, enabled = true) =>
  useQuery({
    queryKey: ["pagos-pendientes", corte],
    queryFn: () =>
      api.get<PagosPendientes>(`/pagos-hotel/pendientes${corte ? `?corte=${corte}` : ""}`),
    enabled,
  });

export const useHistorialPagos = (rango: { desde?: string; hasta?: string }, enabled = true) => {
  const qs = new URLSearchParams();
  if (rango.desde) qs.set("desde", rango.desde);
  if (rango.hasta) qs.set("hasta", rango.hasta);
  return useQuery({
    queryKey: ["pagos-historial", rango],
    queryFn: () => api.get<DepositoHotel[]>(`/pagos-hotel/historial?${qs}`),
    enabled,
  });
};

/** Banco y CLABE de un usuario (solo gestionar_usuarios; no viaja en GET /usuarios). */
export type CuentaBancaria = { banco: string; clabe: string };
export const useCuentaBancaria = (userId: string | null | undefined) =>
  useQuery({
    queryKey: ["cuenta-bancaria", userId],
    queryFn: () => api.get<CuentaBancaria>(`/usuarios/${userId}/cuenta`),
    enabled: !!userId,
  });

export const useConvenios = (enabled = true) =>
  useQuery({ queryKey: ["convenios"], queryFn: () => api.get<Convenio[]>("/convenios"), enabled });

export const useRevisionesMonto = (opts: { poll?: boolean } = {}) =>
  useQuery({
    queryKey: ["revisiones"],
    queryFn: () => api.get<RevisionMontoManual[]>("/revisiones-monto"),
    refetchInterval: opts.poll ? POLL_MS : false,
  });

export const useRenglonesGasto = (enabled = true) =>
  useQuery({ queryKey: ["gasto"], queryFn: () => api.get<RenglonGasto[]>("/reportes/renglones-gasto"), enabled });

export const useLogs = (params: { entidad?: string; limit?: number } = {}, enabled = true) => {
  const qs = new URLSearchParams();
  if (params.entidad) qs.set("entidad", params.entidad);
  if (params.limit) qs.set("limit", String(params.limit));
  return useQuery({
    queryKey: ["logs", params],
    queryFn: () => api.get<LogEvento[]>(`/logs?${qs}`),
    enabled,
  });
};

export type Almacenamiento = {
  driver: "db" | "local" | "drive";
  destino: string;
  archivos_en_bd: number;
  archivos_en_almacen: number;
};
export const useAlmacenamiento = (enabled = true) =>
  useQuery({ queryKey: ["almacenamiento"], queryFn: () => api.get<Almacenamiento>("/almacenamiento"), enabled });

export const useCorreos = (enabled = true) =>
  useQuery({ queryKey: ["correos"], queryFn: () => api.get<CorreoSimulado[]>("/correos"), enabled });

/** `data ?? []` tipado, para reemplazar directamente a `useLocalStorage<T[]>(…, [])`. */
export const lista = <T,>(data: T[] | undefined): T[] => data ?? (VACIO as T[]);

/**
 * Mutación genérica: al terminar invalida TODAS las consultas (los datos son pocos y así ninguna
 * pantalla queda desactualizada) y muestra el error de la API en el diálogo estándar.
 *
 * `recargarEnSegundoPlano`: la mutación se da por terminada en cuanto el servidor confirma, sin esperar
 * a que se recarguen todas las consultas (p. ej. el diálogo de subir comprobante se cierra de inmediato
 * y la tabla se actualiza un instante después). Por omisión se espera la recarga, como siempre.
 */
export function useApiMutation<TVars = void, TRes = unknown>(
  fn: (vars: TVars) => Promise<TRes>,
  opts: {
    onSuccess?: (res: TRes, vars: TVars) => void;
    silencioso?: boolean;
    recargarEnSegundoPlano?: boolean;
  } = {},
) {
  const qc = useQueryClient();
  return useMutation<TRes, Error, TVars>({
    mutationFn: fn,
    onSuccess: async (res, vars) => {
      const recarga = qc.invalidateQueries();
      if (!opts.recargarEnSegundoPlano) await recarga;
      opts.onSuccess?.(res, vars);
    },
    onError: (e) => {
      if (!opts.silencioso) reportApiError(e);
    },
  });
}

// ───────── Políticas y Manuales ─────────
export type Documento = {
  id: string;
  titulo: string;
  categoria: "manual" | "politica";
  descripcion: string;
  archivo_nombre: string;
  tamano: number;
  subido_por: string | null;
  subido_por_nombre: string | null;
  created_at: string;
  updated_at: string;
};

export const useDocumentos = () =>
  useQuery({ queryKey: ["documentos"], queryFn: () => api.get<Documento[]>("/documentos") });

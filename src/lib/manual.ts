// Contenido del Manual de usuario (ruta /manual). Es DATOS puros: la pantalla decide qué secciones mostrar
// según los permisos del rol con el que se inició sesión (no según su nombre, porque el administrador puede
// crear roles nuevos). Lenguaje sencillo y sin tecnicismos: si cambia una regla del portal, actualiza aquí.

export type Permisos = Record<string, boolean | undefined>;
export type Grupo = "General" | "Viáticos" | "Administración";
export type IconoManual =
  | "llave" | "usuario-mas" | "inicio" | "libro" | "avion" | "lista" | "check" | "recibo" | "sello"
  | "monedas" | "campana" | "grafica" | "hotel" | "cartera" | "banco" | "usuarios" | "escudo" | "engrane"
  | "buzon";
export type Tono = "rojo" | "azul" | "verde" | "ambar" | "morado" | "gris";

export type Paso = { t: string; d: string };
export type Seccion = {
  id: string;
  grupo: Grupo;
  titulo: string;
  icono: IconoManual;
  tono: Tono;
  /** Una frase: para qué sirve. */
  resumen: string;
  /** Dónde se encuentra en el portal. */
  donde: string;
  aplica: (p: Permisos, rol: string) => boolean;
  pasos: Paso[];
  consejos?: string[];
  ojo?: string[];
};

const todos = () => true;
const sinAdmin = (rol: string) => rol !== "administrador";

export const SECCIONES: Seccion[] = [
  // ───────────────────────── General ─────────────────────────
  {
    id: "primeros-pasos",
    grupo: "General",
    titulo: "Entrar, salir y cuidar tu cuenta",
    icono: "llave",
    tono: "rojo",
    resumen: "Cómo iniciar sesión, recuperar o cambiar tu contraseña y moverte por el portal.",
    donde: "Pantalla de entrada y menú con tu nombre (arriba a la derecha)",
    aplica: todos,
    pasos: [
      { t: "Inicia sesión", d: "Escribe tu correo (o tu RFC) y tu contraseña y pulsa Entrar. Con el ojito puedes ver lo que escribes." },
      { t: "Una sola sesión a la vez", d: "Si entras desde otra computadora o pestaña, la sesión anterior se cierra sola. Es una medida de seguridad." },
      { t: "Si olvidaste tu contraseña", d: "En la pantalla de entrada pulsa «¿Olvidaste la contraseña?», escribe tu RFC o usuario y te llegará un código de 6 dígitos válido por 10 minutos. Con él eliges una contraseña nueva." },
      { t: "Cambiar tu contraseña", d: "Haz clic en tu nombre (arriba a la derecha) → Cambiar contraseña. Te pide la actual, la nueva y su confirmación." },
      { t: "Cerrar sesión", d: "En ese mismo menú elige Cerrar sesión, sobre todo si usas una computadora compartida." },
      { t: "El menú lateral", d: "Solo muestra lo que tu puesto puede usar. Si no ves una opción, es porque tu perfil no la necesita." },
    ],
    consejos: [
      "Usa una contraseña de al menos 6 caracteres que no sea común (nada de «123456» ni tu correo).",
      "Las pantallas se adaptan al celular: el menú se abre con el botón de las tres rayitas.",
    ],
  },
  {
    id: "pre-registro",
    grupo: "General",
    titulo: "Crear una cuenta nueva (Pre-Registro)",
    icono: "usuario-mas",
    tono: "morado",
    resumen: "Para quien todavía no tiene usuario: se registra solo y queda a la espera de que su jefe lo habilite para viajar.",
    donde: "Pantalla de entrada → botón «Pre-Registro»",
    aplica: todos,
    pasos: [
      { t: "Datos personales", d: "Captura tu nombre, correo, RFC (obligatorio), tu sociedad y una contraseña." },
      { t: "Validación bancaria", d: "Escribe tu CLABE interbancaria de 18 dígitos: el portal revisa que sea válida y completa el banco solo. El número de cuenta es opcional." },
      { t: "Adjunta tu carátula", d: "Sube la carátula de tu Estado de Cuenta (PDF, JPG o PNG, máximo 5 MB). Debe verse tu nombre y la CLABE completa." },
      { t: "Crear mi cuenta", d: "Tu cuenta se crea al instante y ya puedes entrar al portal." },
      { t: "Espera tu autorización", d: "Hasta que Finanzas te asigne un jefe inmediato y él te habilite, verás el aviso «No Autorizado para Viajar»: puedes consultar el portal, pero no crear solicitudes." },
    ],
    ojo: ["Tus viáticos se depositan a la cuenta de esa CLABE, revisa que sea tuya y esté bien escrita."],
  },
  {
    id: "dashboard",
    grupo: "General",
    titulo: "Dashboard: tu resumen de un vistazo",
    icono: "inicio",
    tono: "azul",
    resumen: "La primera pantalla al entrar: tus números del mes, avisos pendientes y datos fiscales de tu sociedad.",
    donde: "Menú lateral → Dashboard",
    aplica: todos,
    pasos: [
      { t: "Saludo y aviso de atrasos", d: "Si tienes comprobaciones atrasadas, arriba aparece un aviso con el botón «Ver comprobaciones atrasadas» que te lleva directo a ellas." },
      { t: "Cuatro tarjetas", d: "«Por autorizar» (solicitudes esperando decisión), «Autorizados del mes», «En tiempo» y «Por comprobar». Los números respetan lo que tú puedes ver." },
      { t: "Viáticos por mes", d: "Una gráfica con el total depositado en cada mes." },
      { t: "Cédula Fiscal", d: "Los datos de tu sociedad (razón social, RFC, régimen, código postal y uso de CFDI). Los necesitas cuando pides una factura." },
      { t: "Gasto por concepto", d: "Quien tiene ese permiso ve además una gráfica de pastel con en qué se gasta (hotel, transporte, comida…) y un enlace al reporte completo." },
    ],
    consejos: ["Una solicitud se considera «atrasada» cuando ya está autorizada pero pasaron más de 7 días sin comprobarla por completo."],
  },
  {
    id: "documentos",
    grupo: "General",
    titulo: "Políticas y Manuales",
    icono: "libro",
    tono: "verde",
    resumen: "Biblioteca con el manual de usuario en PDF y las políticas corporativas vigentes.",
    donde: "Menú lateral → Políticas y Manuales",
    aplica: todos,
    pasos: [
      { t: "Buscar un documento", d: "Usa las pestañas Todos / Manuales / Políticas o escribe una palabra en el buscador." },
      { t: "Verlo", d: "En los PDF pulsa «Ver» para abrirlo en una pestaña nueva." },
      { t: "Descargarlo", d: "Pulsa «Descargar» para guardarlo en tu equipo (Word, Excel y PowerPoint también se descargan)." },
    ],
  },
  {
    id: "documentos-admin",
    grupo: "General",
    titulo: "Publicar y retirar documentos",
    icono: "libro",
    tono: "verde",
    resumen: "Quien administra la biblioteca sube, corrige y retira manuales y políticas.",
    donde: "Menú lateral → Políticas y Manuales",
    aplica: (p) => !!p.gestionar_documentos,
    pasos: [
      { t: "Publicar", d: "Pulsa «Publicar documento», escribe el título, elige si es Manual o Política, agrega una descripción corta y selecciona el archivo (PDF, Word, Excel o PowerPoint, hasta 25 MB)." },
      { t: "Editar", d: "Con el lápiz cambias título, tipo o descripción; si seleccionas un archivo nuevo, reemplaza al anterior." },
      { t: "Retirar", d: "Con el bote de basura el documento deja de estar disponible para todos (te pide confirmación)." },
    ],
    ojo: ["Todo lo que publicas lo ve toda la empresa. Los movimientos quedan registrados en la bitácora."],
  },

  // ───────────────────────── Viáticos ─────────────────────────
  {
    id: "solicitar",
    grupo: "Viáticos",
    titulo: "Solicitar viáticos",
    icono: "avion",
    tono: "rojo",
    resumen: "Pide el dinero de un viaje: indica a dónde vas, cuándo y qué gastos tendrás; el portal calcula el total.",
    donde: "Menú lateral → Solicitar viáticos (o el botón «Nueva solicitud»)",
    aplica: (p, rol) => !!p.solicitar && sinAdmin(rol),
    pasos: [
      { t: "Datos generales", d: "Elige el estado de origen, el tipo de viaje (Comercial, Auditoría, Capacitación, etc.), escribe el motivo y cuántas personas viajan (un campo de nombre por viajero)." },
      { t: "Agrega tus destinos", d: "Pulsa «Agregar destino», elige el estado y las fechas de ida y regreso. Puedes agregar varios destinos en un mismo viaje; las fechas no pueden empalmarse ni ser anteriores a hoy." },
      { t: "Hotel", d: "Si pasas una o más noches, pulsa «Agregar Hotel» y elige uno del catálogo (con su tarifa de convenio). Las estancias deben cubrir exactamente tus fechas, sin huecos." },
      { t: "Si no hay hotel con convenio", d: "Activa «Monto manual por noche», escribe el monto y el motivo del cambio. Compras recibirá un aviso para revisarlo." },
      { t: "Transporte", d: "Registra el transporte foráneo (avión, autobús, tren, otro) y el local (Uber, taxi, metro, combi, otro)." },
      { t: "Automóvil y vales", d: "Si usas auto, captura gasolina y casetas; en «Vales» cualquier otro gasto libre." },
      { t: "Revisa los totales", d: "La barra inferior muestra el total, lo que paga directamente la empresa (avión y gasolina) y el «Total a depositar» para ti." },
      { t: "Guardar solicitud", d: "Pulsa «Guardar solicitud». Se genera tu folio (por ejemplo #0045) y se avisa a tu jefe para que la autorice." },
    ],
    consejos: [
      "La comida se calcula sola: días del viaje × monto diario × personas.",
      "Mientras tu solicitud siga pendiente y nadie la haya autorizado ni rechazado, puedes editarla desde Estatus.",
    ],
    ojo: [
      "Si tienes 2 o más viajes autorizados sin comprobar, el portal no te deja crear otra solicitud hasta que comprobes alguno.",
      "Si tu cuenta aún dice «No Autorizado para Viajar», no podrás crear solicitudes hasta que tu jefe te habilite.",
    ],
  },
  {
    id: "estatus",
    grupo: "Viáticos",
    titulo: "Estatus: seguir tus solicitudes",
    icono: "lista",
    tono: "azul",
    resumen: "La lista de folios con su estado, el detalle completo de cada viaje y las acciones que te tocan.",
    donde: "Menú lateral → Estatus (el número rojo indica solicitudes pendientes)",
    aplica: todos,
    pasos: [
      { t: "Entiende el filtro inicial", d: "Al abrir verás «Requieren mi acción»: solo lo que te toca atender hoy. Cámbialo a Todos, Pendiente, Autorizado, Comprobado, Rechazado o Compensado cuando quieras." },
      { t: "Busca y filtra", d: "Usa el buscador, el filtro de Estatus y, si ves a más de una persona, el filtro de Usuario." },
      { t: "Abre un folio", d: "Haz clic en una fila para ver el detalle: destinos, hoteles, transportes, totales, quién autorizó y las notas." },
      { t: "Editar", d: "Si es tu solicitud, está pendiente y nadie la ha autorizado ni rechazado, aparece el botón «Editar»." },
      { t: "Si te rechazaron", d: "En el detalle verás el «Motivo de rechazo». Corrige lo necesario y crea una nueva solicitud." },
      { t: "Comprobar gastos", d: "Cuando el folio está Autorizado, el botón «Comprobar gastos» te lleva directo a subir tus facturas." },
    ],
    consejos: [
      "Solo ves los últimos meses (2 para colaboradores; 4 para jefes, Finanzas, Compras y administración).",
      "Cada persona ve únicamente lo suyo; los jefes ven además a su equipo directo.",
    ],
  },
  {
    id: "autorizar",
    grupo: "Viáticos",
    titulo: "Autorizar o rechazar solicitudes",
    icono: "check",
    tono: "verde",
    resumen: "Revisa las solicitudes que te tocan y decide: aprobar para que el viaje siga o rechazar con una explicación.",
    donde: "Menú lateral → Estatus (filtro «Requieren mi acción»)",
    aplica: (p) => !!p.autorizar_lte5000 || !!p.autorizar_gt5000,
    pasos: [
      { t: "Abre el folio", d: "Haz clic en la solicitud para ver destinos, hoteles, transportes y totales completos." },
      { t: "Autorizar", d: "Pulsa «Autorizar». Si el viaje supera el monto de Finanzas (por omisión $5,000), después de tu aprobación pasa a Finanzas; si no, queda autorizado de una vez." },
      { t: "Rechazar", d: "Pulsa «Rechazar» y escribe el motivo (es obligatorio). El solicitante lo verá en su detalle." },
      { t: "Hotel con monto manual", d: "Si el folio trae un hotel con monto distinto al convenio, «Autorizar» te muestra cada hotel (tarifa del convenio contra la capturada, diferencia y motivo) y te pide confirmar que lo revisaste." },
      { t: "Aviso de presupuesto", d: "Si el departamento no tiene presupuesto suficiente, el detalle muestra un aviso (en algunos casos el botón queda bloqueado)." },
    ],
    consejos: [
      "El jefe inmediato autoriza solo a las personas que dependen directamente de él; Finanzas autoriza los montos mayores al umbral.",
      "Nadie puede autorizar ni rechazar su propia solicitud: la de un jefe la autoriza su propio jefe.",
    ],
    ojo: ["Una vez autorizada, la solicitud queda lista para comprobar; solo un administrador puede revertirla."],
  },
  {
    id: "revertir",
    grupo: "Viáticos",
    titulo: "Revertir una autorización",
    icono: "escudo",
    tono: "ambar",
    resumen: "Regresa una solicitud autorizada a «Pendiente» cuando fue un error.",
    donde: "Estatus → detalle del folio → «Revertir autorización»",
    aplica: (_p, rol) => rol === "administrador",
    pasos: [
      { t: "Abre el folio autorizado", d: "En Estatus, entra al detalle de la solicitud." },
      { t: "Revertir autorización", d: "Pulsa el botón. Se borran las autorizaciones y la solicitud vuelve a «Pendiente»." },
    ],
    ojo: [
      "No se puede revertir un viaje ya compensado ni uno cuyo hotel ya fue depositado.",
    ],
  },
  {
    id: "comprobar",
    grupo: "Viáticos",
    titulo: "Comprobar tus gastos",
    icono: "recibo",
    tono: "rojo",
    resumen: "Después del viaje, sube las facturas (XML + PDF) de cada concepto hasta cubrir lo que solicitaste.",
    donde: "Menú lateral → Comprobación",
    aplica: (p, rol) => !!p.comprobar && sinAdmin(rol) && rol !== "gestor_vuelos",
    pasos: [
      { t: "Elige tu folio", d: "A la izquierda aparecen tus viajes autorizados con una barra de avance. Arranca en «Pendientes por comprobar»." },
      { t: "Mira tus conceptos", d: "Cada renglón (Hotel, Comida, Uber, Caseta…) muestra lo solicitado, lo comprobado y su estado." },
      { t: "Adjuntar", d: "En el concepto pulsa «Adjuntar» y elige o arrastra juntos el archivo XML y el PDF de la misma factura." },
      { t: "Subir comprobante", d: "Con los dos archivos listos se activa «Subir comprobante». El monto se toma del total del XML." },
      { t: "Vales", d: "Los vales se comprueban con una sola foto o PDF (JPG, PNG o PDF); no llevan XML." },
      { t: "Seguimiento", d: "En «Facturas cargadas» ves lo subido y puedes eliminar un comprobante (el monto se revierte). Cuando todo queda cubierto el folio pasa a «Comprobado»." },
      { t: "Gasto extra", d: "Si ya cubriste un concepto y tienes otra factura mayor, usa «Gasto extra»: se guarda aparte y Finanzas decide si se reembolsa." },
      { t: "Depósito sobrante", d: "Si te sobró dinero, devuélvelo y sube la ficha de depósito con su monto en «Depósito sobrante»: cuenta como comprobado." },
      { t: "Saldo a favor", d: "Debajo de los totales verás tu «Saldo a favor» (lo gastado de más) y si Finanzas ya decidió reembolsarlo." },
    ],
    consejos: [
      "El nombre del PDF debe contener el UUID (folio fiscal) del XML; si el archivo viene con otro nombre, renómbralo antes de subirlo.",
      "La gasolina no se comprueba.",
      "Si algo no cumple, no se guarda nada y el mensaje te explica qué corregir.",
    ],
    ojo: [
      "Solo se aceptan facturas emitidas en el mes en curso o en el mes anterior.",
      "La factura debe estar a nombre de tu sociedad; las casetas siempre se facturan a TRANSPORTES DE PERSONAL Y MERCANCIA (RFC DCK150601XY1).",
      "El mismo XML no puede usarse dos veces en todo el portal y no se aceptan facturas canceladas ante el SAT.",
      "Se rechazan facturas con alcohol, tabaco o artículos de higiene personal.",
      "Un viaje ya compensado queda cerrado: no admite más cambios.",
    ],
  },
  {
    id: "comprobar-gestor",
    grupo: "Viáticos",
    titulo: "Comprobar vuelos (gestión de boletos)",
    icono: "avion",
    tono: "azul",
    resumen: "Quien gestiona los vuelos carga solamente los comprobantes del concepto «Avión» de todos los viajes.",
    donde: "Menú lateral → Comprobación",
    aplica: (_p, rol) => rol === "gestor_vuelos",
    pasos: [
      { t: "Elige el folio", d: "Verás los viajes autorizados de todos los usuarios." },
      { t: "Solo «Avión»", d: "De cada viaje solo puedes comprobar el concepto Avión; los demás conceptos no te aparecen." },
      { t: "Adjuntar XML y PDF", d: "Sube el XML y el PDF de la factura del boleto, igual que en cualquier comprobación." },
    ],
  },
  {
    id: "validar",
    grupo: "Viáticos",
    titulo: "Validar facturas (Compras Corporativas)",
    icono: "sello",
    tono: "morado",
    resumen: "Revisa que las facturas de los viajes ya comprobados sean reales y deja observaciones cuando haga falta.",
    donde: "Menú lateral → Comprobación (arranca en «Por validar»)",
    aplica: (p) => !!p.validar_comprobacion,
    pasos: [
      { t: "Abre un folio por validar", d: "Solo aparecen los viajes comprobados al 100 %, con el nombre de su dueño." },
      { t: "Revisa cada concepto", d: "Abre las facturas cargadas y verifica que sean correctas." },
      { t: "Marca «Validado»", d: "Con la casilla confirmas el concepto. Cuando todos están validados, el folio muestra ✓ y la insignia «Validado por Compras»." },
      { t: "Nota", d: "Si algo no te convence, escribe una observación en «Nota» (se guarda al salir del campo o con Enter). El usuario recibe aviso." },
      { t: "Atajo desde Estatus", d: "Doble clic en un folio «Comprobado» te lleva directo a validarlo." },
    ],
    ojo: ["Compras no sube ni elimina facturas. Si el usuario agrega una factura nueva a un concepto ya validado, la validación se reinicia."],
  },
  {
    id: "revisar-monto",
    grupo: "Viáticos",
    titulo: "Revisar hoteles con monto manual (campanita)",
    icono: "campana",
    tono: "ambar",
    resumen: "Cuando alguien captura una tarifa de hotel distinta al convenio, Compras recibe un aviso para aceptarla o rechazarla.",
    donde: "Campanita 🔔 en el encabezado",
    aplica: (p) => !!p.revisar_monto_manual,
    pasos: [
      { t: "Mira la campanita", d: "El número indica cuántas revisiones están pendientes (también se muestran las resueltas hoy)." },
      { t: "Abre una revisión", d: "Verás quién la pidió, el hotel, las fechas, la tarifa del convenio contra la capturada, la diferencia, el total de la estancia y el motivo." },
      { t: "Aceptar o rechazar", d: "Decide con «Aceptar» o «Rechazar». Al rechazar, el comentario es obligatorio." },
    ],
    consejos: ["La decisión de una persona de Compras vale para todos y queda visible en el detalle del folio."],
  },
  {
    id: "compensar",
    grupo: "Viáticos",
    titulo: "Compensar el viaje (cierre y reembolso)",
    icono: "monedas",
    tono: "verde",
    resumen: "Cierra un viaje comprobado y validado, y decide si se reembolsa lo que el empleado gastó de más.",
    donde: "Estatus → detalle del folio → «Compensar viaje», o el aviso en Comprobación",
    aplica: (p) => !!p.compensar_viaje,
    pasos: [
      { t: "Cuándo se puede", d: "Cuando el folio está comprobado al 100 % y validado por Compras." },
      { t: "Abre «Compensar viaje»", d: "Verás por concepto lo solicitado, lo comprobado y lo gastado de más." },
      { t: "Decide", d: "Elige reembolsar (hasta el monto del excedente) o no reembolsar. Si hay excedente, el comentario es obligatorio." },
      { t: "Confirma", d: "El viaje queda cerrado y con la insignia «Compensado»." },
    ],
    ojo: ["Un viaje compensado ya no admite cambios: no se suben ni quitan comprobantes y no se revierten autorizaciones."],
  },
  {
    id: "reportes",
    grupo: "Viáticos",
    titulo: "Reportes y exportación a Excel",
    icono: "grafica",
    tono: "azul",
    resumen: "Consulta los viáticos con filtros y descárgalos a Excel; incluye el análisis de gasto por concepto.",
    donde: "Menú lateral → Reportes",
    aplica: (p) => !!p.ver_reportes,
    pasos: [
      { t: "Filtra", d: "Elige fechas, estatus y demás filtros para acotar la información." },
      { t: "Exportar Excel", d: "Si tu perfil lo permite, el botón «Exportar Excel» descarga lo que estás viendo." },
      { t: "Gasto por concepto", d: "En la pestaña «Gasto por concepto» agrupas por concepto, usuario, sociedad o mes y eliges si ver lo solicitado o lo comprobado. Incluye gráfica y ranking de quién gasta más." },
    ],
    consejos: ["Los reportes respetan tu alcance: un jefe solo ve a su equipo; Finanzas y Compras ven todo."],
  },

  // ───────────────────────── Administración ─────────────────────────
  {
    id: "preregistros",
    grupo: "Administración",
    titulo: "Pre-Registros: habilitar a quien va a viajar",
    icono: "buzon",
    tono: "morado",
    resumen: "Las cuentas nuevas necesitan un jefe asignado y su autorización antes de poder solicitar viáticos.",
    donde: "Menú lateral → Pre-Registros (el número indica pendientes)",
    aplica: (p) => !!p.gestionar_preregistros || !!p.autorizar_lte5000,
    pasos: [
      { t: "Finanzas y administración: asignar jefe", d: "Ves todas las cuentas nuevas con su banco, CLABE y carátula. Pulsa «Ver carátula» y revisa si la CLABE coincide con el documento. Elige a su jefe inmediato; él recibe un correo." },
      { t: "Jefe inmediato: habilitar", d: "En tus colaboradores directos pulsa «Habilitar para viajar»; si hace falta, «Bloquear» los deja sin poder solicitar de nuevo." },
      { t: "Resultado", d: "Al habilitarse, la persona ya puede crear solicitudes. Todos los cambios quedan en la bitácora." },
    ],
    ojo: ["Finanzas asigna al jefe pero no puede habilitar; un jefe solo habilita a quienes dependen de él. Los datos bancarios solo los ve Finanzas/administración."],
  },
  {
    id: "convenios",
    grupo: "Administración",
    titulo: "Convenios con hoteles",
    icono: "hotel",
    tono: "rojo",
    resumen: "Mantén las tarifas negociadas: lo que captures aquí es lo que se ofrece al solicitar viáticos.",
    donde: "Menú lateral → Convenios",
    aplica: (p) => !!p.gestionar_convenios,
    pasos: [
      { t: "Consulta", d: "Filtra por búsqueda, destino, año y estatus (Vigentes, Históricos o En baja)." },
      { t: "Alta y modificación", d: "Captura año, destino y estado, hotel, tarifa sencilla y doble por noche, proveedor, contacto, teléfono, correo y dirección. El portal avisa si el hotel ya existe para ese destino y año." },
      { t: "Dar de baja", d: "Con «Dar de baja» y un motivo, el convenio deja de ofrecerse. No se borra: puedes «Reactivar» después." },
      { t: "Carga masiva", d: "Con «Descargar plantilla» y «Cargar Excel» subes muchos convenios de una vez; ves una vista previa (Nuevo / Se actualiza / Error) antes de guardar." },
    ],
    consejos: [
      "Solo los convenios vigentes del año en curso aparecen al solicitar; los de años anteriores quedan como historial.",
      "Cada movimiento queda en el historial del convenio.",
    ],
  },
  {
    id: "presupuestos",
    grupo: "Administración",
    titulo: "Presupuestos por departamento",
    icono: "cartera",
    tono: "verde",
    resumen: "Asigna una bolsa de dinero a cada departamento por periodo y ve cuánto se ha usado.",
    donde: "Menú lateral → Presupuestos",
    aplica: (p) => !!p.gestionar_presupuestos,
    pasos: [
      { t: "Departamentos", d: "Agrega, renombra o desactiva departamentos. Cada usuario pertenece a uno (se asigna en Usuarios)." },
      { t: "Asignar presupuesto", d: "Pulsa «Asignar presupuesto»: elige el departamento, el rango de fechas (por omisión un mes) y el monto." },
      { t: "Consulta", d: "En «Presupuesto vigente hoy» ves lo ejercido, lo disponible y lo comprobado; «Ver folios» muestra qué solicitudes consumen la bolsa." },
      { t: "Renovar", d: "«Renovar» propone el periodo siguiente con el mismo monto." },
      { t: "Historial", d: "Todos los presupuestos anteriores y sus cambios quedan en «Historial de presupuestos»." },
    ],
    consejos: ["El monto se descuenta cuando una solicitud queda autorizada y se regresa si se rechaza o revierte."],
    ojo: ["Los periodos de un mismo departamento no pueden empalmarse."],
  },
  {
    id: "pagos",
    grupo: "Administración",
    titulo: "Pagos pendientes de hotel",
    icono: "banco",
    tono: "azul",
    resumen: "El corte semanal: a quién depositar el hospedaje, cuánto y cómo registrar que ya se pagó.",
    donde: "Menú lateral → Pagos pendientes",
    aplica: (p) => !!p.pagos_pendientes,
    pasos: [
      { t: "Revisa el corte", d: "Se agrupa por persona con su banco, CLABE (con botón para copiarla), total y el desglose por folio y hotel. Con las flechas ves cortes anteriores o siguientes." },
      { t: "Atrasados", d: "Las estancias que ya iniciaron y no se han pagado aparecen marcadas como «Atrasado»." },
      { t: "Exportar TXT", d: "Genera el archivo de pago masivo con una línea por persona. Quien no tiene CLABE válida se deja fuera y se te avisa." },
      { t: "Marcar pagado", d: "Captura la fecha de pago, la referencia (obligatoria) y notas. Puedes desmarcar estancias que no se pagaron." },
      { t: "Historial y deshacer", d: "En el historial consultas depósitos por fecha, exportas a Excel y, si hubo un error, usas «Deshacer»." },
    ],
    ojo: ["El formato del TXT todavía es provisional: no lo envíes al banco hasta que se confirme el layout oficial."],
  },
  {
    id: "usuarios",
    grupo: "Administración",
    titulo: "Usuarios",
    icono: "usuarios",
    tono: "rojo",
    resumen: "Da de alta personas, cambia su rol, sociedad y jefe, y desactiva a quien ya no debe entrar.",
    donde: "Menú lateral → Usuarios",
    aplica: (p) => !!p.gestionar_usuarios,
    pasos: [
      { t: "Nuevo usuario", d: "Pulsa «Nuevo usuario» y captura nombre, correo, RFC, contraseña, rol, sociedad, jefe inmediato y departamento." },
      { t: "Editar", d: "Con el lápiz cambias sus datos (rol, sociedad, jefe, departamento). Si dejas la contraseña vacía, se conserva la actual." },
      { t: "Autorizado para viajar", d: "Esta casilla controla si la persona puede crear solicitudes (útil con las cuentas de Pre-Registro)." },
      { t: "Cuenta para depósitos", d: "Registra su banco y CLABE (se validan y se guardan cifradas) para los depósitos de hotel." },
      { t: "Desactivar", d: "Para dar de baja apaga el interruptor «Activo». Nunca se elimina a nadie: así se conserva todo su historial." },
    ],
    ojo: [
      "Un usuario desactivado pierde el acceso al instante y no puede recuperar contraseña.",
      "Solo un administrador puede modificar cuentas de administrador.",
    ],
  },
  {
    id: "permisos",
    grupo: "Administración",
    titulo: "Permisos por rol",
    icono: "escudo",
    tono: "morado",
    resumen: "Decide qué puede hacer cada tipo de usuario en el portal.",
    donde: "Menú lateral → Permisos",
    aplica: (p) => !!p.configurar_permisos,
    pasos: [
      { t: "Revisa la tabla", d: "Cada fila es un módulo o función (solicitar, autorizar, ver reportes, gestionar convenios…) y cada columna un rol." },
      { t: "Activa o desactiva", d: "Enciende o apaga los interruptores según corresponda." },
      { t: "Guardar cambios", d: "Pulsa «Guardar cambios»: los permisos se aplican de inmediato." },
    ],
    ojo: ["Quitar un permiso oculta de inmediato las pantallas relacionadas a ese rol. Cuida no dejar a nadie sin quien autorice."],
  },
  {
    id: "configuracion",
    grupo: "Administración",
    titulo: "Configuración del portal",
    icono: "engrane",
    tono: "gris",
    resumen: "Los parámetros generales: montos, correos, sociedades, roles, reglas de facturas y almacenamiento.",
    donde: "Menú lateral → Configuración",
    aplica: (p) => !!p.configurar_montos,
    pasos: [
      { t: "Montos y reglas", d: "Monto diario de comida, monto a partir del cual interviene Finanzas, día de depósito, días para considerar una comprobación atrasada y los candados opcionales (hotel manual, presupuesto). Pulsa Guardar." },
      { t: "Sociedades y roles", d: "Agrega o edita sociedades (con su RFC y datos fiscales) y crea roles nuevos con «Agregar rol»." },
      { t: "Correo y alertas", d: "Configura el servidor de correo y prueba el envío. En «Alertas del flujo de viáticos» enciendes los avisos automáticos y eliges un buzón de pruebas." },
      { t: "Productos no permitidos", d: "Edita las palabras que hacen que una factura se rechace (alcohol, tabaco, higiene personal)." },
      { t: "Almacenamiento e integración", d: "Consulta dónde se guardan las facturas y la conexión con SAP." },
      { t: "Bitácora", d: "Revisa el registro de movimientos y de correos enviados." },
    ],
    ojo: ["Estos cambios afectan a todos los usuarios; hazlos con calma y avisa al equipo."],
  },
];

export const NOMBRES_ROL: Record<string, { titulo: string; frase: string }> = {
  usuario: { titulo: "Colaborador", frase: "Pides tus viáticos, los sigues y compruebas tus gastos." },
  jefe_inmediato: { titulo: "Jefe inmediato", frase: "Autorizas los viajes de tu equipo y habilitas a quien va a viajar." },
  gestor_vuelos: { titulo: "Gestión de vuelos", frase: "Cargas los comprobantes de avión de todos los viajes." },
  finanzas: { titulo: "Finanzas", frase: "Autorizas montos altos, pagas hoteles, compensas viajes y controlas presupuestos." },
  compras_corporativas: { titulo: "Compras Corporativas", frase: "Validas facturas, revisas hoteles con monto manual y administras convenios." },
  administrador: { titulo: "Administrador", frase: "Administras usuarios, permisos, configuración y casi todo el portal." },
};

export type PasoFlujo = { id: string; titulo: string; quien: string; icono: IconoManual; participa: (p: Permisos, rol: string) => boolean };

/** Recorrido de un viaje, de principio a fin; se resaltan las etapas donde participa quien lee el manual. */
export const FLUJO: PasoFlujo[] = [
  { id: "solicitar", titulo: "Solicitud", quien: "Colaborador", icono: "avion", participa: (p, r) => !!p.solicitar && sinAdmin(r) },
  { id: "autorizar", titulo: "Autorización", quien: "Jefe y, si el monto es alto, Finanzas", icono: "check", participa: (p) => !!p.autorizar_lte5000 || !!p.autorizar_gt5000 },
  { id: "comprobar", titulo: "Comprobación", quien: "Colaborador (XML + PDF)", icono: "recibo", participa: (p, r) => (!!p.comprobar && sinAdmin(r)) },
  { id: "validar", titulo: "Validación", quien: "Compras Corporativas", icono: "sello", participa: (p) => !!p.validar_comprobacion },
  { id: "compensar", titulo: "Compensación", quien: "Finanzas / Compras", icono: "monedas", participa: (p) => !!p.compensar_viaje },
];

export const ESTADOS: { nombre: string; texto: string; bg: string; fg: string }[] = [
  { nombre: "Pendiente", texto: "Esperando la decisión de quien autoriza.", bg: "#FEF3C7", fg: "#B45309" },
  { nombre: "Autorizado", texto: "Aprobado: ya puedes viajar y después comprobar.", bg: "#DBEAFE", fg: "#1D4ED8" },
  { nombre: "Comprobado", texto: "Todos los gastos tienen su factura.", bg: "#D8F3DC", fg: "#2D6A4F" },
  { nombre: "Validado por Compras", texto: "Compras revisó que las facturas son correctas.", bg: "#BBF7D0", fg: "#14532D" },
  { nombre: "Compensado", texto: "Viaje cerrado; ya se resolvió cualquier reembolso.", bg: "#EDE9FE", fg: "#6D28D9" },
  { nombre: "Rechazado", texto: "No se aprobó; en el detalle está el motivo.", bg: "#FEE9EA", fg: "#E30613" },
];

export const GLOSARIO: { t: string; d: string }[] = [
  { t: "Folio", d: "El número único de tu solicitud, por ejemplo #0045. Con él identificas el viaje en todo el portal." },
  { t: "Comprobar", d: "Demostrar en qué gastaste el dinero subiendo las facturas de cada concepto." },
  { t: "XML y PDF", d: "Los dos archivos de una factura. El XML tiene los datos fiscales (de ahí sale el monto) y el PDF es su versión impresa." },
  { t: "UUID", d: "El folio fiscal de la factura (una clave larga con guiones). Va dentro del XML y debe aparecer en el nombre del PDF." },
  { t: "Sociedad", d: "La empresa del grupo a la que perteneces. Tus facturas deben salir a nombre de ella." },
  { t: "Compensar", d: "Cerrar el viaje y decidir si se reembolsa lo que gastaste de más." },
  { t: "Gasto extra", d: "Una factura que rebasa lo solicitado; se guarda aparte para que Finanzas decida." },
  { t: "Convenio", d: "Tarifa negociada con un hotel que se ofrece automáticamente al solicitar." },
  { t: "Umbral de Finanzas", d: "Monto a partir del cual, además del jefe, debe autorizar Finanzas (por omisión $5,000)." },
];

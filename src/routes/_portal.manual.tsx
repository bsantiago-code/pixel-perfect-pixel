import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle, BarChart3, Bell, BookOpen, Building2, CheckCircle2, ChevronRight, Coins, Inbox,
  KeyRound, Landmark, LayoutDashboard, Lightbulb, ListChecks, MapPin, Plane, Printer, ReceiptText,
  Search, Settings, ShieldCheck, Stamp, UserPlus, Users, Wallet,
} from "lucide-react";
import { useAuth } from "@/lib/auth";
import {
  ESTADOS, FLUJO, GLOSARIO, NOMBRES_ROL, SECCIONES,
  type Grupo, type IconoManual, type Seccion, type Tono,
} from "@/lib/manual";

export const Route = createFileRoute("/_portal/manual")({
  head: () => ({ meta: [{ title: "Manual de usuario — CKL" }] }),
  component: Manual,
});

const ICONOS: Record<IconoManual, React.ComponentType<{ size?: number; className?: string }>> = {
  llave: KeyRound, "usuario-mas": UserPlus, inicio: LayoutDashboard, libro: BookOpen, avion: Plane,
  lista: ListChecks, check: CheckCircle2, recibo: ReceiptText, sello: Stamp, monedas: Coins,
  campana: Bell, grafica: BarChart3, hotel: Building2, cartera: Wallet, banco: Landmark,
  usuarios: Users, escudo: ShieldCheck, engrane: Settings, buzon: Inbox,
};

const TONOS: Record<Tono, { bg: string; fg: string; borde: string }> = {
  rojo: { bg: "#FEE9EA", fg: "#E30613", borde: "#E30613" },
  azul: { bg: "#DBEAFE", fg: "#1D4ED8", borde: "#3B82F6" },
  verde: { bg: "#D8F3DC", fg: "#2D6A4F", borde: "#40A06B" },
  ambar: { bg: "#FEF3C7", fg: "#B45309", borde: "#F59E0B" },
  morado: { bg: "#EDE9FE", fg: "#6D28D9", borde: "#8B5CF6" },
  gris: { bg: "#F1F3F5", fg: "#495057", borde: "#868E96" },
};

const GRUPOS: { id: Grupo; titulo: string; texto: string }[] = [
  { id: "General", titulo: "Para todos", texto: "Lo básico que usa cualquier persona del portal." },
  { id: "Viáticos", titulo: "Tus viáticos", texto: "El ciclo de un viaje: pedir, autorizar, comprobar y cerrar." },
  { id: "Administración", titulo: "Administración", texto: "Herramientas de gestión que tu perfil tiene habilitadas." },
];

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

function Manual() {
  const { user, role } = useAuth();
  const [q, setQ] = useState("");
  const [activa, setActiva] = useState("");

  const permisos = useMemo(() => role?.permisos ?? {}, [role]);
  const rolNombre = role?.nombre ?? "";
  const info = NOMBRES_ROL[rolNombre] ?? {
    titulo: rolNombre ? rolNombre.replace(/_/g, " ") : "Usuario",
    frase: "Aquí está todo lo que tu perfil puede hacer en el portal.",
  };

  // El Pre-Registro solo le sirve a quien aún está «No Autorizado para Viajar»; el resto ya tiene su cuenta.
  const esperaAutorizacion = user?.autorizado_viajar === false;
  const mias = useMemo(
    () => SECCIONES.filter((s) => s.aplica(permisos, rolNombre) && (s.id !== "pre-registro" || esperaAutorizacion)),
    [permisos, rolNombre, esperaAutorizacion],
  );
  const visibles = useMemo(() => {
    const t = norm(q.trim());
    if (!t) return mias;
    return mias.filter((s) =>
      norm([s.titulo, s.resumen, s.donde, ...s.pasos.map((p) => `${p.t} ${p.d}`), ...(s.consejos ?? []), ...(s.ojo ?? [])].join(" ")).includes(t),
    );
  }, [mias, q]);

  // Resalta en el índice la sección que se está leyendo.
  useEffect(() => {
    const obs = new IntersectionObserver(
      (es) => {
        const v = es.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        if (v) setActiva(v.target.id.replace("sec-", ""));
      },
      { rootMargin: "-10% 0px -70% 0px" },
    );
    visibles.forEach((s) => {
      const el = document.getElementById(`sec-${s.id}`);
      if (el) obs.observe(el);
    });
    return () => obs.disconnect();
  }, [visibles]);

  const ir = (id: string) => document.getElementById(`sec-${id}`)?.scrollIntoView({ behavior: "smooth", block: "start" });

  return (
    <div className="space-y-6">
      {/* Portada */}
      <section
        className="relative overflow-hidden rounded-2xl p-6 text-white sm:p-8 print:rounded-none"
        style={{ background: "linear-gradient(120deg, #E30613 0%, #B30510 55%, #7A0309 100%)" }}
      >
        <div className="pointer-events-none absolute -right-10 -top-10 h-48 w-48 rounded-full bg-white/10" />
        <div className="pointer-events-none absolute -bottom-16 right-24 h-40 w-40 rounded-full bg-white/10" />
        <div className="relative flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl">
            <div className="inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-1 text-xs font-semibold tracking-wide">
              <BookOpen size={14} /> MANUAL DE USUARIO · PORTAL DE VIÁTICOS CKL
            </div>
            <h1 className="mt-3 text-2xl font-bold sm:text-3xl">Hola, {user?.nombre?.split(" ")[0] ?? ""} 👋</h1>
            <p className="mt-2 text-sm text-white/90 sm:text-base">
              Esta guía muestra paso a paso <b>solo lo que puedes hacer</b> con tu perfil de{" "}
              <b>{info.titulo}</b>. {info.frase}
            </p>
          </div>
          <button
            onClick={() => window.print()}
            className="inline-flex items-center gap-2 rounded-lg bg-white px-4 py-2 text-sm font-semibold text-[#B30510] shadow-sm hover:bg-white/90 print:hidden"
          >
            <Printer size={16} /> Imprimir / guardar PDF
          </button>
        </div>
        <div className="relative mt-5 flex flex-wrap gap-2 text-xs">
          <Dato n={mias.length} t={mias.length === 1 ? "función para ti" : "funciones para ti"} />
          <Dato n={mias.reduce((a, s) => a + s.pasos.length, 0)} t="pasos explicados" />
        </div>
      </section>

      {/* Recorrido de un viaje */}
      <section className="ckl-card p-5 print:break-inside-avoid">
        <h2 className="text-base font-semibold">El camino de un viaje</h2>
        <p className="text-sm text-muted-foreground">
          Así avanza una solicitud. Las etapas en rojo son en las que <b>tú participas</b>.
        </p>
        <ol className="mt-4 grid gap-3 sm:grid-cols-5">
          {FLUJO.map((f, i) => {
            const Ico = ICONOS[f.icono];
            const yo = f.participa(permisos, rolNombre);
            return (
              <li
                key={f.id}
                className="relative rounded-xl border p-3 text-center"
                style={{
                  borderColor: yo ? "#E30613" : "var(--color-border)",
                  background: yo ? "#FEE9EA" : "var(--color-card)",
                  opacity: yo ? 1 : 0.7,
                }}
              >
                <div
                  className="mx-auto flex h-10 w-10 items-center justify-center rounded-full text-white"
                  style={{ background: yo ? "#E30613" : "#9CA3AF" }}
                >
                  <Ico size={18} />
                </div>
                <div className="mt-2 text-xs font-bold" style={{ color: yo ? "#B30510" : undefined }}>
                  {i + 1}. {f.titulo}
                </div>
                <div className="mt-0.5 text-[11px] text-muted-foreground">{f.quien}</div>
                {i < FLUJO.length - 1 && (
                  <ChevronRight size={16} className="absolute -right-3 top-1/2 hidden -translate-y-1/2 text-muted-foreground sm:block print:hidden" />
                )}
              </li>
            );
          })}
        </ol>
      </section>

      <div className="grid gap-6 lg:grid-cols-[250px_minmax(0,1fr)]">
        {/* Índice */}
        <aside className="print:hidden">
          <div className="space-y-3 lg:sticky lg:top-4">
            <div className="relative">
              <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <input
                className="ckl-input pl-9"
                placeholder="Buscar en el manual…"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                aria-label="Buscar en el manual"
              />
            </div>
            <nav className="ckl-card max-h-[60vh] space-y-3 overflow-y-auto p-3 text-sm" aria-label="Índice del manual">
              {GRUPOS.map((g) => {
                const lista = visibles.filter((s) => s.grupo === g.id);
                if (lista.length === 0) return null;
                return (
                  <div key={g.id}>
                    <div className="px-2 pb-1 text-[11px] font-bold uppercase tracking-wide text-muted-foreground">{g.titulo}</div>
                    {lista.map((s) => {
                      const Ico = ICONOS[s.icono];
                      const on = activa === s.id;
                      return (
                        <button
                          key={s.id}
                          onClick={() => ir(s.id)}
                          className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-secondary"
                          style={on ? { background: TONOS[s.tono].bg, color: TONOS[s.tono].fg, fontWeight: 600 } : undefined}
                        >
                          <Ico size={14} className="shrink-0" />
                          <span className="truncate">{s.titulo}</span>
                        </button>
                      );
                    })}
                  </div>
                );
              })}
              <div className="border-t pt-2">
                <button onClick={() => ir("estados")} className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-secondary">
                  <ListChecks size={14} /> Estados de una solicitud
                </button>
                <button onClick={() => ir("glosario")} className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-secondary">
                  <BookOpen size={14} /> Glosario
                </button>
              </div>
            </nav>
          </div>
        </aside>

        {/* Contenido */}
        <div className="min-w-0 space-y-8">
          {visibles.length === 0 && (
            <div className="ckl-card p-8 text-center text-sm text-muted-foreground">
              No encontramos nada con «{q}». Prueba con otra palabra, por ejemplo «factura», «hotel» o «contraseña».
            </div>
          )}

          {GRUPOS.map((g) => {
            const lista = visibles.filter((s) => s.grupo === g.id);
            if (lista.length === 0) return null;
            return (
              <div key={g.id} className="space-y-4">
                <div>
                  <h2 className="text-xl font-bold">{g.titulo}</h2>
                  <p className="text-sm text-muted-foreground">{g.texto}</p>
                </div>
                {lista.map((s) => (
                  <Tarjeta key={s.id} s={s} />
                ))}
              </div>
            );
          })}

          <section id="sec-estados" className="scroll-mt-4 space-y-3">
            <h2 className="text-xl font-bold">Estados de una solicitud</h2>
            <p className="text-sm text-muted-foreground">Las etiquetas de colores que verás en Estatus y qué significa cada una.</p>
            <div className="grid gap-3 sm:grid-cols-2">
              {ESTADOS.map((e) => (
                <div key={e.nombre} className="ckl-card flex items-start gap-3 p-4 print:break-inside-avoid">
                  <span className="ckl-badge shrink-0" style={{ background: e.bg, color: e.fg }}>{e.nombre}</span>
                  <p className="text-sm">{e.texto}</p>
                </div>
              ))}
            </div>
          </section>

          <section id="sec-glosario" className="scroll-mt-4 space-y-3">
            <h2 className="text-xl font-bold">Glosario</h2>
            <p className="text-sm text-muted-foreground">Palabras que se usan en el portal, explicadas sin tecnicismos.</p>
            <dl className="ckl-card divide-y">
              {GLOSARIO.map((g) => (
                <div key={g.t} className="grid gap-1 p-4 sm:grid-cols-[180px_1fr] print:break-inside-avoid">
                  <dt className="font-semibold">{g.t}</dt>
                  <dd className="text-sm text-muted-foreground">{g.d}</dd>
                </div>
              ))}
            </dl>
          </section>

          <p className="rounded-lg bg-secondary p-4 text-center text-sm print:hidden">
            ¿Algo no quedó claro? Consulta también <b>Políticas y Manuales</b> en el menú lateral o pregunta a tu jefe inmediato o al equipo de Finanzas.
          </p>
        </div>
      </div>
    </div>
  );
}

function Dato({ n, t }: { n: number; t: string }) {
  return (
    <span className="inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-1.5">
      <b className="text-base">{n}</b> {t}
    </span>
  );
}

function Tarjeta({ s }: { s: Seccion }) {
  const Ico = ICONOS[s.icono];
  const c = TONOS[s.tono];
  return (
    <article
      id={`sec-${s.id}`}
      className="ckl-card scroll-mt-4 overflow-hidden print:break-inside-avoid"
      style={{ borderLeft: `5px solid ${c.borde}` }}
    >
      <header className="flex flex-wrap items-start gap-4 p-5">
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl" style={{ background: c.bg, color: c.fg }}>
          <Ico size={24} />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="text-lg font-bold">{s.titulo}</h3>
          <p className="mt-0.5 text-sm text-muted-foreground">{s.resumen}</p>
          <span className="mt-2 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium" style={{ background: c.bg, color: c.fg }}>
            <MapPin size={12} /> {s.donde}
          </span>
        </div>
      </header>

      <ol className="space-y-0 px-5 pb-2">
        {s.pasos.map((p, i) => (
          <li key={p.t} className="relative flex gap-4 pb-5 last:pb-3">
            {i < s.pasos.length - 1 && <span className="absolute left-[15px] top-8 h-[calc(100%-1.5rem)] w-0.5" style={{ background: c.bg }} />}
            <span
              className="relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-bold text-white"
              style={{ background: c.borde }}
            >
              {i + 1}
            </span>
            <div className="min-w-0 pt-0.5">
              <div className="font-semibold">{p.t}</div>
              <p className="text-sm text-muted-foreground">{p.d}</p>
            </div>
          </li>
        ))}
      </ol>

      {(s.consejos?.length || s.ojo?.length) && (
        <div className="grid gap-3 px-5 pb-5 md:grid-cols-2">
          {s.consejos?.length ? (
            <div className="rounded-xl border p-3" style={{ background: "#F2FBF5", borderColor: "#B7E4C7" }}>
              <div className="mb-1 flex items-center gap-1.5 text-sm font-bold" style={{ color: "#2D6A4F" }}>
                <Lightbulb size={15} /> Consejos
              </div>
              <ul className="list-disc space-y-1 pl-5 text-sm">
                {s.consejos.map((t) => <li key={t}>{t}</li>)}
              </ul>
            </div>
          ) : null}
          {s.ojo?.length ? (
            <div className="rounded-xl border p-3" style={{ background: "#FFFBEB", borderColor: "#FCD34D" }}>
              <div className="mb-1 flex items-center gap-1.5 text-sm font-bold" style={{ color: "#B45309" }}>
                <AlertTriangle size={15} /> Importante
              </div>
              <ul className="list-disc space-y-1 pl-5 text-sm">
                {s.ojo.map((t) => <li key={t}>{t}</li>)}
              </ul>
            </div>
          ) : null}
        </div>
      )}
    </article>
  );
}

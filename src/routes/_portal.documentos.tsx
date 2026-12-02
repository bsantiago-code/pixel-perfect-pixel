import { createFileRoute } from "@tanstack/react-router";
import { useRef, useState } from "react";
import { BookOpen, Download, Edit2, Eye, FileText, Plus, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth";
import { api } from "@/lib/api";
import { lista, useApiMutation, useDocumentos, type Documento } from "@/lib/queries";
import { showErrorDialog } from "@/components/ErrorDialog";
import { Modal } from "./_portal.solicitar";

export const Route = createFileRoute("/_portal/documentos")({
  head: () => ({ meta: [{ title: "Políticas y Manuales — CKL" }] }),
  component: Documentos,
});

const MAX_MB = 25;
const CATEGORIAS = { manual: "Manual", politica: "Política" } as const;
type Filtro = "todos" | Documento["categoria"];

const tamanoLegible = (b: number) => (b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
const fechaLegible = (iso: string) => {
  const d = new Date(iso.replace(" ", "T"));
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("es-MX", { day: "2-digit", month: "short", year: "numeric" });
};

function Documentos() {
  const { hasPerm } = useAuth();
  const puedeGestionar = hasPerm("gestionar_documentos");
  const { data, isLoading } = useDocumentos();
  const docs = lista(data);
  const [filtro, setFiltro] = useState<Filtro>("todos");
  const [q, setQ] = useState("");
  const [form, setForm] = useState<Documento | "nuevo" | null>(null);

  const retirar = useApiMutation((id: string) => api.del(`/documentos/${id}`), {
    onSuccess: () => toast.success("Documento retirado."),
  });

  const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const visibles = docs.filter(
    (d) =>
      (filtro === "todos" || d.categoria === filtro) &&
      (!q.trim() || norm(`${d.titulo} ${d.descripcion} ${d.archivo_nombre}`).includes(norm(q.trim()))),
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold">
            <BookOpen size={22} /> Políticas y Manuales
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Consulta y descarga el manual de usuario y las políticas corporativas vigentes.
          </p>
        </div>
        {puedeGestionar && (
          <button className="ckl-btn-primary inline-flex items-center gap-2" onClick={() => setForm("nuevo")}>
            <Plus size={16} /> Publicar documento
          </button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="flex gap-1 rounded-lg border p-1" role="tablist">
          {(["todos", "manual", "politica"] as Filtro[]).map((f) => (
            <button
              key={f}
              role="tab"
              aria-selected={filtro === f}
              onClick={() => setFiltro(f)}
              className={`rounded-md px-3 py-1.5 text-sm font-medium ${filtro === f ? "bg-primary text-white" : "hover:bg-secondary"}`}
            >
              {f === "todos" ? "Todos" : f === "manual" ? "Manuales" : "Políticas"}
            </button>
          ))}
        </div>
        <div className="relative min-w-[220px] flex-1">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input
            className="ckl-input pl-9"
            placeholder="Buscar por título o descripción…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            aria-label="Buscar documentos"
          />
        </div>
      </div>

      {isLoading ? (
        <div className="ckl-card p-8 text-center text-sm text-muted-foreground">Cargando…</div>
      ) : visibles.length === 0 ? (
        <div className="ckl-card p-8 text-center text-sm text-muted-foreground">
          {docs.length === 0
            ? "Aún no hay documentos publicados."
            : "No hay documentos que coincidan con tu búsqueda."}
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {visibles.map((d) => (
            <div key={d.id} className="ckl-card flex flex-col gap-3 p-5">
              <div className="flex items-start gap-3">
                <span className="mt-0.5 rounded-lg bg-secondary p-2 text-muted-foreground">
                  <FileText size={20} />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="font-semibold">{d.titulo}</h2>
                    <span
                      className="ckl-badge"
                      style={
                        d.categoria === "manual"
                          ? { background: "#DBEAFE", color: "#1D4ED8" }
                          : { background: "#FEF3C7", color: "#B45309" }
                      }
                    >
                      {CATEGORIAS[d.categoria]}
                    </span>
                  </div>
                  {d.descripcion && <p className="mt-1 text-sm text-muted-foreground">{d.descripcion}</p>}
                  <p className="mt-2 truncate text-xs text-muted-foreground">
                    {d.archivo_nombre} · {tamanoLegible(d.tamano)} · Actualizado {fechaLegible(d.updated_at)}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {/\.pdf$/i.test(d.archivo_nombre) && (
                  <a className="ckl-btn-outline inline-flex items-center gap-1.5" href={`/api/documentos/${d.id}/archivo`} target="_blank" rel="noreferrer">
                    <Eye size={15} /> Ver
                  </a>
                )}
                <a className="ckl-btn-outline inline-flex items-center gap-1.5" href={`/api/documentos/${d.id}/archivo?descargar=1`}>
                  <Download size={15} /> Descargar
                </a>
                {puedeGestionar && (
                  <span className="ml-auto flex gap-1">
                    <button className="rounded p-2 hover:bg-secondary" title="Editar" aria-label={`Editar ${d.titulo}`} onClick={() => setForm(d)}>
                      <Edit2 size={15} />
                    </button>
                    <button
                      className="rounded p-2 text-primary hover:bg-secondary"
                      title="Retirar"
                      aria-label={`Retirar ${d.titulo}`}
                      onClick={() => {
                        if (window.confirm(`¿Retirar "${d.titulo}"? Dejará de estar disponible para todos.`)) retirar.mutate(d.id);
                      }}
                    >
                      <Trash2 size={15} />
                    </button>
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {form && <DocumentoForm doc={form === "nuevo" ? null : form} onClose={() => setForm(null)} />}
    </div>
  );
}

function DocumentoForm({ doc, onClose }: { doc: Documento | null; onClose: () => void }) {
  const [titulo, setTitulo] = useState(doc?.titulo ?? "");
  const [categoria, setCategoria] = useState<Documento["categoria"]>(doc?.categoria ?? "manual");
  const [descripcion, setDescripcion] = useState(doc?.descripcion ?? "");
  const [archivo, setArchivo] = useState<File | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const guardar = useApiMutation(
    (fd: FormData) => (doc ? api.put(`/documentos/${doc.id}`, fd) : api.post("/documentos", fd)),
    {
      onSuccess: () => {
        toast.success(doc ? "Documento actualizado." : "Documento publicado.");
        onClose();
      },
    },
  );

  const enviar = () => {
    if (!titulo.trim()) return showErrorDialog("Captura el título del documento.");
    if (!doc && !archivo) return showErrorDialog("Adjunta el archivo del documento.");
    if (archivo && archivo.size > MAX_MB * 1024 * 1024) return showErrorDialog(`El archivo excede ${MAX_MB} MB.`);
    const fd = new FormData();
    fd.append("titulo", titulo.trim());
    fd.append("categoria", categoria);
    fd.append("descripcion", descripcion.trim());
    if (archivo) fd.append("archivo", archivo);
    guardar.mutate(fd);
  };

  return (
    <Modal onClose={onClose}>
      <h3 className="mb-4 text-lg font-semibold">{doc ? "Editar documento" : "Publicar documento"}</h3>
      <div className="space-y-3">
        <label className="block">
          <span className="ckl-label">Título</span>
          <input className="ckl-input" value={titulo} maxLength={150} onChange={(e) => setTitulo(e.target.value)} />
        </label>
        <label className="block">
          <span className="ckl-label">Tipo</span>
          <select className="ckl-input" value={categoria} onChange={(e) => setCategoria(e.target.value as Documento["categoria"])}>
            <option value="manual">Manual de usuario</option>
            <option value="politica">Política corporativa</option>
          </select>
        </label>
        <label className="block">
          <span className="ckl-label">Descripción (opcional)</span>
          <textarea className="ckl-input" rows={3} maxLength={500} value={descripcion} onChange={(e) => setDescripcion(e.target.value)} />
        </label>
        <div>
          <span className="ckl-label">{doc ? "Reemplazar archivo (opcional)" : "Archivo"}</span>
          <div className="flex items-center gap-2">
            <button type="button" className="ckl-btn-outline" onClick={() => input.current?.click()}>
              Seleccionar archivo
            </button>
            <span className="min-w-0 truncate text-xs text-muted-foreground">
              {archivo ? archivo.name : doc ? doc.archivo_nombre : "PDF, Word, Excel o PowerPoint · máx. 25 MB"}
            </span>
          </div>
          <input
            ref={input}
            type="file"
            className="hidden"
            aria-label="Seleccionar archivo"
            accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx"
            onChange={(e) => {
              setArchivo(e.target.files?.[0] ?? null);
              e.target.value = "";
            }}
          />
        </div>
      </div>
      <div className="mt-5 flex justify-end gap-2">
        <button className="ckl-btn-ghost" onClick={onClose}>Cancelar</button>
        <button className="ckl-btn-primary" onClick={enviar} disabled={guardar.isPending}>
          {guardar.isPending ? "Guardando…" : doc ? "Guardar" : "Publicar"}
        </button>
      </div>
    </Modal>
  );
}

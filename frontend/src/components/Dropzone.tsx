import { FileText, Upload, X } from "lucide-react";
import { useEffect, useMemo, useState, type DragEvent } from "react";
import { formatSize } from "@/lib/money";

/** Zone de dépôt de fichier (glisser-déposer ou clic), avec aperçu des images. */
export function Dropzone({ id, title, hint, accept, file, onFile }: { id: string; title: string; hint: string; accept?: string; file: File | null; onFile: (f: File | null) => void }) {
  const [over, setOver] = useState(false);
  const preview = useMemo(() => (file && file.type.startsWith("image/") ? URL.createObjectURL(file) : null), [file]);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    const f = e.dataTransfer.files?.[0];
    if (f) onFile(f);
  };
  return (
    <div>
      <label htmlFor={id} className={`dropzone ${over ? "bg-surface" : ""}`} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={onDrop}>
        <span className="mb-2 flex h-10 w-10 items-center justify-center rounded-full border border-line">
          <Upload className="h-4 w-4" aria-hidden="true" />
        </span>
        <span className="text-sm font-medium">{title}</span>
        <span className="text-xs text-ink/80">{hint}</span>
        <input id={id} type="file" accept={accept} className="sr-only" onChange={(e) => onFile(e.target.files?.[0] ?? null)} />
      </label>
      {file && (
        <div className="mt-3 flex w-fit items-center gap-3">
          {preview ? <img src={preview} alt="" className="h-20 w-20 rounded-md object-cover" /> : <span className="flex h-12 w-12 items-center justify-center rounded-md bg-surface"><FileText className="h-5 w-5 text-muted" aria-hidden="true" /></span>}
          <div className="min-w-0">
            <p className="max-w-[220px] truncate text-sm">{file.name}</p>
            <p className="text-xs text-muted">{formatSize(file.size)}</p>
          </div>
          <button type="button" onClick={() => onFile(null)} className="flex min-h-touch min-w-touch items-center justify-center rounded-full hover:bg-surface" aria-label={`Retirer ${file.name}`}>
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}

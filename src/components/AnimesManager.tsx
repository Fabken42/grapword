"use client";

import {
  useEffect,
  useState,
  useCallback,
  useRef,
  type FormEvent,
  type DragEvent,
} from "react";
import Link from "next/link";
import {
  Plus,
  Upload,
  Trash2,
  Film,
  HardDrive,
  FileText,
  ChevronDown,
  ChevronRight,
  Loader2,
  CheckCircle2,
  AlertCircle,
  X,
  FolderArchive,
  BookOpen,
  Sparkles,
} from "lucide-react";
import { parseEpisodeFromFilename } from "@/lib/parsers/filename";
import { formatTimestamp } from "@/lib/parsers/time";

interface AnimeItem {
  _id: string;
  title: string;
  japaneseTitle: string;
  slug: string;
  tags: string[];
  episodeCount: number;
  lineCount: number;
}

interface EpisodeItem {
  _id: string;
  season: number;
  episodeNumber: number;
  title: string;
  sourceFilename: string;
  format: string;
  lineCount: number;
  durationMs: number;
}

interface StatsResponse {
  counts: {
    animes: number;
    episodes: number;
    lines: number;
    bookmarks: number;
  };
  storage: {
    dataBytes: number;
    storageBytes: number;
    indexBytes: number;
    totalUsedBytes: number;
    limitBytes: number;
    usagePercent: number;
    estimatedRemainingEpisodes: number;
  };
}

interface QueuedFile {
  id: string;
  file: File;
  isZip: boolean;
  season: number;
  episodeNumber: number;
}

interface UploadReport {
  importedCount: number;
  replacedCount: number;
  skippedCount: number;
  totalLinesAdded: number;
  errors: Array<{ filename: string; reason: string }>;
}

function formatMB(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function AnimesManager() {
  const [animes, setAnimes] = useState<AnimeItem[]>([]);
  const [stats, setStats] = useState<StatsResponse | null>(null);
  const [loading, setLoading] = useState(true);

  // Novo anime
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newJpTitle, setNewJpTitle] = useState("");
  const [newTags, setNewTags] = useState("");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState("");

  // Upload em lote
  const [targetAnimeId, setTargetAnimeId] = useState("");
  const [defaultSeason, setDefaultSeason] = useState<string>("");
  const [overwrite, setOverwrite] = useState(true);
  const [queuedFiles, setQueuedFiles] = useState<QueuedFile[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState({ done: 0, total: 0 });
  const [uploadReport, setUploadReport] = useState<UploadReport | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Expansão de episódios por anime
  const [expandedAnimeId, setExpandedAnimeId] = useState<string | null>(null);
  const [episodesByAnime, setEpisodesByAnime] = useState<
    Record<string, EpisodeItem[]>
  >({});
  const [loadingEpisodesFor, setLoadingEpisodesFor] = useState<string | null>(
    null
  );

  // Higienização de legendas já salvas (remove rótulos de falante, sons, músicas ♪)
  const [sanitizingAnimeId, setSanitizingAnimeId] = useState<string | null>(
    null
  );
  const [sanitizeBanner, setSanitizeBanner] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);
  const [actionError, setActionError] = useState<string>("");

  const loadData = useCallback(async () => {
    try {
      const [animesRes, statsRes] = await Promise.all([
        fetch("/api/animes"),
        fetch("/api/stats"),
      ]);

      if (animesRes.ok) {
        const data = await animesRes.json();
        const list: AnimeItem[] = data.animes ?? [];
        setAnimes(list);
        setTargetAnimeId((prev) =>
          prev && list.some((a) => a._id === prev) ? prev : (list[0]?._id ?? "")
        );
      } else {
        setActionError("Não foi possível carregar a lista de animes.");
      }
      if (statsRes.ok) {
        setStats(await statsRes.json());
      }
    } catch {
      setActionError("Erro de conexão ao carregar o acervo.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  async function handleCreateAnime(e: FormEvent) {
    e.preventDefault();
    setCreateError("");
    setCreating(true);

    try {
      const tags = newTags
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean);

      const res = await fetch("/api/animes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: newTitle,
          japaneseTitle: newJpTitle,
          tags,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Erro ao criar anime.");
      }

      setNewTitle("");
      setNewJpTitle("");
      setNewTags("");
      setShowCreateForm(false);
      await loadData();
      if (data.anime?._id) {
        setTargetAnimeId(data.anime._id);
      }
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : "Erro inesperado.");
    } finally {
      setCreating(false);
    }
  }

  function addFilesToQueue(fileList: FileList | File[]) {
    const validExt = /\.(srt|ass|ssa|vtt|zip)$/i;
    const incoming = Array.from(fileList).filter((f) => validExt.test(f.name));

    const mapped: QueuedFile[] = incoming.map((file, idx) => {
      const isZip = file.name.toLowerCase().endsWith(".zip");
      const detected = parseEpisodeFromFilename(
        file.name,
        queuedFiles.length + idx + 1
      );
      return {
        id: `${file.name}-${file.size}-${Date.now()}-${idx}`,
        file,
        isZip,
        season:
          defaultSeason !== "" && !Number.isNaN(Number(defaultSeason))
            ? Number(defaultSeason)
            : detected.season,
        episodeNumber: detected.episodeNumber,
      };
    });

    setQueuedFiles((prev) => [...prev, ...mapped]);
    setUploadReport(null);
  }

  function handleDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files?.length) {
      addFilesToQueue(e.dataTransfer.files);
    }
  }

  async function handleUploadAll() {
    if (!targetAnimeId || queuedFiles.length === 0) return;

    setUploading(true);
    setUploadReport(null);

    const report: UploadReport = {
      importedCount: 0,
      replacedCount: 0,
      skippedCount: 0,
      totalLinesAdded: 0,
      errors: [],
    };

    // Envia em lotes pequenos (8 arquivos soltos ou 1 .zip por requisição) para respeitar o limite da Vercel
    const chunks: QueuedFile[][] = [];
    let currentChunk: QueuedFile[] = [];

    for (const item of queuedFiles) {
      if (item.isZip) {
        if (currentChunk.length > 0) {
          chunks.push(currentChunk);
          currentChunk = [];
        }
        chunks.push([item]);
      } else {
        currentChunk.push(item);
        if (currentChunk.length >= 8) {
          chunks.push(currentChunk);
          currentChunk = [];
        }
      }
    }
    if (currentChunk.length > 0) chunks.push(currentChunk);

    setUploadProgress({ done: 0, total: queuedFiles.length });
    let processedCount = 0;
    const failedIds = new Set<string>();

    for (const chunk of chunks) {
      const formData = new FormData();
      formData.append("animeId", targetAnimeId);
      formData.append("overwrite", String(overwrite));
      if (defaultSeason.trim() !== "") {
        formData.append("defaultSeason", defaultSeason.trim());
      }

      const overrides: Record<string, { season: number; episodeNumber: number }> =
        {};

      for (const item of chunk) {
        formData.append("files", item.file);
        if (!item.isZip) {
          overrides[item.file.name] = {
            season: Number.isFinite(item.season) ? Math.max(0, Math.trunc(item.season)) : 1,
            episodeNumber: Number.isFinite(item.episodeNumber)
              ? Math.max(0, Math.trunc(item.episodeNumber))
              : 1,
          };
        }
      }
      formData.append("overrides", JSON.stringify(overrides));

      try {
        const res = await fetch("/api/subtitles/upload", {
          method: "POST",
          body: formData,
        });
        const data = await res.json();

        if (!res.ok) {
          for (const item of chunk) failedIds.add(item.id);
          report.errors.push({
            filename: chunk.map((c) => c.file.name).join(", "),
            reason: data.error || "Falha no envio do lote",
          });
        } else {
          report.importedCount += data.importedCount ?? 0;
          report.replacedCount += data.replacedCount ?? 0;
          report.skippedCount += data.skippedCount ?? 0;
          report.totalLinesAdded += data.totalLinesAdded ?? 0;
          if (Array.isArray(data.errors)) {
            report.errors.push(...data.errors);
          }
        }
      } catch {
        for (const item of chunk) failedIds.add(item.id);
        report.errors.push({
          filename: chunk.map((c) => c.file.name).join(", "),
          reason: "Erro de rede ao enviar lote",
        });
      }

      processedCount += chunk.length;
      setUploadProgress({ done: processedCount, total: queuedFiles.length });
    }

    setUploading(false);
    setUploadReport(report);
    setQueuedFiles((prev) => prev.filter((item) => failedIds.has(item.id)));
    await loadData();

    // Se o anime alvo estiver expandido, atualiza sua lista de episódios
    if (expandedAnimeId === targetAnimeId) {
      await loadEpisodes(targetAnimeId);
    }
  }

  async function loadEpisodes(animeId: string) {
    setLoadingEpisodesFor(animeId);
    try {
      const res = await fetch(`/api/animes/${animeId}`);
      if (res.ok) {
        const data = await res.json();
        setEpisodesByAnime((prev) => ({
          ...prev,
          [animeId]: data.episodes ?? [],
        }));
      }
    } finally {
      setLoadingEpisodesFor(null);
    }
  }

  async function toggleExpandAnime(animeId: string) {
    if (expandedAnimeId === animeId) {
      setExpandedAnimeId(null);
      return;
    }
    setExpandedAnimeId(animeId);
    await loadEpisodes(animeId);
  }

  async function deleteEpisode(animeId: string, episodeId: string) {
    if (!confirm("Remover este episódio e todas as suas falas?")) return;
    setActionError("");
    try {
      const res = await fetch(`/api/episodes/${episodeId}`, { method: "DELETE" });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "Erro ao remover episódio.");
      }
      await Promise.all([loadData(), loadEpisodes(animeId)]);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Erro ao remover episódio."
      );
    }
  }

  async function sanitizeAnime(anime: AnimeItem) {
    setSanitizingAnimeId(anime._id);
    setSanitizeBanner(null);

    let offset = 0;
    let done = false;
    let totalCleaned = 0;
    let totalRemoved = 0;

    try {
      while (!done) {
        const res = await fetch(`/api/animes/${anime._id}/sanitize`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ offset, batchSize: 15 }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || "Erro ao higienizar legendas.");
        }
        totalCleaned += data.linesCleaned ?? 0;
        totalRemoved += data.linesRemoved ?? 0;
        offset = data.processedEpisodes ?? offset + 15;
        done = Boolean(data.done);
      }

      setSanitizeBanner({
        type: "success",
        message: `"${anime.title}" higienizado: ${totalCleaned.toLocaleString("pt-BR")} falas limpas (rótulos/efeitos removidos) e ${totalRemoved.toLocaleString("pt-BR")} linhas não-faladas removidas. Recalcule o ranking para ver a contagem atualizada.`,
      });
      await loadData();
      if (expandedAnimeId === anime._id) {
        await loadEpisodes(anime._id);
      }
    } catch (err) {
      setSanitizeBanner({
        type: "error",
        message: err instanceof Error ? err.message : "Erro ao higienizar.",
      });
    } finally {
      setSanitizingAnimeId(null);
    }
  }

  async function deleteAnime(anime: AnimeItem) {
    if (
      !confirm(
        `Remover "${anime.title}" e todos os seus ${anime.episodeCount} episódios? Esta ação não pode ser desfeita.`
      )
    ) {
      return;
    }
    setActionError("");
    try {
      const res = await fetch(`/api/animes/${anime._id}`, { method: "DELETE" });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "Erro ao remover anime.");
      }
      if (expandedAnimeId === anime._id) setExpandedAnimeId(null);
      await loadData();
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Erro ao remover anime."
      );
    }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-8 px-4 py-8 sm:px-6">
      {/* Monitor de Armazenamento MongoDB Atlas Free (512 MB) */}
      {stats && (
        <section className="rounded-2xl border border-zinc-800/90 bg-zinc-900/50 p-5">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-zinc-800 text-rose-400">
                <HardDrive className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-zinc-100">
                  Armazenamento MongoDB Atlas Free (512 MB)
                </h2>
                <p className="text-xs text-zinc-400">
                  {formatMB(stats.storage.totalUsedBytes)} usados de 512 MB (
                  {stats.storage.usagePercent}%) · Espaço estimado para mais{" "}
                  <strong className="text-zinc-200">
                    ~{stats.storage.estimatedRemainingEpisodes.toLocaleString("pt-BR")}{" "}
                    episódios
                  </strong>
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-4 text-xs">
              <div>
                <span className="text-zinc-500">Animes</span>
                <div className="font-mono text-base font-bold text-zinc-100">
                  {stats.counts.animes}
                </div>
              </div>
              <div>
                <span className="text-zinc-500">Episódios</span>
                <div className="font-mono text-base font-bold text-zinc-100">
                  {stats.counts.episodes}
                </div>
              </div>
              <div>
                <span className="text-zinc-500">Falas indexadas</span>
                <div className="font-mono text-base font-bold text-zinc-100">
                  {stats.counts.lines.toLocaleString("pt-BR")}
                </div>
              </div>
            </div>
          </div>

          <div className="mt-4 h-2 w-full overflow-hidden rounded-full bg-zinc-800">
            <div
              className={`h-full rounded-full transition-all ${
                stats.storage.usagePercent > 80
                  ? "bg-amber-500"
                  : "bg-gradient-to-r from-rose-600 to-rose-400"
              }`}
              style={{ width: `${Math.max(1, stats.storage.usagePercent)}%` }}
            />
          </div>
        </section>
      )}

      {/* Seção de Upload em Lote */}
      <section className="rounded-2xl border border-zinc-800/90 bg-zinc-900/50 p-5 sm:p-6">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-lg font-bold text-zinc-50">
              Upload de Legendas em Japonês
            </h1>
            <p className="text-xs text-zinc-400">
              Suporta <code>.srt</code>, <code>.ass</code>, <code>.ssa</code>,{" "}
              <code>.vtt</code> e pacotes <code>.zip</code> com uma temporada
              inteira.
            </p>
          </div>

          <button
            type="button"
            onClick={() => setShowCreateForm((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-zinc-800 px-3.5 py-2 text-xs font-semibold text-zinc-100 hover:bg-zinc-700 cursor-pointer"
          >
            <Plus className="h-4 w-4 text-rose-400" />
            Novo Anime
          </button>
        </div>

        {/* Formulário inline de Novo Anime */}
        {showCreateForm && (
          <form
            onSubmit={handleCreateAnime}
            className="mb-6 rounded-xl border border-zinc-700/80 bg-zinc-950 p-4"
          >
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-zinc-100">
                Cadastrar novo anime
              </h3>
              <button
                type="button"
                onClick={() => setShowCreateForm(false)}
                className="text-zinc-500 hover:text-zinc-200 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {createError && (
              <p className="mb-3 text-xs text-rose-400">{createError}</p>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs text-zinc-400">
                  Nome do anime *
                </label>
                <input
                  type="text"
                  required
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="Ex: Jujutsu Kaisen"
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm text-zinc-100 focus:border-rose-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs text-zinc-400">
                  Título em japonês (opcional)
                </label>
                <input
                  type="text"
                  value={newJpTitle}
                  onChange={(e) => setNewJpTitle(e.target.value)}
                  placeholder="Ex: 呪術廻戦"
                  className="font-jp w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm text-zinc-100 focus:border-rose-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs text-zinc-400">
                  Tags separadas por vírgula
                </label>
                <input
                  type="text"
                  value={newTags}
                  onChange={(e) => setNewTags(e.target.value)}
                  placeholder="Ex: shonen, ação, escola"
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm text-zinc-100 focus:border-rose-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="mt-4 flex justify-end">
              <button
                type="submit"
                disabled={creating || !newTitle.trim()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-500 disabled:opacity-50 cursor-pointer"
              >
                {creating && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Salvar Anime
              </button>
            </div>
          </form>
        )}

        {/* Controles do upload */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 mb-4">
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs text-zinc-400">
              Anime de destino
            </label>
            <select
              value={targetAnimeId}
              onChange={(e) => setTargetAnimeId(e.target.value)}
              disabled={animes.length === 0}
              className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2.5 text-sm text-zinc-100 focus:border-rose-500 focus:outline-none"
            >
              {animes.length === 0 ? (
                <option value="">Cadastre um anime primeiro...</option>
              ) : (
                animes.map((a) => (
                  <option key={a._id} value={a._id}>
                    {a.title}
                    {a.japaneseTitle ? ` (${a.japaneseTitle})` : ""}
                  </option>
                ))
              )}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs text-zinc-400">
              Forçar temporada (opcional)
            </label>
            <input
              type="number"
              min={0}
              value={defaultSeason}
              onChange={(e) => {
                const raw = e.target.value;
                setDefaultSeason(raw);
                const parsed = Number(raw);
                if (raw.trim() !== "" && Number.isFinite(parsed) && parsed >= 0) {
                  const forced = Math.trunc(parsed);
                  setQueuedFiles((prev) =>
                    prev.map((q) => (q.isZip ? q : { ...q, season: forced }))
                  );
                }
              }}
              placeholder="Auto (0 = Filme/OVA)"
              className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-rose-500 focus:outline-none"
            />
          </div>
        </div>

        {/* Zona Drag & Drop */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          onClick={() => fileInputRef.current?.click()}
          className={`flex flex-col items-center justify-center rounded-2xl border-2 border-dashed p-8 text-center transition-colors cursor-pointer ${
            isDragging
              ? "border-rose-500 bg-rose-500/10"
              : "border-zinc-800 bg-zinc-950/60 hover:border-zinc-700"
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept=".srt,.ass,.ssa,.vtt,.zip"
            className="hidden"
            onChange={(e) => {
              if (e.target.files?.length) {
                addFilesToQueue(e.target.files);
                e.target.value = "";
              }
            }}
          />
          <Upload className="mb-2.5 h-8 w-8 text-rose-400" />
          <p className="text-sm font-medium text-zinc-200">
            Arraste vários arquivos de legenda ou um .ZIP aqui
          </p>
          <p className="mt-1 text-xs text-zinc-500">
            ou clique para selecionar · Números de episódio são detectados
            automaticamente
          </p>
        </div>

        {/* Fila de arquivos para revisar antes de enviar */}
        {queuedFiles.length > 0 && (
          <div className="mt-4 rounded-xl border border-zinc-800 bg-zinc-950 p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-zinc-200">
                {queuedFiles.length}{" "}
                {queuedFiles.length === 1
                  ? "arquivo pronto"
                  : "arquivos prontos"}{" "}
                para envio
              </span>
              <div className="flex items-center gap-4">
                <label className="flex items-center gap-1.5 text-xs text-zinc-400 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={overwrite}
                    onChange={(e) => setOverwrite(e.target.checked)}
                    className="accent-rose-500"
                  />
                  Sobrescrever episódios existentes
                </label>
                <button
                  type="button"
                  onClick={() => setQueuedFiles([])}
                  className="text-xs text-zinc-400 hover:text-zinc-200 cursor-pointer"
                >
                  Limpar fila
                </button>
              </div>
            </div>

            <div className="max-h-60 space-y-2 overflow-y-auto pr-1">
              {queuedFiles.map((item) => (
                <div
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-800/80 bg-zinc-900/70 px-3 py-2 text-xs"
                >
                  <div className="flex min-w-0 flex-1 items-center gap-2">
                    {item.isZip ? (
                      <FolderArchive className="h-4 w-4 shrink-0 text-amber-400" />
                    ) : (
                      <FileText className="h-4 w-4 shrink-0 text-rose-400" />
                    )}
                    <span className="truncate text-zinc-200">
                      {item.file.name}
                    </span>
                  </div>

                  {!item.isZip ? (
                    <div className="flex items-center gap-2">
                      <label className="flex items-center gap-1 text-zinc-400">
                        Temp:
                        <input
                          type="number"
                          min={0}
                          value={item.season}
                          onChange={(e) => {
                            const n = Number(e.target.value);
                            const safeVal = Number.isFinite(n)
                              ? Math.max(0, Math.trunc(n))
                              : 0;
                            setQueuedFiles((prev) =>
                              prev.map((q) =>
                                q.id === item.id ? { ...q, season: safeVal } : q
                              )
                            );
                          }}
                          className="w-14 rounded border border-zinc-700 bg-zinc-950 px-1.5 py-0.5 font-mono text-zinc-100"
                        />
                      </label>
                      <label className="flex items-center gap-1 text-zinc-400">
                        EP:
                        <input
                          type="number"
                          min={0}
                          value={item.episodeNumber}
                          onChange={(e) => {
                            const n = Number(e.target.value);
                            const safeVal = Number.isFinite(n)
                              ? Math.max(0, Math.trunc(n))
                              : 0;
                            setQueuedFiles((prev) =>
                              prev.map((q) =>
                                q.id === item.id
                                  ? { ...q, episodeNumber: safeVal }
                                  : q
                              )
                            );
                          }}
                          className="w-16 rounded border border-zinc-700 bg-zinc-950 px-1.5 py-0.5 font-mono text-zinc-100"
                        />
                      </label>
                    </div>
                  ) : (
                    <span className="rounded bg-amber-500/15 px-2 py-0.5 text-[11px] text-amber-300">
                      ZIP (auto-detecta cada ep)
                    </span>
                  )}

                  <button
                    type="button"
                    onClick={() =>
                      setQueuedFiles((prev) =>
                        prev.filter((q) => q.id !== item.id)
                      )
                    }
                    className="p-1 text-zinc-500 hover:text-zinc-200 cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>

            <div className="mt-4 flex items-center justify-between">
              {uploading ? (
                <div className="flex items-center gap-2 text-xs text-zinc-300">
                  <Loader2 className="h-4 w-4 animate-spin text-rose-400" />
                  Processando {uploadProgress.done}/{uploadProgress.total}...
                </div>
              ) : (
                <span className="text-[11px] text-zinc-500">
                  Tags .ass e furigana serão limpos automaticamente no envio.
                </span>
              )}

              <button
                type="button"
                disabled={uploading || !targetAnimeId}
                onClick={handleUploadAll}
                className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-5 py-2 text-xs font-semibold text-white hover:bg-rose-500 disabled:opacity-50 cursor-pointer"
              >
                <Upload className="h-3.5 w-3.5" />
                {uploading ? "Enviando..." : "Indexar Legendas"}
              </button>
            </div>
          </div>
        )}

        {/* Relatório do upload */}
        {uploadReport && (
          <div className="mt-4 rounded-xl border border-zinc-800 bg-zinc-950 p-4 text-xs space-y-2">
            {uploadReport.importedCount === 0 &&
            uploadReport.replacedCount === 0 &&
            uploadReport.skippedCount === 0 &&
            uploadReport.errors.length > 0 ? (
              <div className="flex items-center gap-2 font-semibold text-rose-400">
                <AlertCircle className="h-4 w-4" />
                Nenhuma legenda foi importada ({uploadReport.errors.length}{" "}
                {uploadReport.errors.length === 1 ? "erro" : "erros"})
              </div>
            ) : (
              <div className="flex items-center gap-2 font-semibold text-emerald-400">
                <CheckCircle2 className="h-4 w-4" />
                Importação concluída: {uploadReport.importedCount} novos ·{" "}
                {uploadReport.replacedCount} atualizados
                {uploadReport.skippedCount > 0
                  ? ` · ${uploadReport.skippedCount} ignorados`
                  : ""}{" "}
                · {uploadReport.totalLinesAdded.toLocaleString("pt-BR")} falas
                indexadas
              </div>
            )}
            {uploadReport.errors.length > 0 && (
              <div className="space-y-1 pt-1 text-rose-300">
                {uploadReport.errors.map((err, idx) => (
                  <div key={idx} className="flex items-start gap-1.5">
                    <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span>
                      <strong>{err.filename}:</strong> {err.reason}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Lista de Animes cadastrados */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold text-zinc-100">
            Animes no Acervo ({animes.length})
          </h2>
          <span className="text-[11px] text-zinc-500">
            Use &ldquo;Higienizar&rdquo; em animes antigos para remover rótulos de falante, sons e músicas (♪) já salvos.
          </span>
        </div>

        {actionError && (
          <div className="flex items-start justify-between gap-3 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3.5 text-xs text-rose-200">
            <div className="flex items-start gap-2">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
              <span>{actionError}</span>
            </div>
            <button
              type="button"
              onClick={() => setActionError("")}
              className="text-rose-300/70 hover:text-rose-100 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {sanitizeBanner && (
          <div
            className={`flex items-start justify-between gap-3 rounded-xl border p-3.5 text-xs ${
              sanitizeBanner.type === "error"
                ? "border-rose-500/30 bg-rose-500/10 text-rose-200"
                : "border-emerald-500/30 bg-emerald-500/10 text-emerald-200"
            }`}
          >
            <div className="flex items-start gap-2">
              {sanitizeBanner.type === "error" ? (
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
              ) : (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
              )}
              <span>{sanitizeBanner.message}</span>
            </div>
            <button
              type="button"
              onClick={() => setSanitizeBanner(null)}
              className={
                sanitizeBanner.type === "error"
                  ? "text-rose-300/70 hover:text-rose-100 cursor-pointer"
                  : "text-emerald-300/70 hover:text-emerald-100 cursor-pointer"
              }
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {loading ? (
          <div className="flex items-center gap-2 py-8 text-sm text-zinc-400">
            <Loader2 className="h-4 w-4 animate-spin" />
            Carregando acervo...
          </div>
        ) : animes.length === 0 ? (
          <div className="rounded-2xl border border-zinc-800 bg-zinc-900/30 p-8 text-center text-sm text-zinc-400">
            Nenhum anime cadastrado ainda. Clique em{" "}
            <strong className="text-zinc-200">+ Novo Anime</strong> acima para
            começar.
          </div>
        ) : (
          <div className="space-y-2.5">
            {animes.map((anime) => {
              const isExpanded = expandedAnimeId === anime._id;
              const episodes = episodesByAnime[anime._id] ?? [];

              return (
                <div
                  key={anime._id}
                  className="overflow-hidden rounded-2xl border border-zinc-800/90 bg-zinc-900/50"
                >
                  <div className="flex items-center justify-between gap-3 p-4">
                    <button
                      type="button"
                      onClick={() => toggleExpandAnime(anime._id)}
                      className="flex min-w-0 flex-1 items-center gap-3 text-left cursor-pointer"
                    >
                      {isExpanded ? (
                        <ChevronDown className="h-4 w-4 shrink-0 text-zinc-400" />
                      ) : (
                        <ChevronRight className="h-4 w-4 shrink-0 text-zinc-400" />
                      )}
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-zinc-800 text-rose-400">
                        <Film className="h-4 w-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-baseline gap-2">
                          <span className="font-semibold text-zinc-100">
                            {anime.title}
                          </span>
                          {anime.japaneseTitle && (
                            <span className="font-jp text-xs text-zinc-500">
                              {anime.japaneseTitle}
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-zinc-400">
                          <span>
                            {anime.episodeCount}{" "}
                            {anime.episodeCount === 1 ? "episódio" : "episódios"}
                          </span>
                          <span>·</span>
                          <span>
                            {anime.lineCount.toLocaleString("pt-BR")} falas
                          </span>
                          {anime.tags.map((tag) => (
                            <span
                              key={tag}
                              className="rounded-full bg-zinc-800 px-2 py-0.5 text-[10px] text-zinc-300"
                            >
                              #{tag}
                            </span>
                          ))}
                        </div>
                      </div>
                    </button>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={
                          sanitizingAnimeId !== null || anime.episodeCount === 0
                        }
                        onClick={() => sanitizeAnime(anime)}
                        title="Limpar rótulos de falante (ex: （オールマイト）), efeitos sonoros e músicas (♪) das legendas já enviadas"
                        className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs font-medium text-zinc-300 hover:border-amber-500/40 hover:text-amber-300 disabled:opacity-40 cursor-pointer"
                      >
                        {sanitizingAnimeId === anime._id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin text-amber-400" />
                        ) : (
                          <Sparkles className="h-3.5 w-3.5 text-amber-400" />
                        )}
                        <span className="hidden sm:inline">
                          {sanitizingAnimeId === anime._id
                            ? "Limpando..."
                            : "Higienizar"}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => deleteAnime(anime)}
                        title="Remover anime"
                        className="rounded-lg p-2 text-zinc-500 hover:bg-rose-500/15 hover:text-rose-400 cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  {isExpanded && (
                    <div className="border-t border-zinc-800/80 bg-zinc-950/60 p-4">
                      {loadingEpisodesFor === anime._id ? (
                        <div className="flex items-center gap-2 py-4 text-xs text-zinc-400">
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          Carregando episódios...
                        </div>
                      ) : episodes.length === 0 ? (
                        <p className="py-2 text-xs text-zinc-500">
                          Nenhum episódio enviado para este anime ainda.
                        </p>
                      ) : (
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                          {episodes.map((ep) => (
                            <div
                              key={ep._id}
                              className="flex items-center justify-between rounded-xl border border-zinc-800/80 bg-zinc-900/70 px-3 py-2.5 text-xs transition-colors hover:border-zinc-700"
                            >
                              <Link
                                href={`/episodes/${ep._id}`}
                                className="group min-w-0 flex-1 pr-2"
                                title="Ler diálogo completo do episódio"
                              >
                                <div className="flex items-center gap-1.5 font-mono font-semibold text-zinc-200 group-hover:text-rose-300">
                                  <span>
                                    {ep.season === 0
                                      ? "OVA"
                                      : `S${String(ep.season).padStart(2, "0")}`}
                                    E{String(ep.episodeNumber).padStart(2, "0")}
                                  </span>
                                  <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] uppercase text-zinc-400">
                                    .{ep.format}
                                  </span>
                                </div>
                                <div className="mt-0.5 truncate text-[11px] text-zinc-500">
                                  {ep.lineCount} falas ·{" "}
                                  {formatTimestamp(ep.durationMs)}
                                </div>
                              </Link>

                              <div className="flex items-center gap-1">
                                <Link
                                  href={`/episodes/${ep._id}`}
                                  title="Ler episódio completo"
                                  className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-950 px-2 py-1 text-[11px] font-medium text-zinc-300 hover:border-rose-500/40 hover:text-rose-300"
                                >
                                  <BookOpen className="h-3 w-3" />
                                  Ler
                                </Link>
                                <button
                                  type="button"
                                  onClick={() => deleteEpisode(anime._id, ep._id)}
                                  title="Remover episódio"
                                  className="rounded p-1.5 text-zinc-500 hover:bg-rose-500/15 hover:text-rose-400 cursor-pointer"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

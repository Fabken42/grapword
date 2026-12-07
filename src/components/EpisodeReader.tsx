"use client";

import { useEffect, useState, useMemo, type FormEvent } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Check,
  Search,
  Bookmark as BookmarkIcon,
  BookmarkCheck,
  Loader2,
  FileText,
  X,
  ArrowUp,
} from "lucide-react";
import { formatTimestamp, formatFullTimestamp } from "@/lib/parsers/time";

interface EpisodeData {
  _id: string;
  animeId: string;
  season: number;
  episodeNumber: number;
  title: string;
  sourceFilename: string;
  format: string;
  lineCount: number;
  durationMs: number;
}

interface AnimeSummary {
  _id: string;
  title: string;
  japaneseTitle: string;
  tags: string[];
}

interface LineData {
  _id: string;
  i: number;
  st: number;
  et: number;
  t: string;
  sp?: string;
}

interface SiblingEpisode {
  _id: string;
  season: number;
  episodeNumber: number;
}

function formatEpisodeBadge(season: number, ep: number): string {
  const s = season === 0 ? "OVA/Filme" : `S${String(season).padStart(2, "0")}`;
  return `${s} · EP ${String(ep).padStart(2, "0")}`;
}

function HighlightLocal({ text, term }: { text: string; term: string }) {
  const trimmed = term.trim();
  if (!trimmed) return <>{text}</>;

  const lowerText = text.toLowerCase();
  const lowerTerm = trimmed.toLowerCase();
  const parts: Array<{ value: string; match: boolean }> = [];

  let cursor = 0;
  let idx = lowerText.indexOf(lowerTerm, cursor);

  while (idx !== -1) {
    if (idx > cursor) {
      parts.push({ value: text.slice(cursor, idx), match: false });
    }
    parts.push({ value: text.slice(idx, idx + trimmed.length), match: true });
    cursor = idx + trimmed.length;
    idx = lowerText.indexOf(lowerTerm, cursor);
  }

  if (cursor < text.length) {
    parts.push({ value: text.slice(cursor), match: false });
  }

  return (
    <>
      {parts.map((part, i) =>
        part.match ? (
          <mark
            key={i}
            className="rounded bg-rose-500/30 px-1 py-0.5 text-rose-100 ring-1 ring-rose-500/50"
          >
            {part.value}
          </mark>
        ) : (
          <span key={i}>{part.value}</span>
        )
      )}
    </>
  );
}

export function EpisodeReader({ episodeId }: { episodeId: string }) {
  const searchParams = useSearchParams();
  const targetLineParam = searchParams.get("line");
  const targetTimeParam = searchParams.get("t");
  const initialQueryParam = searchParams.get("q") ?? "";

  const targetLineIndex =
    targetLineParam !== null &&
    targetLineParam.trim() !== "" &&
    Number.isFinite(Number(targetLineParam))
      ? Math.max(0, Math.trunc(Number(targetLineParam)))
      : null;

  const targetTimeMs =
    targetTimeParam !== null &&
    targetTimeParam.trim() !== "" &&
    Number.isFinite(Number(targetTimeParam))
      ? Math.max(0, Number(targetTimeParam))
      : null;

  const [episode, setEpisode] = useState<EpisodeData | null>(null);
  const [anime, setAnime] = useState<AnimeSummary | null>(null);
  const [lines, setLines] = useState<LineData[]>([]);
  const [prevEpisode, setPrevEpisode] = useState<SiblingEpisode | null>(null);
  const [nextEpisode, setNextEpisode] = useState<SiblingEpisode | null>(null);
  const [bookmarkedIds, setBookmarkedIds] = useState<Set<string>>(new Set());

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [localFilter, setLocalFilter] = useState(initialQueryParam);
  const [onlyMatches, setOnlyMatches] = useState(false);
  const [jumpMinute, setJumpMinute] = useState("");
  const [jumpError, setJumpError] = useState("");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [highlightedLine, setHighlightedLine] = useState<number | null>(
    targetLineIndex
  );

  // Modal de salvar cena
  const [bookmarkModal, setBookmarkModal] = useState<{
    line: LineData;
    videoTag: string;
    note: string;
    saving: boolean;
    error?: string;
  } | null>(null);

  useEffect(() => {
    const controller = new AbortController();

    async function loadEpisode() {
      setLoading(true);
      setError("");
      setOnlyMatches(false);
      setJumpMinute("");
      setJumpError("");
      setHighlightedLine(targetLineIndex);
      setLocalFilter(initialQueryParam);

      try {
        const res = await fetch(`/api/episodes/${episodeId}`, {
          signal: controller.signal,
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || "Não foi possível carregar o episódio.");
        }
        setEpisode(data.episode);
        setAnime(data.anime ?? null);
        setLines(data.lines ?? []);
        setPrevEpisode(data.prevEpisode ?? null);
        setNextEpisode(data.nextEpisode ?? null);
        setBookmarkedIds(new Set(data.bookmarkedLineIds ?? []));
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          return;
        }
        setError(err instanceof Error ? err.message : "Erro ao carregar.");
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }
    loadEpisode();
    return () => controller.abort();
  }, [episodeId, initialQueryParam, targetLineIndex]);

  // Fecha modal com Escape
  useEffect(() => {
    if (!bookmarkModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setBookmarkModal(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [bookmarkModal]);

  // Rola automaticamente até a linha alvo (?line=X ou ?t=MS) após carregar
  useEffect(() => {
    if (loading || lines.length === 0) return;

    let resolvedLine: number | null = targetLineIndex;
    if (resolvedLine === null && targetTimeMs !== null) {
      const byTime =
        lines.find((l) => l.st >= targetTimeMs) ?? lines[lines.length - 1];
      if (byTime) resolvedLine = byTime.i;
    }

    if (resolvedLine === null) return;
    const el = document.getElementById(`line-${resolvedLine}`);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      setHighlightedLine(resolvedLine);
    }
  }, [loading, lines, targetLineIndex, targetTimeMs]);

  const trimmedFilter = localFilter.trim().toLowerCase();

  const matchingLineCount = useMemo(() => {
    if (!trimmedFilter) return 0;
    return lines.filter((l) => l.t.toLowerCase().includes(trimmedFilter)).length;
  }, [lines, trimmedFilter]);

  const displayedLines = useMemo(() => {
    if (!trimmedFilter || !onlyMatches) return lines;
    return lines.filter((l) => l.t.toLowerCase().includes(trimmedFilter));
  }, [lines, trimmedFilter, onlyMatches]);

  async function copyToClipboard(text: string, key: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1800);
    } catch {
      // ignore
    }
  }

  function handleCopyTranscript(withTimestamps: boolean) {
    if (!episode) return;
    const header = `${anime?.title ?? "Anime"} (${formatEpisodeBadge(
      episode.season,
      episode.episodeNumber
    )})\n\n`;
    const body = displayedLines
      .map((l) =>
        withTimestamps ? `[${formatTimestamp(l.st)}] ${l.t}` : l.t
      )
      .join("\n");
    copyToClipboard(
      header + body,
      withTimestamps ? "copy-ts" : "copy-plain"
    );
  }

  function handleJumpToTime(e: FormEvent) {
    e.preventDefault();
    setJumpError("");
    const cleaned = jumpMinute.trim();
    if (!cleaned || lines.length === 0) return;

    // Aceita "12:30", "1:05:00" ou apenas minutos "12"
    const rawParts = cleaned.split(":");
    if (rawParts.length > 3 || rawParts.some((p) => p.trim() === "")) {
      setJumpError("Use mm:ss, hh:mm:ss ou minutos");
      return;
    }

    const parts = rawParts.map((p) => Number(p));
    if (parts.some((n) => !Number.isFinite(n) || n < 0)) {
      setJumpError("Tempo inválido");
      return;
    }

    let targetMs = 0;
    if (parts.length === 1) {
      targetMs = parts[0] * 60 * 1000;
    } else if (parts.length === 2) {
      targetMs = (parts[0] * 60 + parts[1]) * 1000;
    } else {
      targetMs = (parts[0] * 3600 + parts[1] * 60 + parts[2]) * 1000;
    }

    const found =
      lines.find((l) => l.st >= targetMs) ?? lines[lines.length - 1];
    if (found) {
      setOnlyMatches(false);
      setHighlightedLine(found.i);
      setTimeout(() => {
        document
          .getElementById(`line-${found.i}`)
          ?.scrollIntoView({ behavior: "smooth", block: "center" });
      }, 50);
    }
  }

  async function saveBookmark(e: FormEvent) {
    e.preventDefault();
    if (!bookmarkModal || !episode) return;

    setBookmarkModal((prev) =>
      prev ? { ...prev, saving: true, error: undefined } : null
    );
    const { line, videoTag, note } = bookmarkModal;

    const prevLine = lines.find((l) => l.i === line.i - 1);
    const nextLine = lines.find((l) => l.i === line.i + 1);

    try {
      const res = await fetch("/api/bookmarks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lineId: line._id,
          animeId: episode.animeId,
          episodeId: episode._id,
          animeTitle: anime?.title ?? "Anime",
          season: episode.season,
          episodeNumber: episode.episodeNumber,
          startMs: line.st,
          endMs: line.et,
          text: line.t,
          contextBefore: prevLine?.t ?? "",
          contextAfter: nextLine?.t ?? "",
          query: localFilter.trim(),
          videoTag,
          note,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Não foi possível salvar a cena.");
      }

      setBookmarkedIds((prev) => new Set(prev).add(line._id));
      setBookmarkModal(null);
    } catch (err) {
      setBookmarkModal((prev) =>
        prev
          ? {
              ...prev,
              saving: false,
              error:
                err instanceof Error ? err.message : "Erro ao salvar cena.",
            }
          : null
      );
    }
  }

  if (loading) {
    return (
      <div className="mx-auto flex max-w-5xl items-center justify-center py-24 text-zinc-400">
        <Loader2 className="mr-2.5 h-5 w-5 animate-spin text-rose-400" />
        Carregando diálogo completo do episódio...
      </div>
    );
  }

  if (error || !episode) {
    return (
      <div className="mx-auto max-w-5xl px-4 py-12 sm:px-6">
        <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-6 text-sm text-rose-200">
          {error || "Episódio não encontrado."}
        </div>
        <Link
          href="/animes"
          className="mt-4 inline-flex items-center gap-1.5 text-sm text-zinc-400 hover:text-zinc-100"
        >
          <ArrowLeft className="h-4 w-4" />
          Voltar para Animes &amp; Upload
        </Link>
      </div>
    );
  }

  const badge = formatEpisodeBadge(episode.season, episode.episodeNumber);

  return (
    <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6">
      {/* Breadcrumb + Navegação entre episódios */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Link
          href="/animes"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-400 hover:text-zinc-100"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Voltar ao acervo
        </Link>

        <div className="flex items-center gap-2">
          {prevEpisode ? (
            <Link
              href={`/episodes/${prevEpisode._id}`}
              className="inline-flex items-center gap-1 rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:border-zinc-700 hover:bg-zinc-800"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              {formatEpisodeBadge(prevEpisode.season, prevEpisode.episodeNumber)}
            </Link>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-xl border border-zinc-900 px-3 py-1.5 text-xs text-zinc-600">
              <ChevronLeft className="h-3.5 w-3.5" />
              Anterior
            </span>
          )}

          {nextEpisode ? (
            <Link
              href={`/episodes/${nextEpisode._id}`}
              className="inline-flex items-center gap-1 rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:border-zinc-700 hover:bg-zinc-800"
            >
              {formatEpisodeBadge(nextEpisode.season, nextEpisode.episodeNumber)}
              <ChevronRight className="h-3.5 w-3.5" />
            </Link>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-xl border border-zinc-900 px-3 py-1.5 text-xs text-zinc-600">
              Próximo
              <ChevronRight className="h-3.5 w-3.5" />
            </span>
          )}
        </div>
      </div>

      {/* Cabeçalho do Episódio */}
      <section className="rounded-2xl border border-zinc-800/90 bg-zinc-900/50 p-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-md bg-rose-500/15 px-2.5 py-0.5 font-mono text-xs font-semibold text-rose-300 ring-1 ring-rose-500/30">
                {badge}
              </span>
              <span className="rounded bg-zinc-800 px-2 py-0.5 font-mono text-[11px] uppercase text-zinc-400">
                .{episode.format}
              </span>
              <span className="text-xs text-zinc-400">
                {lines.length.toLocaleString("pt-BR")} falas ·{" "}
                {formatTimestamp(episode.durationMs)}
              </span>
            </div>

            <h1 className="mt-2 text-xl font-bold text-zinc-50 sm:text-2xl">
              {anime?.title ?? "Episódio"}
              {episode.title ? ` — ${episode.title}` : ""}
            </h1>
            {anime?.japaneseTitle && (
              <p className="font-jp mt-0.5 text-sm text-zinc-400">
                {anime.japaneseTitle}
              </p>
            )}
            <p className="mt-1 text-[11px] text-zinc-500 truncate max-w-xl">
              Arquivo: {episode.sourceFilename}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => handleCopyTranscript(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs font-medium text-zinc-200 hover:border-zinc-700 cursor-pointer"
            >
              {copiedKey === "copy-ts" ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                  Copiado!
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5 text-rose-400" />
                  Copiar c/ tempo
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => handleCopyTranscript(false)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs font-medium text-zinc-200 hover:border-zinc-700 cursor-pointer"
            >
              {copiedKey === "copy-plain" ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                  Copiado!
                </>
              ) : (
                <>
                  <FileText className="h-3.5 w-3.5 text-zinc-400" />
                  Só texto
                </>
              )}
            </button>
          </div>
        </div>

        {/* Barra de ferramentas fixa: busca no episódio + pular para minutagem */}
        <div className="mt-5 flex flex-col gap-3 border-t border-zinc-800/80 pt-4 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
            <input
              type="text"
              value={localFilter}
              onChange={(e) => setLocalFilter(e.target.value)}
              placeholder="Buscar ou destacar palavra neste episódio..."
              className="font-jp w-full rounded-xl border border-zinc-800 bg-zinc-950 py-2 pl-9 pr-9 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-rose-500 focus:outline-none"
            />
            {localFilter && (
              <button
                type="button"
                onClick={() => {
                  setLocalFilter("");
                  setOnlyMatches(false);
                }}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-200 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          {trimmedFilter && (
            <label className="flex items-center gap-2 whitespace-nowrap text-xs text-zinc-300 cursor-pointer">
              <input
                type="checkbox"
                checked={onlyMatches}
                onChange={(e) => setOnlyMatches(e.target.checked)}
                className="accent-rose-500"
              />
              Só ocorrências ({matchingLineCount})
            </label>
          )}

          <form onSubmit={handleJumpToTime} className="flex items-center gap-1.5">
            <input
              type="text"
              value={jumpMinute}
              onChange={(e) => {
                setJumpMinute(e.target.value);
                if (jumpError) setJumpError("");
              }}
              placeholder="Ir p/ 12:30"
              title={jumpError || "Formato: 12:30, 1:05:00 ou apenas minutos"}
              className={`w-28 rounded-xl border bg-zinc-950 px-3 py-2 font-mono text-xs text-zinc-100 placeholder:text-zinc-600 focus:outline-none ${
                jumpError
                  ? "border-rose-500"
                  : "border-zinc-800 focus:border-rose-500"
              }`}
            />
            <button
              type="submit"
              className="rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800 cursor-pointer"
            >
              Ir
            </button>
          </form>
        </div>
        {jumpError && (
          <p className="mt-2 text-right text-[11px] text-rose-400">{jumpError}</p>
        )}
      </section>

      {/* Lista completa de falas (linha 1 até a última) */}
      <section className="mt-5 overflow-hidden rounded-2xl border border-zinc-800/90 bg-zinc-900/40">
        {displayedLines.length === 0 ? (
          <div className="p-10 text-center text-sm text-zinc-400">
            Nenhuma fala encontrada para{" "}
            <strong className="font-jp text-zinc-200">「{localFilter}」</strong>{" "}
            neste episódio.
          </div>
        ) : (
          <div className="divide-y divide-zinc-800/60">
            {displayedLines.map((line) => {
              const isHighlighted = highlightedLine === line.i;
              const isBookmarked = bookmarkedIds.has(line._id);
              const shortTime = formatTimestamp(line.st);
              const fullTime = formatFullTimestamp(line.st);
              const copyRef = `${anime?.title ?? "Anime"} (${badge}) @ ${shortTime} — ${line.t}`;

              return (
                <div
                  key={line._id}
                  id={`line-${line.i}`}
                  className={`group flex flex-col gap-2 px-4 py-3 transition-colors sm:flex-row sm:items-center sm:gap-4 ${
                    isHighlighted
                      ? "bg-rose-500/15 ring-1 ring-inset ring-rose-500/40"
                      : "hover:bg-zinc-900/80"
                  }`}
                >
                  {/* Número + Minutagem */}
                  <div className="flex shrink-0 items-center gap-2.5 sm:w-32">
                    <span className="w-10 text-right font-mono text-[11px] text-zinc-600 select-none">
                      #{line.i + 1}
                    </span>
                    <button
                      type="button"
                      onClick={() => copyToClipboard(shortTime, `t-${line._id}`)}
                      title={`Copiar minutagem (${fullTime})`}
                      className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-mono text-xs transition-colors cursor-pointer ${
                        isHighlighted
                          ? "bg-rose-500/20 text-rose-300 font-semibold"
                          : "bg-zinc-950/80 text-zinc-400 hover:text-rose-300"
                      }`}
                    >
                      <Clock className="h-3 w-3 opacity-70" />
                      {copiedKey === `t-${line._id}` ? "Ok!" : shortTime}
                    </button>
                  </div>

                  {/* Texto em japonês */}
                  <p className="font-jp flex flex-1 flex-wrap items-baseline gap-2 text-[15px] leading-relaxed text-zinc-100">
                    {line.sp && (
                      <span className="rounded bg-zinc-800/90 px-1.5 py-0.5 text-[11px] font-normal text-zinc-400">
                        {line.sp}
                      </span>
                    )}
                    <span>
                      <HighlightLocal text={line.t} term={localFilter} />
                    </span>
                  </p>

                  {/* Ações rápidas */}
                  <div className="flex shrink-0 items-center gap-1 sm:opacity-35 sm:transition-opacity sm:group-hover:opacity-100">
                    <button
                      type="button"
                      onClick={() => copyToClipboard(copyRef, `r-${line._id}`)}
                      title="Copiar referência completa"
                      className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 cursor-pointer"
                    >
                      {copiedKey === `r-${line._id}` ? (
                        <Check className="h-3.5 w-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setBookmarkModal({
                          line,
                          videoTag: localFilter.trim()
                            ? `Vídeo: ${localFilter.trim()}`
                            : "",
                          note: "",
                          saving: false,
                        })
                      }
                      title="Salvar cena para roteiro"
                      className={`rounded-lg p-1.5 cursor-pointer ${
                        isBookmarked
                          ? "text-amber-400 opacity-100"
                          : "text-zinc-400 hover:bg-zinc-800 hover:text-amber-300"
                      }`}
                    >
                      {isBookmarked ? (
                        <BookmarkCheck className="h-3.5 w-3.5" />
                      ) : (
                        <BookmarkIcon className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Rodapé com navegação + voltar ao topo */}
      <div className="mt-6 flex flex-wrap items-center justify-between gap-3 pb-10">
        <button
          type="button"
          onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
          className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-900 px-3.5 py-2 text-xs text-zinc-300 hover:bg-zinc-800 cursor-pointer"
        >
          <ArrowUp className="h-3.5 w-3.5" />
          Voltar ao topo
        </button>

        <div className="flex items-center gap-2">
          {prevEpisode && (
            <Link
              href={`/episodes/${prevEpisode._id}`}
              className="inline-flex items-center gap-1 rounded-xl border border-zinc-800 bg-zinc-900 px-3.5 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              {formatEpisodeBadge(prevEpisode.season, prevEpisode.episodeNumber)}
            </Link>
          )}
          {nextEpisode && (
            <Link
              href={`/episodes/${nextEpisode._id}`}
              className="inline-flex items-center gap-1 rounded-xl bg-rose-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-rose-500"
            >
              {formatEpisodeBadge(nextEpisode.season, nextEpisode.episodeNumber)}
              <ChevronRight className="h-3.5 w-3.5" />
            </Link>
          )}
        </div>
      </div>

      {/* Modal: Salvar cena para roteiro */}
      {bookmarkModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          onClick={() => setBookmarkModal(null)}
        >
          <form
            onSubmit={saveBookmark}
            className="w-full max-w-md rounded-2xl border border-zinc-800 bg-zinc-950 p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-4 flex items-center justify-between">
              <h3 className="font-semibold text-zinc-100">
                Salvar cena para roteiro
              </h3>
              <button
                type="button"
                onClick={() => setBookmarkModal(null)}
                className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-800 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mb-4 rounded-xl border border-zinc-800 bg-zinc-900/70 p-3 text-xs">
              <div className="font-medium text-zinc-300">
                {anime?.title ?? "Anime"} · {badge} @{" "}
                <span className="font-mono text-rose-400">
                  {formatTimestamp(bookmarkModal.line.st)}
                </span>
              </div>
              <p className="font-jp mt-1.5 text-sm text-zinc-100">
                {bookmarkModal.line.t}
              </p>
            </div>

            {bookmarkModal.error && (
              <div className="mb-3 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
                {bookmarkModal.error}
              </div>
            )}

            <div className="space-y-3">
              <div>
                <label className="mb-1 block text-xs text-zinc-400">
                  Tag do vídeo no YouTube
                </label>
                <input
                  type="text"
                  value={bookmarkModal.videoTag}
                  onChange={(e) =>
                    setBookmarkModal((prev) =>
                      prev ? { ...prev, videoTag: e.target.value } : null
                    )
                  }
                  placeholder="Ex: Vídeo: 5 usos de やっぱり"
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm text-zinc-100 focus:border-rose-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs text-zinc-400">
                  Anotação (opcional)
                </label>
                <textarea
                  rows={3}
                  value={bookmarkModal.note}
                  onChange={(e) =>
                    setBookmarkModal((prev) =>
                      prev ? { ...prev, note: e.target.value } : null
                    )
                  }
                  placeholder="Ex: Ótima entonação para exemplo..."
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm text-zinc-100 focus:border-rose-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setBookmarkModal(null)}
                className="rounded-xl border border-zinc-800 px-4 py-2 text-xs font-medium text-zinc-300 hover:bg-zinc-900 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={bookmarkModal.saving}
                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-500 disabled:opacity-50 cursor-pointer"
              >
                {bookmarkModal.saving && (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                )}
                Salvar cena
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

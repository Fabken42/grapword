"use client";

import { useEffect, useState, useCallback, useRef, type FormEvent } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  Search,
  Sparkles,
  Code2,
  Filter,
  Copy,
  Check,
  Bookmark as BookmarkIcon,
  BookmarkCheck,
  Clock,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Film,
  X,
  MessageSquareText,
  Info,
  Upload,
  BookOpen,
} from "lucide-react";
import { formatTimestamp, formatFullTimestamp } from "@/lib/parsers/time";

interface AnimeOption {
  _id: string;
  title: string;
  japaneseTitle?: string;
  episodeCount: number;
  lineCount: number;
  tags: string[];
}

interface ContextLine {
  startMs: number;
  text: string;
}

interface SearchMatch {
  id: string;
  animeId: string;
  episodeId: string;
  animeTitle: string;
  animeJapaneseTitle: string;
  season: number;
  episodeNumber: number;
  lineIndex: number;
  startMs: number;
  endMs: number;
  text: string;
  speaker?: string;
  contextBefore: ContextLine[];
  contextAfter: ContextLine[];
  bookmarkId: string | null;
}

interface SearchResponse {
  results: SearchMatch[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  engine: "atlas-japanese" | "exact" | "exact-fallback";
  fallbackReason?: string;
  tookMs: number;
}

interface EpisodeTranscriptLine {
  _id: string;
  i: number;
  st: number;
  et: number;
  t: string;
  sp?: string;
}

function HighlightedText({ text, query }: { text: string; query: string }) {
  const trimmed = query.trim();
  if (!trimmed) return <>{text}</>;

  const lowerText = text.toLowerCase();
  const lowerQuery = trimmed.toLowerCase();
  const parts: Array<{ value: string; match: boolean }> = [];

  let cursor = 0;
  let foundIndex = lowerText.indexOf(lowerQuery, cursor);

  while (foundIndex !== -1) {
    if (foundIndex > cursor) {
      parts.push({ value: text.slice(cursor, foundIndex), match: false });
    }
    parts.push({
      value: text.slice(foundIndex, foundIndex + trimmed.length),
      match: true,
    });
    cursor = foundIndex + trimmed.length;
    foundIndex = lowerText.indexOf(lowerQuery, cursor);
  }

  if (cursor < text.length) {
    parts.push({ value: text.slice(cursor), match: false });
  }

  if (parts.length === 0) return <>{text}</>;

  return (
    <>
      {parts.map((part, idx) =>
        part.match ? (
          <mark
            key={idx}
            className="rounded bg-rose-500/30 px-1 py-0.5 text-rose-100 ring-1 ring-rose-500/50"
          >
            {part.value}
          </mark>
        ) : (
          <span key={idx}>{part.value}</span>
        )
      )}
    </>
  );
}

export function SearchWorkspace() {
  const searchParams = useSearchParams();
  const initialQuery = searchParams.get("q") ?? "";
  const initialAnimeId = searchParams.get("animeId") ?? "";
  const lastUrlKeyRef = useRef<string>("");
  const searchAbortRef = useRef<AbortController | null>(null);
  const sceneAbortRef = useRef<AbortController | null>(null);

  const [animes, setAnimes] = useState<AnimeOption[]>([]);
  const [loadingAnimes, setLoadingAnimes] = useState(true);
  const [selectedAnimeIds, setSelectedAnimeIds] = useState<string[]>(
    initialAnimeId ? [initialAnimeId] : []
  );
  const [animeFilterOpen, setAnimeFilterOpen] = useState(false);
  const [animeFilterQuery, setAnimeFilterQuery] = useState("");

  const [query, setQuery] = useState(initialQuery);
  const [submittedQuery, setSubmittedQuery] = useState("");
  const [mode, setMode] = useState<"smart" | "exact">("smart");
  const [sortBy, setSortBy] = useState<"episodes" | "relevance">("episodes");
  const [contextRadius, setContextRadius] = useState<number>(1);

  const [searchData, setSearchData] = useState<SearchResponse | null>(null);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState("");

  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Modal de contexto completo (±15 falas)
  const [sceneModal, setSceneModal] = useState<{
    match: SearchMatch;
    lines: EpisodeTranscriptLine[];
    loading: boolean;
    error?: string;
  } | null>(null);

  // Modal de salvar cena (bookmark)
  const [bookmarkModal, setBookmarkModal] = useState<{
    match: SearchMatch;
    videoTag: string;
    note: string;
    saving: boolean;
    error?: string;
  } | null>(null);

  useEffect(() => {
    async function loadAnimes() {
      try {
        const res = await fetch("/api/animes");
        if (res.ok) {
          const data = await res.json();
          setAnimes(data.animes ?? []);
        }
      } catch {
        // Silencioso; erro será visível na busca se o banco estiver offline
      } finally {
        setLoadingAnimes(false);
      }
    }
    loadAnimes();
  }, []);

  const executeSearch = useCallback(
    async (
      targetQuery: string,
      targetPage = 1,
      targetMode = mode,
      targetAnimes = selectedAnimeIds,
      targetContext = contextRadius,
      targetSort = sortBy
    ) => {
      const cleaned = targetQuery.trim();
      if (!cleaned) return;

      searchAbortRef.current?.abort();
      const controller = new AbortController();
      searchAbortRef.current = controller;

      setSearching(true);
      setError("");
      setSubmittedQuery(cleaned);

      try {
        const params = new URLSearchParams({
          q: cleaned,
          mode: targetMode,
          sort: targetSort,
          page: String(targetPage),
          limit: "25",
          context: String(targetContext),
        });

        if (targetAnimes.length > 0) {
          params.set("animeIds", targetAnimes.join(","));
        }

        const res = await fetch(`/api/search?${params.toString()}`, {
          signal: controller.signal,
        });
        const data = await res.json();

        if (!res.ok) {
          throw new Error(data.error || "Erro ao buscar legendas.");
        }

        setSearchData(data);
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          return;
        }
        setError(err instanceof Error ? err.message : "Erro na busca.");
      } finally {
        if (searchAbortRef.current === controller) {
          setSearching(false);
        }
      }
    },
    [mode, selectedAnimeIds, contextRadius, sortBy]
  );

  // Dispara busca automática quando vier de um link do Ranking (/?q=...&animeId=...)
  useEffect(() => {
    const urlKey = `${initialQuery}\u0000${initialAnimeId}`;
    if (urlKey === lastUrlKeyRef.current) return;
    lastUrlKeyRef.current = urlKey;

    if (initialQuery.trim()) {
      const targetAnimes = initialAnimeId ? [initialAnimeId] : [];
      setQuery(initialQuery);
      setSelectedAnimeIds(targetAnimes);
      executeSearch(initialQuery, 1, "smart", targetAnimes, 1, "episodes");
    }
  }, [initialQuery, initialAnimeId, executeSearch]);

  // Cancela requisições pendentes ao desmontar
  useEffect(() => {
    return () => {
      searchAbortRef.current?.abort();
      sceneAbortRef.current?.abort();
    };
  }, []);

  // Fecha modais com Escape
  useEffect(() => {
    if (!sceneModal && !bookmarkModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setSceneModal(null);
        setBookmarkModal(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [sceneModal, bookmarkModal]);

  function handleSearchSubmit(e: FormEvent) {
    e.preventDefault();
    executeSearch(query, 1);
  }

  function toggleAnime(id: string) {
    setSelectedAnimeIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }

  async function copyToClipboard(text: string, key: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1800);
    } catch {
      // Fallback ignorado
    }
  }

  async function openFullScene(match: SearchMatch) {
    sceneAbortRef.current?.abort();
    const controller = new AbortController();
    sceneAbortRef.current = controller;

    setSceneModal({ match, lines: [], loading: true });
    try {
      const res = await fetch(
        `/api/episodes/${match.episodeId}?around=${match.lineIndex}&window=15`,
        { signal: controller.signal }
      );
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Não foi possível carregar o trecho.");
      }
      setSceneModal({
        match,
        lines: data.lines ?? [],
        loading: false,
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        return;
      }
      setSceneModal((prev) =>
        prev
          ? {
              ...prev,
              loading: false,
              error:
                err instanceof Error
                  ? err.message
                  : "Erro ao carregar falas do episódio.",
            }
          : null
      );
    }
  }

  async function saveBookmark(e: FormEvent) {
    e.preventDefault();
    if (!bookmarkModal) return;

    setBookmarkModal((prev) =>
      prev ? { ...prev, saving: true, error: undefined } : null
    );
    const { match, videoTag, note } = bookmarkModal;

    try {
      const res = await fetch("/api/bookmarks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lineId: match.id,
          animeId: match.animeId,
          episodeId: match.episodeId,
          animeTitle: match.animeTitle,
          season: match.season,
          episodeNumber: match.episodeNumber,
          startMs: match.startMs,
          endMs: match.endMs,
          text: match.text,
          contextBefore: match.contextBefore.map((c) => c.text).join(" / "),
          contextAfter: match.contextAfter.map((c) => c.text).join(" / "),
          query: submittedQuery,
          videoTag,
          note,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Não foi possível salvar a cena.");
      }

      const newBookmarkId = data.bookmark?._id ?? "saved";
      setSearchData((prev) =>
        prev
          ? {
              ...prev,
              results: prev.results.map((r) =>
                r.id === match.id ? { ...r, bookmarkId: newBookmarkId } : r
              ),
            }
          : prev
      );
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

  const filteredAnimes = animes.filter((a) => {
    const q = animeFilterQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      a.title.toLowerCase().includes(q) ||
      (a.japaneseTitle ?? "").toLowerCase().includes(q) ||
      a.tags.some((t) => t.toLowerCase().includes(q))
    );
  });

  const selectedAnimeObjects = animes.filter((a) =>
    selectedAnimeIds.includes(a._id)
  );

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      {/* Hero / Barra de busca */}
      <section className="rounded-2xl border border-zinc-800/90 bg-zinc-900/50 p-5 shadow-xl sm:p-7">
        <div className="mb-5 flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-xl font-bold tracking-tight text-zinc-50 sm:text-2xl">
              Buscar palavra nas legendas
            </h1>
            <p className="mt-1 text-sm text-zinc-400">
              Digite uma palavra ou expressão em japonês para encontrar o anime,
              episódio e minutagem exata.
            </p>
          </div>
          {!loadingAnimes && animes.length > 0 && (
            <div className="text-xs text-zinc-400">
              Acervo:{" "}
              <span className="font-semibold text-zinc-200">
                {animes.length} {animes.length === 1 ? "anime" : "animes"}
              </span>{" "}
              ·{" "}
              <span className="font-semibold text-zinc-200">
                {animes
                  .reduce((sum, a) => sum + a.episodeCount, 0)
                  .toLocaleString("pt-BR")}{" "}
                episódios
              </span>
            </div>
          )}
        </div>

        <form onSubmit={handleSearchSubmit} className="space-y-4">
          <div className="flex flex-col gap-2.5 sm:flex-row">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-zinc-500" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Ex: やっぱり、食べる、じゃないか、なるほど..."
                className="font-jp w-full rounded-xl border border-zinc-700/80 bg-zinc-950 py-3.5 pl-12 pr-10 text-base text-zinc-100 placeholder:text-zinc-500 focus:border-rose-500 focus:outline-none focus:ring-2 focus:ring-rose-500/20"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  className="absolute right-3 top-1/2 -translate-y-1/2 rounded-md p-1 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200 cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
            <button
              type="submit"
              disabled={searching || !query.trim()}
              className="flex items-center justify-center gap-2 rounded-xl bg-rose-600 px-6 py-3.5 text-sm font-semibold text-white transition-colors hover:bg-rose-500 disabled:opacity-50 cursor-pointer"
            >
              {searching ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Search className="h-4 w-4" />
              )}
              Buscar
            </button>
          </div>

          {/* Controles de Modo + Filtro de Animes + Contexto */}
          <div className="flex flex-wrap items-center gap-3 pt-1">
            {/* Modo de busca */}
            <div className="inline-flex rounded-xl border border-zinc-800 bg-zinc-950 p-1">
              <button
                type="button"
                onClick={() => {
                  setMode("smart");
                  if (submittedQuery) executeSearch(submittedQuery, 1, "smart");
                }}
                className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                  mode === "smart"
                    ? "bg-rose-500/20 text-rose-300 ring-1 ring-inset ring-rose-500/40"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
                title="Usa Atlas Search (Kuromoji) para achar conjugações de verbos e adjetivos"
              >
                <Sparkles className="h-3.5 w-3.5" />
                Inteligente (Japonês)
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode("exact");
                  if (submittedQuery) executeSearch(submittedQuery, 1, "exact");
                }}
                className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                  mode === "exact"
                    ? "bg-zinc-800 text-zinc-100 ring-1 ring-inset ring-zinc-700"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
                title="Busca literal exata (estilo grep)"
              >
                <Code2 className="h-3.5 w-3.5" />
                Exata (Grep)
              </button>
            </div>

            {/* Botão Filtro de Animes */}
            <button
              type="button"
              onClick={() => setAnimeFilterOpen((o) => !o)}
              className={`flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-medium transition-colors cursor-pointer ${
                selectedAnimeIds.length > 0
                  ? "border-rose-500/40 bg-rose-500/15 text-rose-300"
                  : "border-zinc-800 bg-zinc-950 text-zinc-300 hover:border-zinc-700"
              }`}
            >
              <Filter className="h-3.5 w-3.5" />
              {selectedAnimeIds.length === 0
                ? "Filtrar animes (Todos)"
                : `${selectedAnimeIds.length} ${
                    selectedAnimeIds.length === 1
                      ? "anime selecionado"
                      : "animes selecionados"
                  }`}
            </button>

            {/* Ordenação + Contexto antes/depois */}
            <div className="flex flex-wrap items-center gap-3 text-xs text-zinc-400 ml-auto">
              <div className="flex items-center gap-1.5">
                <span>Ordenar:</span>
                <select
                  value={sortBy}
                  onChange={(e) => {
                    const val =
                      e.target.value === "relevance" ? "relevance" : "episodes";
                    setSortBy(val);
                    if (submittedQuery) {
                      executeSearch(
                        submittedQuery,
                        1,
                        mode,
                        selectedAnimeIds,
                        contextRadius,
                        val
                      );
                    }
                  }}
                  className="rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-200 focus:border-rose-500 focus:outline-none"
                >
                  <option value="episodes">Ordem dos episódios</option>
                  <option value="relevance">Relevância</option>
                </select>
              </div>

              <div className="flex items-center gap-1.5">
                <span>Contexto:</span>
                <select
                  value={contextRadius}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    setContextRadius(val);
                    if (submittedQuery)
                      executeSearch(
                        submittedQuery,
                        1,
                        mode,
                        selectedAnimeIds,
                        val,
                        sortBy
                      );
                  }}
                  className="rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-200 focus:border-rose-500 focus:outline-none"
                >
                  <option value={0}>Sem contexto</option>
                  <option value={1}>±1 fala</option>
                  <option value={2}>±2 falas</option>
                </select>
              </div>
            </div>
          </div>

          {/* Chips dos animes selecionados */}
          {selectedAnimeObjects.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              {selectedAnimeObjects.map((anime) => (
                <span
                  key={anime._id}
                  className="inline-flex items-center gap-1.5 rounded-full border border-rose-500/30 bg-rose-500/10 px-3 py-1 text-xs text-rose-200"
                >
                  {anime.title}
                  <button
                    type="button"
                    onClick={() => {
                      const nextIds = selectedAnimeIds.filter(
                        (id) => id !== anime._id
                      );
                      setSelectedAnimeIds(nextIds);
                      if (submittedQuery) {
                        executeSearch(submittedQuery, 1, mode, nextIds);
                      }
                    }}
                    className="rounded-full p-0.5 hover:bg-rose-500/30 cursor-pointer"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
              <button
                type="button"
                onClick={() => {
                  setSelectedAnimeIds([]);
                  if (submittedQuery) executeSearch(submittedQuery, 1, mode, []);
                }}
                className="text-xs text-zinc-400 underline hover:text-zinc-200 cursor-pointer"
              >
                Limpar filtro
              </button>
            </div>
          )}

          {/* Painel expansível para seleção múltipla de animes */}
          {animeFilterOpen && (
            <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-4">
              <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <input
                  type="text"
                  value={animeFilterQuery}
                  onChange={(e) => setAnimeFilterQuery(e.target.value)}
                  placeholder="Filtrar lista de animes..."
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-rose-500 focus:outline-none sm:max-w-xs"
                />
                <div className="flex items-center gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => setSelectedAnimeIds(animes.map((a) => a._id))}
                    className="text-zinc-400 hover:text-zinc-100 cursor-pointer"
                  >
                    Selecionar todos
                  </button>
                  <span className="text-zinc-700">|</span>
                  <button
                    type="button"
                    onClick={() => setSelectedAnimeIds([])}
                    className="text-zinc-400 hover:text-zinc-100 cursor-pointer"
                  >
                    Limpar
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAnimeFilterOpen(false);
                      if (submittedQuery) executeSearch(submittedQuery, 1);
                    }}
                    className="ml-2 rounded-lg bg-rose-600 px-3 py-1 font-medium text-white hover:bg-rose-500 cursor-pointer"
                  >
                    Aplicar
                  </button>
                </div>
              </div>

              {animes.length === 0 ? (
                <p className="py-4 text-center text-xs text-zinc-500">
                  Nenhum anime cadastrado ainda.{" "}
                  <Link href="/animes" className="text-rose-400 underline">
                    Cadastre e suba legendas aqui
                  </Link>
                  .
                </p>
              ) : (
                <div className="grid max-h-56 grid-cols-1 gap-2 overflow-y-auto pr-1 sm:grid-cols-2 lg:grid-cols-3">
                  {filteredAnimes.map((anime) => {
                    const checked = selectedAnimeIds.includes(anime._id);
                    return (
                      <button
                        key={anime._id}
                        type="button"
                        onClick={() => toggleAnime(anime._id)}
                        className={`flex items-center justify-between rounded-lg border px-3 py-2 text-left text-xs transition-colors cursor-pointer ${
                          checked
                            ? "border-rose-500/50 bg-rose-500/15 text-rose-100"
                            : "border-zinc-800 bg-zinc-900/60 text-zinc-300 hover:border-zinc-700"
                        }`}
                      >
                        <div className="min-w-0 pr-2">
                          <div className="truncate font-medium">
                            {anime.title}
                          </div>
                          {anime.japaneseTitle && (
                            <div className="font-jp truncate text-[11px] text-zinc-500">
                              {anime.japaneseTitle}
                            </div>
                          )}
                        </div>
                        <span className="shrink-0 rounded bg-zinc-800/80 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
                          {anime.episodeCount} ep
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </form>
      </section>

      {/* Estado vazio inicial quando não há animes */}
      {!loadingAnimes && animes.length === 0 && (
        <div className="mt-8 rounded-2xl border border-dashed border-zinc-800 bg-zinc-900/30 p-10 text-center">
          <Film className="mx-auto mb-3 h-10 w-10 text-zinc-600" />
          <h2 className="text-lg font-semibold text-zinc-200">
            Seu acervo ainda está vazio
          </h2>
          <p className="mx-auto mt-1.5 max-w-md text-sm text-zinc-400">
            Cadastre seu primeiro anime e faça upload de arquivos{" "}
            <code className="rounded bg-zinc-800 px-1.5 py-0.5 text-xs">.srt</code>,{" "}
            <code className="rounded bg-zinc-800 px-1.5 py-0.5 text-xs">.ass</code>,{" "}
            <code className="rounded bg-zinc-800 px-1.5 py-0.5 text-xs">.vtt</code> ou{" "}
            <code className="rounded bg-zinc-800 px-1.5 py-0.5 text-xs">.zip</code>{" "}
            para começar a buscar palavras.
          </p>
          <Link
            href="/animes"
            className="mt-5 inline-flex items-center gap-2 rounded-xl bg-rose-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-rose-500"
          >
            <Upload className="h-4 w-4" />
            Adicionar Animes &amp; Legendas
          </Link>
        </div>
      )}

      {/* Erro */}
      {error && (
        <div className="mt-6 rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-300">
          {error}
        </div>
      )}

      {/* Resultados */}
      {searchData && (
        <section className="mt-7 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-400">
            <div className="flex items-center gap-2">
              <span>
                <strong className="text-zinc-100">
                  {searchData.total.toLocaleString("pt-BR")}
                </strong>{" "}
                {searchData.total === 1 ? "ocorrência" : "ocorrências"} para{" "}
                <span className="font-jp rounded bg-zinc-800 px-2 py-0.5 text-zinc-100">
                  {submittedQuery}
                </span>
              </span>
              <span className="text-zinc-600">·</span>
              <span className="font-mono">{searchData.tookMs} ms</span>
            </div>

            <div className="flex items-center gap-2">
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                  searchData.engine === "atlas-japanese"
                    ? "bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/30"
                    : "bg-zinc-800 text-zinc-300"
                }`}
              >
                {searchData.engine === "atlas-japanese"
                  ? "Atlas Search · lucene.japanese"
                  : searchData.engine === "exact-fallback"
                    ? "Busca Exata (Fallback)"
                    : "Busca Exata (Grep)"}
              </span>
            </div>
          </div>

          {searchData.fallbackReason && (
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/25 bg-amber-500/10 p-3 text-xs text-amber-200">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
              <span>{searchData.fallbackReason}</span>
            </div>
          )}

          {searchData.results.length === 0 ? (
            <div className="rounded-2xl border border-zinc-800 bg-zinc-900/40 p-10 text-center">
              <p className="text-sm text-zinc-300">
                Nenhuma ocorrência encontrada para{" "}
                <strong className="font-jp text-zinc-100">
                  「{submittedQuery}」
                </strong>
                .
              </p>
              <p className="mt-1 text-xs text-zinc-500">
                Tente alternar entre o modo Inteligente e Exato, ou remover o
                filtro de animes.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {searchData.results.map((match) => {
                const seasonLabel =
                  match.season === 0
                    ? "OVA/Filme"
                    : `S${String(match.season).padStart(2, "0")}`;
                const epLabel = `EP ${String(match.episodeNumber).padStart(2, "0")}`;
                const shortTime = formatTimestamp(match.startMs);
                const fullTime = formatFullTimestamp(match.startMs);
                const copySummary = `${match.animeTitle} (${seasonLabel} ${epLabel}) @ ${shortTime} — ${match.text}`;

                return (
                  <article
                    key={match.id}
                    className="group rounded-2xl border border-zinc-800/90 bg-zinc-900/50 p-4 transition-colors hover:border-zinc-700 sm:p-5"
                  >
                    {/* Cabeçalho: Anime + Episódio + Minutagem */}
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/70 pb-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-zinc-100">
                          {match.animeTitle}
                        </span>
                        {match.animeJapaneseTitle && (
                          <span className="font-jp text-xs text-zinc-500">
                            {match.animeJapaneseTitle}
                          </span>
                        )}
                        <span className="rounded-md bg-zinc-800 px-2 py-0.5 font-mono text-xs font-medium text-zinc-300">
                          {seasonLabel} · {epLabel}
                        </span>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => copyToClipboard(shortTime, `ts-${match.id}`)}
                          title={`Copiar minutagem (${fullTime})`}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 font-mono text-xs font-semibold text-rose-300 transition-colors hover:bg-rose-500/20 cursor-pointer"
                        >
                          <Clock className="h-3.5 w-3.5" />
                          {copiedKey === `ts-${match.id}` ? "Copiado!" : shortTime}
                        </button>
                      </div>
                    </div>

                    {/* Contexto + Fala principal */}
                    <div className="my-3.5 space-y-1.5">
                      {match.contextBefore.map((ctx, idx) => (
                        <p
                          key={`b-${idx}`}
                          className="font-jp flex items-baseline gap-3 text-sm text-zinc-500"
                        >
                          <span className="w-12 shrink-0 font-mono text-[11px] text-zinc-600">
                            {formatTimestamp(ctx.startMs)}
                          </span>
                          <span>{ctx.text}</span>
                        </p>
                      ))}

                      <p className="font-jp flex items-baseline gap-3 rounded-xl bg-zinc-950/70 px-3 py-2.5 text-base font-medium leading-relaxed text-zinc-50 ring-1 ring-inset ring-zinc-800">
                        <span className="w-12 shrink-0 font-mono text-xs text-rose-400">
                          {shortTime}
                        </span>
                        <span className="flex flex-wrap items-baseline gap-2">
                          {match.speaker && (
                            <span className="rounded bg-zinc-800/90 px-1.5 py-0.5 text-[11px] font-normal text-zinc-400">
                              {match.speaker}
                            </span>
                          )}
                          <span>
                            <HighlightedText
                              text={match.text}
                              query={submittedQuery}
                            />
                          </span>
                        </span>
                      </p>

                      {match.contextAfter.map((ctx, idx) => (
                        <p
                          key={`a-${idx}`}
                          className="font-jp flex items-baseline gap-3 text-sm text-zinc-500"
                        >
                          <span className="w-12 shrink-0 font-mono text-[11px] text-zinc-600">
                            {formatTimestamp(ctx.startMs)}
                          </span>
                          <span>{ctx.text}</span>
                        </p>
                      ))}
                    </div>

                    {/* Ações */}
                    <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
                      <button
                        type="button"
                        onClick={() => copyToClipboard(copySummary, `sum-${match.id}`)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-zinc-300 hover:border-zinc-700 hover:text-zinc-100 cursor-pointer"
                      >
                        {copiedKey === `sum-${match.id}` ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-emerald-400" />
                            Copiado!
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" />
                            Copiar referência
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => openFullScene(match)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-zinc-300 hover:border-zinc-700 hover:text-zinc-100 cursor-pointer"
                      >
                        <MessageSquareText className="h-3.5 w-3.5" />
                        Ver trecho (±15)
                      </button>

                      <Link
                        href={`/episodes/${match.episodeId}?line=${match.lineIndex}&q=${encodeURIComponent(submittedQuery)}`}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-zinc-300 hover:border-rose-500/40 hover:text-rose-300"
                      >
                        <BookOpen className="h-3.5 w-3.5" />
                        Episódio completo
                      </Link>

                      <button
                        type="button"
                        onClick={() =>
                          setBookmarkModal({
                            match,
                            videoTag: submittedQuery ? `Vídeo: ${submittedQuery}` : "",
                            note: "",
                            saving: false,
                          })
                        }
                        className={`ml-auto inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 transition-colors cursor-pointer ${
                          match.bookmarkId
                            ? "border-amber-500/40 bg-amber-500/15 text-amber-300"
                            : "border-zinc-800 bg-zinc-950 text-zinc-300 hover:border-zinc-700 hover:text-zinc-100"
                        }`}
                      >
                        {match.bookmarkId ? (
                          <>
                            <BookmarkCheck className="h-3.5 w-3.5" />
                            Cena salva
                          </>
                        ) : (
                          <>
                            <BookmarkIcon className="h-3.5 w-3.5" />
                            Salvar p/ roteiro
                          </>
                        )}
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          {/* Paginação */}
          {searchData.totalPages > 1 && (
            <div className="flex items-center justify-center gap-3 pt-4">
              <button
                type="button"
                disabled={searchData.page <= 1 || searching}
                onClick={() => executeSearch(submittedQuery, searchData.page - 1)}
                className="inline-flex items-center gap-1 rounded-xl border border-zinc-800 bg-zinc-900 px-3.5 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-40 cursor-pointer"
              >
                <ChevronLeft className="h-4 w-4" />
                Anterior
              </button>
              <span className="text-xs text-zinc-400">
                Página <strong className="text-zinc-100">{searchData.page}</strong>{" "}
                de{" "}
                <strong className="text-zinc-100">{searchData.totalPages}</strong>
              </span>
              <button
                type="button"
                disabled={searchData.page >= searchData.totalPages || searching}
                onClick={() => executeSearch(submittedQuery, searchData.page + 1)}
                className="inline-flex items-center gap-1 rounded-xl border border-zinc-800 bg-zinc-900 px-3.5 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-40 cursor-pointer"
              >
                Próxima
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          )}
        </section>
      )}

      {/* Modal: Diálogo completo (±15 falas) */}
      {sceneModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          onClick={() => setSceneModal(null)}
        >
          <div
            className="flex max-h-[85vh] w-full max-w-2xl flex-col rounded-2xl border border-zinc-800 bg-zinc-950 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-zinc-800 px-5 py-4">
              <div>
                <h3 className="font-semibold text-zinc-100">
                  {sceneModal.match.animeTitle} ·{" "}
                  {sceneModal.match.season === 0
                    ? "OVA/Filme"
                    : `S${String(sceneModal.match.season).padStart(2, "0")}`}{" "}
                  EP {String(sceneModal.match.episodeNumber).padStart(2, "0")}
                </h3>
                <p className="text-xs text-zinc-400">
                  Trecho ao redor de {formatTimestamp(sceneModal.match.startMs)}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Link
                  href={`/episodes/${sceneModal.match.episodeId}?line=${sceneModal.match.lineIndex}&q=${encodeURIComponent(submittedQuery)}`}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:border-rose-500/40 hover:text-rose-300"
                >
                  <BookOpen className="h-3.5 w-3.5" />
                  Abrir episódio inteiro
                </Link>
                <button
                  type="button"
                  onClick={() => setSceneModal(null)}
                  className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 cursor-pointer"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-1.5">
              {sceneModal.loading ? (
                <div className="flex items-center justify-center py-12 text-zinc-400">
                  <Loader2 className="h-5 w-5 animate-spin mr-2" />
                  Carregando falas do episódio...
                </div>
              ) : sceneModal.error ? (
                <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-center text-xs text-rose-300">
                  {sceneModal.error}
                </div>
              ) : (
                sceneModal.lines.map((line) => {
                  const isTarget = line.i === sceneModal.match.lineIndex;
                  return (
                    <div
                      key={line._id}
                      className={`font-jp flex items-baseline gap-3 rounded-lg px-3 py-2 text-sm ${
                        isTarget
                          ? "bg-rose-500/15 text-zinc-50 font-medium ring-1 ring-rose-500/40"
                          : "text-zinc-400"
                      }`}
                    >
                      <span
                        className={`w-14 shrink-0 font-mono text-xs ${
                          isTarget ? "text-rose-400" : "text-zinc-600"
                        }`}
                      >
                        {formatTimestamp(line.st)}
                      </span>
                      <span className="flex flex-wrap items-baseline gap-2">
                        {line.sp && (
                          <span className="rounded bg-zinc-800/80 px-1.5 py-0.5 text-[10px] font-normal text-zinc-400">
                            {line.sp}
                          </span>
                        )}
                        <span>
                          {isTarget ? (
                            <HighlightedText
                              text={line.t}
                              query={submittedQuery}
                            />
                          ) : (
                            line.t
                          )}
                        </span>
                      </span>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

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
                {bookmarkModal.match.animeTitle} ·{" "}
                {bookmarkModal.match.season === 0
                  ? "OVA/Filme"
                  : `S${String(bookmarkModal.match.season).padStart(2, "0")}`}{" "}
                EP {String(bookmarkModal.match.episodeNumber).padStart(2, "0")} @{" "}
                <span className="font-mono text-rose-400">
                  {formatTimestamp(bookmarkModal.match.startMs)}
                </span>
              </div>
              <p className="font-jp mt-1.5 text-sm text-zinc-100">
                {bookmarkModal.match.text}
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
                  placeholder="Ex: Boa expressão de surpresa, áudio bem claro..."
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

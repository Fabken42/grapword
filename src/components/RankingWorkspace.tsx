"use client";

import { useEffect, useState, useCallback, useRef, type FormEvent } from "react";
import Link from "next/link";
import {
  BarChart3,
  RefreshCw,
  Ban,
  Search,
  GitMerge,
  Sparkles,
  Loader2,
  Plus,
  Trash2,
  Copy,
  Check,
  AlertTriangle,
  SlidersHorizontal,
  X,
  ShieldBan,
  ArrowRight,
  Hash,
  BookOpen,
} from "lucide-react";

interface AnimeOption {
  _id: string;
  title: string;
  japaneseTitle?: string;
  episodeCount: number;
  lineCount: number;
}

interface RankedVariant {
  form: string;
  count: number;
}

interface RankedWord {
  word: string;
  reading: string;
  pos: string;
  posDetail: string;
  count: number;
  episodeCount: number;
  variants: RankedVariant[];
}

interface RankingResponse {
  anime: AnimeOption;
  computed: boolean;
  stale: boolean;
  processedEpisodes: number;
  totalEpisodes: number;
  totalTokens: number;
  updatedAt: string | null;
  items: RankedWord[];
  totalUniqueAfterFilters: number;
  blacklistCount: number;
}

interface BlacklistItem {
  _id: string;
  word: string;
  reading: string;
  category: string;
}

interface AliasItem {
  _id: string;
  source: string;
  target: string;
}

interface CustomTermCountResponse {
  animeTitle: string;
  totalEpisodes: number;
  forms: string[];
  totalCount: number;
  matchingLines: number;
  episodeCount: number;
  breakdown: Array<{ form: string; count: number }>;
  topEpisodes: Array<{
    episodeId: string;
    season: number;
    episodeNumber: number;
    count: number;
  }>;
  tookMs: number;
}

const LAST_RANKING_ANIME_KEY = "grepword:ranking:lastAnimeId";

const POS_LABELS: Record<string, string> = {
  名詞: "Substantivo",
  動詞: "Verbo",
  形容詞: "Adjetivo",
  副詞: "Advérbio",
  感動詞: "Interjeição",
  連体詞: "Determinante",
  接続詞: "Conectivo",
};

export function RankingWorkspace() {
  const [activeTab, setActiveTab] = useState<"ranking" | "blacklist" | "aliases">(
    "ranking"
  );

  // Lista de animes
  const [animes, setAnimes] = useState<AnimeOption[]>([]);
  const [selectedAnimeId, setSelectedAnimeId] = useState("");
  const [loadingAnimes, setLoadingAnimes] = useState(true);

  // Filtros do ranking
  const [limit, setLimit] = useState(20);
  const [posFilter, setPosFilter] = useState("");
  const [unifyVariants, setUnifyVariants] = useState(true);
  const [hidePronouns, setHidePronouns] = useState(true);
  const [hideProperNouns, setHideProperNouns] = useState(false);
  const [hideInterjections, setHideInterjections] = useState(true);

  // Dados do ranking
  const [ranking, setRanking] = useState<RankingResponse | null>(null);
  const [loadingRanking, setLoadingRanking] = useState(false);
  const [rankingError, setRankingError] = useState("");
  const rankingAbortRef = useRef<AbortController | null>(null);

  // Cálculo em lotes
  const [computing, setComputing] = useState(false);
  const [computeProgress, setComputeProgress] = useState({ done: 0, total: 0 });

  // Lista negra global
  const [blacklist, setBlacklist] = useState<BlacklistItem[]>([]);
  const [blacklistFilter, setBlacklistFilter] = useState("");
  const [newBlackWord, setNewBlackWord] = useState("");
  const [newBlackReading, setNewBlackReading] = useState("");
  const [savingBlack, setSavingBlack] = useState(false);
  const [seedingDefaults, setSeedingDefaults] = useState(false);
  const [blacklistError, setBlacklistError] = useState("");

  // Aliases (unificação manual)
  const [aliases, setAliases] = useState<AliasItem[]>([]);
  const [newAliasSource, setNewAliasSource] = useState("");
  const [newAliasTarget, setNewAliasTarget] = useState("");
  const [savingAlias, setSavingAlias] = useState(false);
  const [aliasError, setAliasError] = useState("");

  // Modal rápido de mesclagem
  const [mergeModal, setMergeModal] = useState<{
    source: string;
    target: string;
    saving: boolean;
    error?: string;
  } | null>(null);

  const [copiedRanking, setCopiedRanking] = useState(false);

  // Contador de palavra/expressão específica (múltiplas grafias)
  const [customTermInput, setCustomTermInput] = useState("");
  const [customTermResult, setCustomTermResult] =
    useState<CustomTermCountResponse | null>(null);
  const [countingTerm, setCountingTerm] = useState(false);
  const [customTermError, setCustomTermError] = useState("");
  const [copiedCustomTerm, setCopiedCustomTerm] = useState(false);

  // Carrega animes, lista negra e aliases
  useEffect(() => {
    async function init() {
      try {
        const [animesRes, blRes, alRes] = await Promise.all([
          fetch("/api/animes"),
          fetch("/api/blacklist"),
          fetch("/api/aliases"),
        ]);

        if (animesRes.ok) {
          const data = await animesRes.json();
          const list: AnimeOption[] = data.animes ?? [];
          setAnimes(list);
          if (list.length > 0) {
            let savedId: string | null = null;
            try {
              savedId = window.localStorage.getItem(LAST_RANKING_ANIME_KEY);
            } catch {
              savedId = null;
            }
            const matchedSaved =
              savedId && list.some((a) => a._id === savedId) ? savedId : null;
            setSelectedAnimeId(matchedSaved ?? list[0]._id);
          }
        }
        if (blRes.ok) {
          const data = await blRes.json();
          setBlacklist(data.items ?? []);
        }
        if (alRes.ok) {
          const data = await alRes.json();
          setAliases(data.items ?? []);
        }
        if (!animesRes.ok) {
          setRankingError("Não foi possível carregar a lista de animes.");
        }
      } catch {
        setRankingError("Erro de conexão ao carregar dados do ranking.");
      } finally {
        setLoadingAnimes(false);
      }
    }
    init();
  }, []);

  // Fecha modal de mesclagem com Escape
  useEffect(() => {
    if (!mergeModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMergeModal(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mergeModal]);

  const fetchRanking = useCallback(
    async (animeId = selectedAnimeId) => {
      if (!animeId) return;
      rankingAbortRef.current?.abort();
      const controller = new AbortController();
      rankingAbortRef.current = controller;

      setLoadingRanking(true);
      setRankingError("");

      try {
        const params = new URLSearchParams({
          limit: String(limit),
          unifyVariants: String(unifyVariants),
          hidePronouns: String(hidePronouns),
          hideProperNouns: String(hideProperNouns),
          hideInterjections: String(hideInterjections),
          hideConjunctions: "true",
        });
        if (posFilter) params.set("pos", posFilter);

        const res = await fetch(`/api/ranking/${animeId}?${params.toString()}`, {
          signal: controller.signal,
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || "Erro ao carregar ranking.");
        }
        setRanking(data);
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          return;
        }
        setRankingError(
          err instanceof Error ? err.message : "Erro ao consultar ranking."
        );
      } finally {
        if (rankingAbortRef.current === controller) {
          setLoadingRanking(false);
        }
      }
    },
    [
      selectedAnimeId,
      limit,
      unifyVariants,
      hidePronouns,
      hideProperNouns,
      hideInterjections,
      posFilter,
    ]
  );

  // Salva último anime escolhido e limpa o contador personalizado APENAS quando troca de anime
  useEffect(() => {
    if (selectedAnimeId) {
      try {
        window.localStorage.setItem(LAST_RANKING_ANIME_KEY, selectedAnimeId);
      } catch {
        // ignore storage errors
      }
      setCustomTermResult(null);
      setCustomTermError("");
    }
  }, [selectedAnimeId]);

  useEffect(() => {
    if (selectedAnimeId) {
      fetchRanking(selectedAnimeId);
    }
    return () => {
      rankingAbortRef.current?.abort();
    };
  }, [selectedAnimeId, fetchRanking]);

  async function handleCountCustomTerm(e: FormEvent) {
    e.preventDefault();
    if (!selectedAnimeId || !customTermInput.trim()) return;

    setCountingTerm(true);
    setCustomTermError("");

    try {
      const res = await fetch(`/api/ranking/${selectedAnimeId}/count`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ forms: [customTermInput.trim()] }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Erro ao contar ocorrências.");
      }
      setCustomTermResult(data);
    } catch (err) {
      setCustomTermError(
        err instanceof Error ? err.message : "Erro ao contar termo."
      );
    } finally {
      setCountingTerm(false);
    }
  }

  async function copyCustomTermSummary() {
    if (!customTermResult) return;
    const formsLabel = customTermResult.forms.join(" / ");
    const breakdownText =
      customTermResult.breakdown.length > 1
        ? ` (${customTermResult.breakdown
            .map((b) => `${b.form}: ${b.count}x`)
            .join(" · ")})`
        : "";
    const text = `${customTermResult.animeTitle}: ${formsLabel} — ${customTermResult.totalCount}x em ${customTermResult.episodeCount}/${customTermResult.totalEpisodes} episódios${breakdownText}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedCustomTerm(true);
      setTimeout(() => setCopiedCustomTerm(false), 1800);
    } catch {
      // ignore
    }
  }

  async function runCompute(reset: boolean) {
    if (!selectedAnimeId) return;
    setComputing(true);
    setRankingError("");
    setComputeProgress({ done: 0, total: ranking?.totalEpisodes ?? 0 });

    try {
      let isFirstBatch = true;
      let finished = false;

      while (!finished) {
        const res = await fetch(`/api/ranking/${selectedAnimeId}/compute`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            reset: isFirstBatch ? reset : false,
            batchSize: 10,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || "Erro ao calcular ranking.");
        }

        isFirstBatch = false;
        setComputeProgress({
          done: data.processedEpisodes ?? 0,
          total: data.totalEpisodes ?? 0,
        });
        finished = Boolean(data.done);
      }

      await fetchRanking(selectedAnimeId);
    } catch (err) {
      setRankingError(
        err instanceof Error ? err.message : "Falha durante o cálculo."
      );
    } finally {
      setComputing(false);
    }
  }

  async function quickBlacklistWord(item: RankedWord) {
    setRankingError("");
    try {
      const res = await fetch("/api/blacklist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          word: item.word,
          reading: item.reading,
          category: POS_LABELS[item.pos] ?? "manual",
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Erro ao adicionar à lista negra.");
      }
      if (data.item) {
        setBlacklist((prev) => {
          if (prev.some((b) => b._id === data.item._id)) return prev;
          return [data.item, ...prev];
        });
      }
      await fetchRanking();
    } catch (err) {
      setRankingError(
        err instanceof Error ? err.message : "Erro ao bloquear palavra."
      );
    }
  }

  async function handleSeedDefaults() {
    setSeedingDefaults(true);
    setBlacklistError("");
    setRankingError("");
    try {
      const res = await fetch("/api/blacklist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ seedDefaults: true }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Erro ao carregar lista padrão.");
      }
      setBlacklist(data.items ?? []);
      await fetchRanking();
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Erro ao carregar lista padrão.";
      setBlacklistError(msg);
      setRankingError(msg);
    } finally {
      setSeedingDefaults(false);
    }
  }

  async function handleAddBlacklist(e: FormEvent) {
    e.preventDefault();
    if (!newBlackWord.trim()) return;
    setSavingBlack(true);
    setBlacklistError("");
    try {
      const res = await fetch("/api/blacklist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          word: newBlackWord.trim(),
          reading: newBlackReading.trim(),
          category: "manual",
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Erro ao bloquear palavra.");
      }
      if (data.item) {
        setBlacklist((prev) => [
          data.item,
          ...prev.filter((b) => b._id !== data.item._id),
        ]);
      }
      setNewBlackWord("");
      setNewBlackReading("");
      await fetchRanking();
    } catch (err) {
      setBlacklistError(
        err instanceof Error ? err.message : "Erro ao bloquear palavra."
      );
    } finally {
      setSavingBlack(false);
    }
  }

  async function handleRemoveBlacklist(id: string) {
    setBlacklistError("");
    try {
      const res = await fetch(`/api/blacklist/${id}`, { method: "DELETE" });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "Erro ao remover palavra.");
      }
      setBlacklist((prev) => prev.filter((b) => b._id !== id));
      await fetchRanking();
    } catch (err) {
      setBlacklistError(
        err instanceof Error ? err.message : "Erro ao remover da lista negra."
      );
    }
  }

  async function handleAddAlias(e: FormEvent) {
    e.preventDefault();
    if (!newAliasSource.trim() || !newAliasTarget.trim()) return;
    setSavingAlias(true);
    setAliasError("");
    try {
      const res = await fetch("/api/aliases", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          source: newAliasSource.trim(),
          target: newAliasTarget.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Erro ao salvar regra de unificação.");
      }
      if (data.item) {
        setAliases((prev) => [
          data.item,
          ...prev.filter((a) => a._id !== data.item._id),
        ]);
      }
      setNewAliasSource("");
      setNewAliasTarget("");
      await fetchRanking();
    } catch (err) {
      setAliasError(
        err instanceof Error ? err.message : "Erro ao salvar unificação."
      );
    } finally {
      setSavingAlias(false);
    }
  }

  async function handleConfirmQuickMerge(e: FormEvent) {
    e.preventDefault();
    if (!mergeModal || !mergeModal.target.trim()) return;
    setMergeModal((prev) =>
      prev ? { ...prev, saving: true, error: undefined } : null
    );
    try {
      const res = await fetch("/api/aliases", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          source: mergeModal.source.trim(),
          target: mergeModal.target.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Erro ao unificar grafias.");
      }
      if (data.item) {
        setAliases((prev) => [
          data.item,
          ...prev.filter((a) => a._id !== data.item._id),
        ]);
      }
      setMergeModal(null);
      await fetchRanking();
    } catch (err) {
      setMergeModal((prev) =>
        prev
          ? {
              ...prev,
              saving: false,
              error:
                err instanceof Error ? err.message : "Erro ao unificar grafias.",
            }
          : null
      );
    }
  }

  async function handleRemoveAlias(id: string) {
    setAliasError("");
    try {
      const res = await fetch(`/api/aliases/${id}`, { method: "DELETE" });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "Erro ao remover regra.");
      }
      setAliases((prev) => prev.filter((a) => a._id !== id));
      await fetchRanking();
    } catch (err) {
      setAliasError(
        err instanceof Error ? err.message : "Erro ao remover regra."
      );
    }
  }

  async function copyRankingMarkdown() {
    if (!ranking || ranking.items.length === 0) return;
    const lines = [
      `# Top ${ranking.items.length} palavras mais faladas em ${ranking.anime.title}`,
      "",
      ...ranking.items.map((item, idx) => {
        const readingPart =
          item.reading && item.reading !== item.word ? ` (${item.reading})` : "";
        const variantsPart =
          item.variants.length > 1
            ? ` [${item.variants.map((v) => `${v.form}: ${v.count}`).join(" · ")}]`
            : "";
        return `${idx + 1}. **${item.word}**${readingPart} — **${item.count}x** (${item.episodeCount}/${ranking.totalEpisodes} eps)${variantsPart}`;
      }),
    ].join("\n");

    try {
      await navigator.clipboard.writeText(lines);
      setCopiedRanking(true);
      setTimeout(() => setCopiedRanking(false), 1800);
    } catch {
      // ignore
    }
  }

  const maxCount = ranking?.items[0]?.count ?? 1;
  const filteredBlacklist = blacklist.filter((b) => {
    const q = blacklistFilter.trim().toLowerCase();
    if (!q) return true;
    return (
      b.word.toLowerCase().includes(q) ||
      b.reading.toLowerCase().includes(q) ||
      b.category.toLowerCase().includes(q)
    );
  });

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
      {/* Cabeçalho + Abas */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-zinc-50 sm:text-2xl">
            Ranking de Palavras por Anime
          </h1>
          <p className="mt-1 text-sm text-zinc-400">
            Descubra as palavras mais repetidas em cada anime (com unificação de
            conjugações e grafias como{" "}
            <span className="font-jp text-zinc-200">僕 / ぼく / ボク</span>).
          </p>
        </div>

        <div className="inline-flex rounded-xl border border-zinc-800 bg-zinc-900/70 p-1">
          <button
            type="button"
            onClick={() => setActiveTab("ranking")}
            className={`flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors cursor-pointer ${
              activeTab === "ranking"
                ? "bg-rose-500/20 text-rose-300 ring-1 ring-inset ring-rose-500/40"
                : "text-zinc-400 hover:text-zinc-100"
            }`}
          >
            <BarChart3 className="h-3.5 w-3.5" />
            Ranking
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("blacklist")}
            className={`flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors cursor-pointer ${
              activeTab === "blacklist"
                ? "bg-rose-500/20 text-rose-300 ring-1 ring-inset ring-rose-500/40"
                : "text-zinc-400 hover:text-zinc-100"
            }`}
          >
            <ShieldBan className="h-3.5 w-3.5" />
            Lista Negra ({blacklist.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("aliases")}
            className={`flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors cursor-pointer ${
              activeTab === "aliases"
                ? "bg-rose-500/20 text-rose-300 ring-1 ring-inset ring-rose-500/40"
                : "text-zinc-400 hover:text-zinc-100"
            }`}
          >
            <GitMerge className="h-3.5 w-3.5" />
            Unificações ({aliases.length})
          </button>
        </div>
      </div>

      {/* ==================== ABA 1: RANKING ==================== */}
      {activeTab === "ranking" && (
        <div className="space-y-5">
          {/* Aviso de Lista Negra vazia */}
          {!loadingAnimes && blacklist.length === 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-200">
              <div className="flex items-start gap-2.5">
                <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                <div>
                  <strong className="text-amber-100">
                    Sua Lista Negra global ainda está vazia.
                  </strong>{" "}
                  Carregue nossa lista inicial com 59 palavras ultra-comuns (
                  <span className="font-jp">
                    私, あなた, する, いる, ある, こと, もの, だから...
                  </span>
                  ) para deixar o Top 20 focado no vocabulário marcante de cada
                  anime.
                </div>
              </div>
              <button
                type="button"
                disabled={seedingDefaults}
                onClick={handleSeedDefaults}
                className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-3.5 py-2 text-xs font-semibold text-zinc-950 hover:bg-amber-400 disabled:opacity-50 cursor-pointer"
              >
                {seedingDefaults ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                Carregar lista padrão
              </button>
            </div>
          )}

          {/* Barra de seleção de anime e filtros */}
          <section className="rounded-2xl border border-zinc-800/90 bg-zinc-900/50 p-5 space-y-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
              <div className="flex-1">
                <label className="mb-1.5 block text-xs font-medium text-zinc-400">
                  Selecione o anime
                </label>
                <select
                  value={selectedAnimeId}
                  onChange={(e) => setSelectedAnimeId(e.target.value)}
                  disabled={animes.length === 0 || computing}
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2.5 text-sm text-zinc-100 focus:border-rose-500 focus:outline-none"
                >
                  {animes.length === 0 ? (
                    <option value="">Nenhum anime cadastrado</option>
                  ) : (
                    animes.map((a) => (
                      <option key={a._id} value={a._id}>
                        {a.title} ({a.episodeCount} eps ·{" "}
                        {a.lineCount.toLocaleString("pt-BR")} falas)
                      </option>
                    ))
                  )}
                </select>
              </div>

              <div className="w-full sm:w-32">
                <label className="mb-1.5 block text-xs font-medium text-zinc-400">
                  Mostrar
                </label>
                <select
                  value={limit}
                  onChange={(e) => setLimit(Number(e.target.value))}
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2.5 text-sm text-zinc-100 focus:border-rose-500 focus:outline-none"
                >
                  <option value={10}>Top 10</option>
                  <option value={20}>Top 20</option>
                  <option value={50}>Top 50</option>
                  <option value={100}>Top 100</option>
                </select>
              </div>

              <div className="w-full sm:w-44">
                <label className="mb-1.5 block text-xs font-medium text-zinc-400">
                  Classe gramatical
                </label>
                <select
                  value={posFilter}
                  onChange={(e) => setPosFilter(e.target.value)}
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2.5 text-sm text-zinc-100 focus:border-rose-500 focus:outline-none"
                >
                  <option value="">Todas as classes</option>
                  <option value="名詞">Substantivos (名詞)</option>
                  <option value="動詞">Verbos (動詞)</option>
                  <option value="形容詞">Adjetivos-i (形容詞)</option>
                  <option value="副詞">Advérbios (副詞)</option>
                </select>
              </div>

              <button
                type="button"
                disabled={computing || !selectedAnimeId}
                onClick={() => runCompute(!ranking?.stale)}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-rose-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-rose-500 disabled:opacity-50 cursor-pointer"
              >
                {computing ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <RefreshCw className="h-4 w-4" />
                )}
                {computing
                  ? `Analisando ${computeProgress.done}/${computeProgress.total}`
                  : ranking?.computed
                    ? ranking.stale
                      ? "Atualizar Ranking"
                      : "Recalcular"
                    : "Calcular Ranking"}
              </button>
            </div>

            {/* Toggles instantâneos */}
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-zinc-800/70 pt-3.5 text-xs text-zinc-300">
              <span className="inline-flex items-center gap-1.5 text-zinc-500">
                <SlidersHorizontal className="h-3.5 w-3.5" />
                Filtros instantâneos:
              </span>
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={unifyVariants}
                  onChange={(e) => setUnifyVariants(e.target.checked)}
                  className="accent-rose-500"
                />
                Unificar escritas (僕/ぼく/ボク)
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={hidePronouns}
                  onChange={(e) => setHidePronouns(e.target.checked)}
                  className="accent-rose-500"
                />
                Ocultar pronomes
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={hideProperNouns}
                  onChange={(e) => setHideProperNouns(e.target.checked)}
                  className="accent-rose-500"
                />
                Ocultar nomes próprios
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={hideInterjections}
                  onChange={(e) => setHideInterjections(e.target.checked)}
                  className="accent-rose-500"
                />
                Ocultar interjeições
              </label>
            </div>

            {/* Barra de progresso do cálculo */}
            {computing && computeProgress.total > 0 && (
              <div className="space-y-1.5 pt-1">
                <div className="flex justify-between text-xs text-zinc-400">
                  <span>
                    Tokenizando episódios com Kuromoji (em lotes de 10)...
                  </span>
                  <span className="font-mono">
                    {computeProgress.done}/{computeProgress.total} eps
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-zinc-800">
                  <div
                    className="h-full rounded-full bg-rose-500 transition-all"
                    style={{
                      width: `${Math.max(
                        5,
                        Math.round(
                          (computeProgress.done / computeProgress.total) * 100
                        )
                      )}%`,
                    }}
                  />
                </div>
              </div>
            )}
          </section>

          {/* Contador de palavra / expressão específica com múltiplas grafias */}
          {selectedAnimeId && (
            <section className="rounded-2xl border border-zinc-800/90 bg-zinc-900/40 p-5 space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
                    <Hash className="h-4 w-4 text-rose-400" />
                    Contar palavra ou expressão específica neste anime
                  </h2>
                  <p className="mt-0.5 text-xs text-zinc-400">
                    Ideal para termos compostos ou frases inteiras (ex:{" "}
                    <span className="font-jp text-zinc-300">
                      デスノート, デス・ノート
                    </span>{" "}
                    ou{" "}
                    <span className="font-jp text-zinc-300">
                      死神, しにがみ, シニガミ
                    </span>
                    ). Separe várias grafias por vírgula para somar tudo junto.
                  </p>
                </div>
              </div>

              <form
                onSubmit={handleCountCustomTerm}
                className="flex flex-col gap-2.5 sm:flex-row"
              >
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
                  <input
                    type="text"
                    value={customTermInput}
                    onChange={(e) => setCustomTermInput(e.target.value)}
                    placeholder="Ex: デスノート, デス・ノート  ou  僕, ぼく, ボク"
                    className="font-jp w-full rounded-xl border border-zinc-800 bg-zinc-950 py-2.5 pl-10 pr-9 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-rose-500 focus:outline-none"
                  />
                  {customTermInput && (
                    <button
                      type="button"
                      onClick={() => {
                        setCustomTermInput("");
                        setCustomTermResult(null);
                        setCustomTermError("");
                      }}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-zinc-500 hover:text-zinc-200 cursor-pointer"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={countingTerm || !customTermInput.trim()}
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-zinc-100 px-5 py-2.5 text-xs font-semibold text-zinc-950 transition-colors hover:bg-white disabled:opacity-40 cursor-pointer"
                >
                  {countingTerm ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Hash className="h-4 w-4" />
                  )}
                  Contar
                </button>
              </form>

              {customTermError && (
                <p className="text-xs text-rose-400">{customTermError}</p>
              )}

              {customTermResult && (
                <div className="rounded-xl border border-zinc-800 bg-zinc-950/80 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-baseline gap-3">
                      <span className="font-mono text-2xl font-bold text-rose-400">
                        {customTermResult.totalCount.toLocaleString("pt-BR")}x
                      </span>
                      <span className="text-xs text-zinc-300">
                        em{" "}
                        <strong className="text-zinc-100">
                          {customTermResult.episodeCount}/
                          {customTermResult.totalEpisodes}
                        </strong>{" "}
                        episódios ({customTermResult.matchingLines.toLocaleString("pt-BR")}{" "}
                        {customTermResult.matchingLines === 1 ? "fala" : "falas"})
                      </span>
                      <span className="font-mono text-[11px] text-zinc-500">
                        · {customTermResult.tookMs} ms
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={copyCustomTermSummary}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-200 hover:bg-zinc-800 cursor-pointer"
                      >
                        {copiedCustomTerm ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-emerald-400" />
                            Copiado!
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" />
                            Copiar dado
                          </>
                        )}
                      </button>

                      {customTermResult.breakdown[0] && (
                        <Link
                          href={`/?q=${encodeURIComponent(customTermResult.breakdown[0].form)}&animeId=${selectedAnimeId}`}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600/20 px-2.5 py-1.5 text-xs font-medium text-rose-300 ring-1 ring-inset ring-rose-500/40 hover:bg-rose-600/30"
                        >
                          <Search className="h-3.5 w-3.5" />
                          Ver cenas
                        </Link>
                      )}
                    </div>
                  </div>

                  {/* Detalhamento por grafia */}
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="text-zinc-500">Por grafia:</span>
                    {customTermResult.breakdown.map((b) => (
                      <Link
                        key={b.form}
                        href={`/?q=${encodeURIComponent(b.form)}&animeId=${selectedAnimeId}`}
                        title={`Buscar cenas com "${b.form}"`}
                        className="font-jp inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1 text-zinc-200 hover:border-rose-500/40 hover:text-rose-300"
                      >
                        <span>{b.form}</span>
                        <span className="font-mono text-[11px] font-semibold text-rose-400">
                          {b.count}x
                        </span>
                      </Link>
                    ))}
                  </div>

                  {/* Top episódios onde mais apareceu */}
                  {customTermResult.topEpisodes.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2 border-t border-zinc-800/70 pt-2.5 text-xs">
                      <span className="text-zinc-500">
                        Episódios com mais ocorrências:
                      </span>
                      {customTermResult.topEpisodes.map((ep) => {
                        const sLabel =
                          ep.season === 0
                            ? "OVA"
                            : `S${String(ep.season).padStart(2, "0")}`;
                        const epLabel = `EP ${String(ep.episodeNumber).padStart(2, "0")}`;
                        const topForm =
                          customTermResult.breakdown[0]?.form ?? "";
                        return (
                          <Link
                            key={ep.episodeId}
                            href={`/episodes/${ep.episodeId}${topForm ? `?q=${encodeURIComponent(topForm)}` : ""}`}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900/80 px-2.5 py-1 font-mono text-[11px] text-zinc-300 hover:border-rose-500/40 hover:text-rose-300"
                          >
                            <BookOpen className="h-3 w-3 text-zinc-500" />
                            <span>
                              {sLabel} {epLabel}
                            </span>
                            <span className="font-semibold text-rose-400">
                              {ep.count}x
                            </span>
                          </Link>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </section>
          )}

          {rankingError && (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-300">
              {rankingError}
            </div>
          )}

          {/* Aviso de ranking desatualizado */}
          {ranking?.computed && ranking.stale && !computing && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 text-amber-400" />
                <span>
                  Este anime teve episódios adicionados, removidos ou
                  atualizados ({ranking.processedEpisodes}/
                  {ranking.totalEpisodes} analisados).
                </span>
              </div>
              <button
                type="button"
                onClick={() => runCompute(true)}
                className="rounded-lg bg-amber-500 px-3 py-1 font-semibold text-zinc-950 hover:bg-amber-400 cursor-pointer"
              >
                Recalcular agora
              </button>
            </div>
          )}

          {/* Conteúdo do Ranking */}
          {loadingAnimes || loadingRanking ? (
            <div className="flex items-center justify-center py-16 text-sm text-zinc-400">
              <Loader2 className="mr-2 h-4 w-4 animate-spin text-rose-400" />
              Carregando ranking...
            </div>
          ) : !selectedAnimeId ? (
            <div className="rounded-2xl border border-dashed border-zinc-800 p-10 text-center text-sm text-zinc-400">
              Cadastre um anime e envie legendas primeiro em{" "}
              <Link href="/animes" className="text-rose-400 underline">
                Animes &amp; Upload
              </Link>
              .
            </div>
          ) : ranking && !ranking.computed ? (
            <div className="rounded-2xl border border-dashed border-zinc-800 bg-zinc-900/30 p-10 text-center">
              <BarChart3 className="mx-auto mb-3 h-10 w-10 text-zinc-600" />
              <h2 className="text-base font-semibold text-zinc-200">
                Ranking ainda não calculado para {ranking.anime.title}
              </h2>
              <p className="mx-auto mt-1.5 max-w-md text-xs text-zinc-400">
                O cálculo usa o analisador morfológico Kuromoji nos{" "}
                {ranking.totalEpisodes} episódios e salva o resumo no MongoDB.
                Depois disso, abrir o ranking e ajustar filtros ou lista negra é
                instantâneo.
              </p>
              <button
                type="button"
                disabled={computing || ranking.totalEpisodes === 0}
                onClick={() => runCompute(true)}
                className="mt-5 inline-flex items-center gap-2 rounded-xl bg-rose-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-rose-500 disabled:opacity-50 cursor-pointer"
              >
                <Sparkles className="h-4 w-4" />
                Calcular Ranking Agora
              </button>
            </div>
          ) : ranking && ranking.items.length > 0 ? (
            <section className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-400">
                <div>
                  Mostrando{" "}
                  <strong className="text-zinc-100">
                    Top {ranking.items.length}
                  </strong>{" "}
                  de{" "}
                  <strong className="text-zinc-100">
                    {ranking.totalUniqueAfterFilters.toLocaleString("pt-BR")}
                  </strong>{" "}
                  palavras únicas ·{" "}
                  {ranking.processedEpisodes}/{ranking.totalEpisodes} episódios
                  analisados
                </div>
                <button
                  type="button"
                  onClick={copyRankingMarkdown}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800 cursor-pointer"
                >
                  {copiedRanking ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                      Ranking copiado!
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5 text-rose-400" />
                      Copiar Top {ranking.items.length} (Markdown)
                    </>
                  )}
                </button>
              </div>

              <div className="overflow-hidden rounded-2xl border border-zinc-800/90 bg-zinc-900/40 divide-y divide-zinc-800/60">
                {ranking.items.map((item, idx) => {
                  const pct = Math.max(
                    3,
                    Math.round((item.count / maxCount) * 100)
                  );
                  const isTop3 = idx < 3;
                  const posBadge =
                    item.posDetail === "固有名詞"
                      ? "Nome Próprio"
                      : item.posDetail === "代名詞"
                        ? "Pronome"
                        : POS_LABELS[item.pos] ?? item.pos;

                  return (
                    <div
                      key={`${item.word}-${item.pos}-${idx}`}
                      className="flex flex-col gap-3 px-4 py-3.5 transition-colors hover:bg-zinc-900/80 sm:flex-row sm:items-center sm:gap-4"
                    >
                      {/* Posição */}
                      <div className="flex items-center gap-3 sm:w-12 shrink-0">
                        <span
                          className={`inline-flex h-8 w-8 items-center justify-center rounded-lg font-mono text-xs font-bold ${
                            idx === 0
                              ? "bg-amber-500/20 text-amber-300 ring-1 ring-amber-500/40"
                              : idx === 1
                                ? "bg-zinc-300/15 text-zinc-200 ring-1 ring-zinc-400/30"
                                : idx === 2
                                  ? "bg-orange-500/20 text-orange-300 ring-1 ring-orange-500/40"
                                  : "bg-zinc-950 text-zinc-500"
                          }`}
                        >
                          #{idx + 1}
                        </span>
                      </div>

                      {/* Palavra + leitura + variantes */}
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-baseline gap-2">
                          <Link
                            href={`/?q=${encodeURIComponent(item.word)}&animeId=${selectedAnimeId}`}
                            className={`font-jp font-bold transition-colors hover:text-rose-400 ${
                              isTop3
                                ? "text-xl text-zinc-50"
                                : "text-lg text-zinc-100"
                            }`}
                          >
                            {item.word}
                          </Link>
                          {item.reading && item.reading !== item.word && (
                            <span className="font-jp text-xs text-zinc-400">
                              {item.reading}
                            </span>
                          )}
                          <span className="rounded bg-zinc-800 px-2 py-0.5 text-[10px] font-medium text-zinc-400">
                            {posBadge}
                          </span>
                        </div>

                        {item.variants.length > 1 && (
                          <div className="font-jp mt-1 flex flex-wrap gap-1.5 text-[11px] text-zinc-400">
                            <span className="text-zinc-500">Unificado:</span>
                            {item.variants.map((v) => (
                              <span
                                key={v.form}
                                className="rounded bg-zinc-950 px-1.5 py-0.5 text-zinc-300 ring-1 ring-zinc-800"
                              >
                                {v.form} ({v.count})
                              </span>
                            ))}
                          </div>
                        )}

                        {/* Barra de frequência */}
                        <div className="mt-2 h-1.5 w-full max-w-md overflow-hidden rounded-full bg-zinc-800/80">
                          <div
                            className={`h-full rounded-full ${
                              isTop3
                                ? "bg-gradient-to-r from-rose-600 to-rose-400"
                                : "bg-rose-500/60"
                            }`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>

                      {/* Contagem + Episódios */}
                      <div className="flex items-center justify-between gap-4 sm:flex-col sm:items-end sm:gap-0.5 shrink-0">
                        <div className="font-mono text-base font-bold text-rose-400">
                          {item.count.toLocaleString("pt-BR")}x
                        </div>
                        <div className="text-[11px] text-zinc-500">
                          em {item.episodeCount}/{ranking.totalEpisodes} eps
                        </div>
                      </div>

                      {/* Ações */}
                      <div className="flex shrink-0 items-center gap-1.5">
                        <Link
                          href={`/?q=${encodeURIComponent(item.word)}&animeId=${selectedAnimeId}`}
                          title="Buscar cenas com esta palavra neste anime"
                          className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-300 hover:border-rose-500/40 hover:text-rose-300"
                        >
                          <Search className="h-3.5 w-3.5" />
                          Cenas
                        </Link>
                        <button
                          type="button"
                          onClick={() =>
                            setMergeModal({
                              source: item.word,
                              target: "",
                              saving: false,
                            })
                          }
                          title="Mesclar esta grafia dentro de outra palavra"
                          className="rounded-lg border border-zinc-800 bg-zinc-950 p-1.5 text-zinc-400 hover:border-zinc-700 hover:text-zinc-100 cursor-pointer"
                        >
                          <GitMerge className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => quickBlacklistWord(item)}
                          title="Adicionar à Lista Negra global"
                          className="rounded-lg border border-zinc-800 bg-zinc-950 p-1.5 text-zinc-400 hover:border-rose-500/40 hover:bg-rose-500/15 hover:text-rose-300 cursor-pointer"
                        >
                          <Ban className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          ) : (
            <div className="rounded-2xl border border-zinc-800 bg-zinc-900/30 p-10 text-center text-sm text-zinc-400">
              Nenhuma palavra restante após os filtros atuais. Experimente
              relaxar os filtros ou revisar a Lista Negra.
            </div>
          )}
        </div>
      )}

      {/* ==================== ABA 2: LISTA NEGRA GLOBAL ==================== */}
      {activeTab === "blacklist" && (
        <section className="space-y-5 rounded-2xl border border-zinc-800/90 bg-zinc-900/50 p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-zinc-100">
                Lista Negra Global ({blacklist.length} palavras)
              </h2>
              <p className="text-xs text-zinc-400">
                Palavras adicionadas aqui são ignoradas no ranking de{" "}
                <strong>todos os animes</strong> instantaneamente.
              </p>
            </div>
            <button
              type="button"
              disabled={seedingDefaults}
              onClick={handleSeedDefaults}
              className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-900 px-3.5 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-50 cursor-pointer"
            >
              {seedingDefaults ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5 text-amber-400" />
              )}
              Adicionar lista padrão (59 palavras)
            </button>
          </div>

          {blacklistError && (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-300">
              {blacklistError}
            </div>
          )}

          <form
            onSubmit={handleAddBlacklist}
            className="flex flex-col gap-2.5 sm:flex-row"
          >
            <input
              type="text"
              value={newBlackWord}
              onChange={(e) => setNewBlackWord(e.target.value)}
              placeholder="Palavra em japonês (ex: 私, あなた, する...)"
              className="font-jp flex-1 rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-rose-500 focus:outline-none"
            />
            <input
              type="text"
              value={newBlackReading}
              onChange={(e) => setNewBlackReading(e.target.value)}
              placeholder="Leitura opcional (ex: わたし)"
              className="font-jp sm:w-52 rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-rose-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={savingBlack || !newBlackWord.trim()}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-500 disabled:opacity-50 cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              Bloquear
            </button>
          </form>

          {blacklist.length > 0 && (
            <input
              type="text"
              value={blacklistFilter}
              onChange={(e) => setBlacklistFilter(e.target.value)}
              placeholder="Filtrar lista negra..."
              className="w-full max-w-xs rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-rose-500 focus:outline-none"
            />
          )}

          {filteredBlacklist.length === 0 ? (
            <p className="py-6 text-center text-xs text-zinc-500">
              Nenhuma palavra na lista negra.
            </p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {filteredBlacklist.map((item) => (
                <span
                  key={item._id}
                  className="inline-flex items-center gap-2 rounded-full border border-zinc-800 bg-zinc-950 px-3 py-1.5 text-xs text-zinc-200"
                >
                  <span className="font-jp font-medium">{item.word}</span>
                  {item.reading && item.reading !== item.word && (
                    <span className="font-jp text-[11px] text-zinc-500">
                      ({item.reading})
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => handleRemoveBlacklist(item._id)}
                    title="Remover da lista negra"
                    className="rounded-full p-0.5 text-zinc-500 hover:bg-rose-500/20 hover:text-rose-300 cursor-pointer"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
          )}
        </section>
      )}

      {/* ==================== ABA 3: REGRAS DE UNIFICAÇÃO ==================== */}
      {activeTab === "aliases" && (
        <section className="space-y-5 rounded-2xl border border-zinc-800/90 bg-zinc-900/50 p-5 sm:p-6">
          <div>
            <h2 className="text-base font-bold text-zinc-100">
              Regras Manuais de Unificação ({aliases.length})
            </h2>
            <p className="mt-1 text-xs text-zinc-400">
              O GrepWord já unifica automaticamente variações seguras de kana e
              kanji (como{" "}
              <span className="font-jp text-zinc-200">僕 / ぼく / ボク</span>).
              Use esta lista para forçar unificações extras — ex:{" "}
              <span className="font-jp text-zinc-200">ヤバい → やばい</span> ou{" "}
              <span className="font-jp text-zinc-200">マジ → 本気</span>.
            </p>
          </div>

          {aliasError && (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-300">
              {aliasError}
            </div>
          )}

          <form
            onSubmit={handleAddAlias}
            className="flex flex-col gap-2.5 sm:flex-row sm:items-center"
          >
            <input
              type="text"
              value={newAliasSource}
              onChange={(e) => setNewAliasSource(e.target.value)}
              placeholder="Variante (ex: ヤバい)"
              className="font-jp flex-1 rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-rose-500 focus:outline-none"
            />
            <ArrowRight className="hidden h-4 w-4 text-zinc-500 sm:block" />
            <input
              type="text"
              value={newAliasTarget}
              onChange={(e) => setNewAliasTarget(e.target.value)}
              placeholder="Unir dentro de (ex: やばい)"
              className="font-jp flex-1 rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-rose-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={
                savingAlias || !newAliasSource.trim() || !newAliasTarget.trim()
              }
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-500 disabled:opacity-50 cursor-pointer"
            >
              <GitMerge className="h-4 w-4" />
              Unificar
            </button>
          </form>

          {aliases.length === 0 ? (
            <p className="py-6 text-center text-xs text-zinc-500">
              Nenhuma regra manual cadastrada ainda.
            </p>
          ) : (
            <div className="space-y-2">
              {aliases.map((a) => (
                <div
                  key={a._id}
                  className="flex items-center justify-between rounded-xl border border-zinc-800 bg-zinc-950 px-4 py-2.5 text-sm"
                >
                  <div className="font-jp flex items-center gap-3">
                    <span className="text-zinc-300">{a.source}</span>
                    <ArrowRight className="h-3.5 w-3.5 text-rose-400" />
                    <span className="font-bold text-zinc-100">{a.target}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRemoveAlias(a._id)}
                    className="rounded p-1.5 text-zinc-500 hover:bg-rose-500/15 hover:text-rose-400 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Modal rápido: Mesclar grafia */}
      {mergeModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          onClick={() => setMergeModal(null)}
        >
          <form
            onSubmit={handleConfirmQuickMerge}
            className="w-full max-w-md rounded-2xl border border-zinc-800 bg-zinc-950 p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <h3 className="font-semibold text-zinc-100">
                Unificar grafia no ranking
              </h3>
              <button
                type="button"
                onClick={() => setMergeModal(null)}
                className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-800 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mb-4 text-xs text-zinc-400">
              Somar todas as ocorrências de{" "}
              <strong className="font-jp text-zinc-100">
                「{mergeModal.source}」
              </strong>{" "}
              dentro de qual palavra principal?
            </p>
            {mergeModal.error && (
              <div className="mb-3 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
                {mergeModal.error}
              </div>
            )}
            <input
              type="text"
              required
              autoFocus
              value={mergeModal.target}
              onChange={(e) =>
                setMergeModal((prev) =>
                  prev ? { ...prev, target: e.target.value, error: undefined } : null
                )
              }
              placeholder="Ex: 僕 ou やばい"
              className="font-jp w-full rounded-xl border border-zinc-800 bg-zinc-900 px-3.5 py-2.5 text-sm text-zinc-100 focus:border-rose-500 focus:outline-none"
            />
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setMergeModal(null)}
                className="rounded-xl border border-zinc-800 px-4 py-2 text-xs text-zinc-300 hover:bg-zinc-900 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={mergeModal.saving || !mergeModal.target.trim()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-500 disabled:opacity-50 cursor-pointer"
              >
                {mergeModal.saving && (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                )}
                Unificar
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

export interface DefaultBlacklistSeed {
  word: string;
  reading: string;
  category: string;
}

/**
 * Lista negra inicial recomendada para rankings de vocabulário de anime.
 * O usuário pode adicionar ou remover qualquer item a qualquer momento.
 */
export const DEFAULT_BLACKLIST_WORDS: DefaultBlacklistSeed[] = [
  // Pronomes pessoais e demonstrativos
  { word: "私", reading: "わたし", category: "pronome" },
  { word: "あなた", reading: "あなた", category: "pronome" },
  { word: "俺", reading: "おれ", category: "pronome" },
  { word: "僕", reading: "ぼく", category: "pronome" },
  { word: "君", reading: "きみ", category: "pronome" },
  { word: "お前", reading: "おまえ", category: "pronome" },
  { word: "彼", reading: "かれ", category: "pronome" },
  { word: "彼女", reading: "かのじょ", category: "pronome" },
  { word: "自分", reading: "じぶん", category: "pronome" },
  { word: "これ", reading: "これ", category: "demonstrativo" },
  { word: "それ", reading: "それ", category: "demonstrativo" },
  { word: "あれ", reading: "あれ", category: "demonstrativo" },
  { word: "ここ", reading: "ここ", category: "demonstrativo" },
  { word: "そこ", reading: "そこ", category: "demonstrativo" },
  { word: "どこ", reading: "どこ", category: "interrogativo" },
  { word: "何", reading: "なに", category: "interrogativo" },
  { word: "誰", reading: "だれ", category: "interrogativo" },

  // Verbos ultra-genéricos / funcionais
  { word: "する", reading: "する", category: "verbo comum" },
  { word: "いる", reading: "いる", category: "verbo comum" },
  { word: "ある", reading: "ある", category: "verbo comum" },
  { word: "なる", reading: "なる", category: "verbo comum" },
  { word: "できる", reading: "できる", category: "verbo comum" },
  { word: "くる", reading: "くる", category: "verbo comum" },
  { word: "いく", reading: "いく", category: "verbo comum" },
  { word: "やる", reading: "やる", category: "verbo comum" },
  { word: "言う", reading: "いう", category: "verbo comum" },
  { word: "思う", reading: "おもう", category: "verbo comum" },
  { word: "見る", reading: "みる", category: "verbo comum" },
  { word: "来る", reading: "くる", category: "verbo comum" },
  { word: "行く", reading: "いく", category: "verbo comum" },

  // Substantivos formais / gramaticais
  { word: "こと", reading: "こと", category: "gramatical" },
  { word: "もの", reading: "もの", category: "gramatical" },
  { word: "よう", reading: "よう", category: "gramatical" },
  { word: "ため", reading: "ため", category: "gramatical" },
  { word: "わけ", reading: "わけ", category: "gramatical" },
  { word: "はず", reading: "はず", category: "gramatical" },
  { word: "ところ", reading: "ところ", category: "gramatical" },
  { word: "の", reading: "の", category: "gramatical" },
  { word: "ん", reading: "ん", category: "gramatical" },
  { word: "方", reading: "ほう", category: "gramatical" },
  { word: "人", reading: "ひと", category: "comum" },
  { word: "今", reading: "いま", category: "comum" },

  // Conectivos, advérbios e adjetivos ultra-frequentes
  { word: "ない", reading: "ない", category: "comum" },
  { word: "いい", reading: "いい", category: "comum" },
  { word: "よい", reading: "よい", category: "comum" },
  { word: "そう", reading: "そう", category: "conectivo" },
  { word: "こう", reading: "こう", category: "conectivo" },
  { word: "もう", reading: "もう", category: "conectivo" },
  { word: "まだ", reading: "まだ", category: "conectivo" },
  { word: "ちょっと", reading: "ちょっと", category: "comum" },
  { word: "でも", reading: "でも", category: "conectivo" },
  { word: "けど", reading: "けど", category: "conectivo" },
  { word: "だから", reading: "だから", category: "conectivo" },
  { word: "しかし", reading: "しかし", category: "conectivo" },
  { word: "そして", reading: "そして", category: "conectivo" },
  { word: "それに", reading: "それに", category: "conectivo" },
  { word: "だって", reading: "だって", category: "conectivo" },
  { word: "じゃあ", reading: "じゃあ", category: "conectivo" },
  { word: "なら", reading: "なら", category: "conectivo" },
];

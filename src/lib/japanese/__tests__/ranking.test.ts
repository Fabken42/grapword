import test from "node:test";
import assert from "node:assert/strict";
import { buildAnimeRanking } from "../ranking";
import {
  extractEpisodeWordCounts,
  katakanaToHiragana,
  mergeStoredWordStats,
} from "../tokenizer";
import { countCustomTermsInLines } from "../termCounter";
import type { IWordStatEntry } from "@/models/AnimeWordStats";

test("katakanaToHiragana converts katakana to hiragana accurately", () => {
  assert.equal(katakanaToHiragana("ボク"), "ぼく");
  assert.equal(katakanaToHiragana("タベル"), "たべる");
  assert.equal(katakanaToHiragana("アニメ"), "あにめ");
});

test("buildAnimeRanking unifies 僕, ぼく and ボク into a single entry with variant breakdown", () => {
  const raw: IWordStatEntry[] = [
    { w: "僕", r: "ぼく", p: "名詞", pd: "代名詞", c: 40, e: 10 },
    { w: "ぼく", r: "ぼく", p: "名詞", pd: "代名詞", c: 12, e: 5 },
    { w: "ボク", r: "ぼく", p: "名詞", pd: "代名詞", c: 3, e: 2 },
    { w: "呪い", r: "のろい", p: "名詞", pd: "一般", c: 30, e: 8 },
  ];

  const { items } = buildAnimeRanking(raw, {
    unifyVariants: true,
    hidePronouns: false,
    totalEpisodes: 12,
  });

  assert.equal(items.length, 2);
  assert.equal(items[0].word, "僕");
  assert.equal(items[0].count, 55);
  assert.equal(items[0].variants.length, 3);
  assert.deepEqual(items[0].variants, [
    { form: "僕", count: 40 },
    { form: "ぼく", count: 12 },
    { form: "ボク", count: 3 },
  ]);
});

test("buildAnimeRanking does NOT merge ambiguous homophones like 橋 and 箸", () => {
  const raw: IWordStatEntry[] = [
    { w: "橋", r: "はし", p: "名詞", pd: "一般", c: 20, e: 4 },
    { w: "箸", r: "はし", p: "名詞", pd: "一般", c: 15, e: 3 },
    { w: "はし", r: "はし", p: "名詞", pd: "一般", c: 5, e: 2 },
  ];

  const { items } = buildAnimeRanking(raw, {
    unifyVariants: true,
    totalEpisodes: 10,
  });

  assert.equal(items.length, 3);
  assert.deepEqual(
    items.map((i) => i.word),
    ["橋", "箸", "はし"]
  );
});

test("buildAnimeRanking applies global blacklist and custom aliases properly", () => {
  const raw: IWordStatEntry[] = [
    { w: "私", r: "わたし", p: "名詞", pd: "代名詞", c: 100, e: 12 },
    { w: "やばい", r: "やばい", p: "形容詞", pd: "自立", c: 25, e: 8 },
    { w: "ヤバい", r: "やばい", p: "形容詞", pd: "自立", c: 10, e: 4 },
    { w: "領域", r: "りょういき", p: "名詞", pd: "一般", c: 30, e: 6 },
  ];

  const { items } = buildAnimeRanking(raw, {
    hidePronouns: false,
    blacklist: [{ word: "私", reading: "わたし" }],
    aliases: [{ source: "ヤバい", target: "やばい" }],
    totalEpisodes: 12,
  });

  assert.equal(items.length, 2);
  assert.equal(items[0].word, "やばい");
  assert.equal(items[0].count, 35);
  assert.equal(items[1].word, "領域");
});

test("Kuromoji tokenizer lemmatizes Japanese verbs and unifies 僕/ぼく/ボク end-to-end", async () => {
  const { entries } = await extractEpisodeWordCounts([
    {
      episodeId: "ep1",
      texts: [
        "僕はラーメンを食べたよ！",
        "ぼくも昨日食べた。",
      ],
    },
    {
      episodeId: "ep2",
      texts: [
        "ボクは食べないけど、ラーメンが好きだ。",
      ],
    },
  ]);

  const { items } = buildAnimeRanking(entries, {
    unifyVariants: true,
    hidePronouns: false,
    totalEpisodes: 2,
  });

  const boku = items.find((i) => i.word === "僕");
  const taberu = items.find((i) => i.word === "食べる");
  const ramen = items.find((i) => i.word === "ラーメン");

  assert.ok(boku, "Expected 僕 to be present");
  assert.equal(boku.count, 3);
  assert.equal(boku.variants.length, 3);

  assert.ok(taberu, "Expected 食べる (lemmatized) to be present");
  assert.equal(taberu.count, 3);
  assert.equal(taberu.episodeCount, 2);

  assert.ok(ramen, "Expected ラーメン to be present");
  assert.equal(ramen.count, 2);
});

test("mergeStoredWordStats handles Mongoose-like getter subdocuments without producing NaN", () => {
  // Simula subdocumentos do Mongoose onde as propriedades vivem no prototype/getters
  const mongooseLikeSubdoc = Object.create({
    get w() {
      return "食べる";
    },
    get r() {
      return "たべる";
    },
    get p() {
      return "動詞";
    },
    get pd() {
      return "自立";
    },
    get c() {
      return 10;
    },
    get e() {
      return 4;
    },
  }) as IWordStatEntry;

  const merged = mergeStoredWordStats(
    [mongooseLikeSubdoc],
    [{ w: "食べる", r: "たべる", p: "動詞", pd: "自立", c: 5, e: 2 }]
  );

  assert.equal(merged.length, 1);
  assert.equal(merged[0].w, "食べる");
  assert.equal(merged[0].c, 15);
  assert.equal(merged[0].e, 6);
  assert.ok(!Number.isNaN(merged[0].c));
  assert.ok(!Number.isNaN(merged[0].e));
});

test("extractEpisodeWordCounts ignores speaker labels like （オールマイト）, SFX, and songs", async () => {
  const { entries } = await extractEpisodeWordCounts([
    {
      episodeId: "ep1",
      texts: [
        "（オールマイト）速い！",
        "オールマイト!?",
        "（笑い声）",
        "♪オールマイトのテーマ♪",
        "【オールマイト登場】",
      ],
    },
  ]);

  const { items } = buildAnimeRanking(entries, {
    hidePronouns: false,
    hideProperNouns: false,
    totalEpisodes: 1,
  });

  // "オールマイト" (ou tokens dele) só pode aparecer 1x (da linha "オールマイト!?"), nunca das linhas não-faladas
  const totalNonSpokenLeak = items
    .filter((i) => i.word === "笑い声" || i.word === "テーマ" || i.word === "登場")
    .reduce((sum, i) => sum + i.count, 0);
  assert.equal(totalNonSpokenLeak, 0);

  const hayai = items.find((i) => i.word === "速い");
  assert.ok(hayai, "Expected spoken word 速い from （オールマイト）速い！");
  assert.equal(hayai.count, 1);

  const allMightTokens = items.filter(
    (i) => i.word.includes("オール") || i.word.includes("マイト")
  );
  assert.ok(allMightTokens.length > 0);
  for (const tok of allMightTokens) {
    assert.equal(tok.count, 1, `Expected ${tok.word} count to be 1, got ${tok.count}`);
  }
});

test("countCustomTermsInLines counts compound phrases, multiple spellings, repeated occurrences, and ignores non-spoken lines", () => {
  const result = countCustomTermsInLines(
    [
      {
        episodeId: "ep1",
        season: 1,
        episodeNumber: 1,
        text: "これがデスノート…デスノートだ！",
      },
      {
        episodeId: "ep1",
        season: 1,
        episodeNumber: 1,
        text: "（デスノート）ここは無視される",
      },
      {
        episodeId: "ep2",
        season: 1,
        episodeNumber: 2,
        text: "デス・ノートを手に入れた。",
      },
      {
        episodeId: "ep2",
        season: 1,
        episodeNumber: 2,
        text: "♪デスノートの歌♪",
      },
    ],
    ["デスノート, デス・ノート"]
  );

  assert.equal(result.totalCount, 3);
  assert.equal(result.matchingLines, 2);
  assert.equal(result.episodeCount, 2);
  assert.deepEqual(result.breakdown, [
    { form: "デスノート", count: 2 },
    { form: "デス・ノート", count: 1 },
  ]);
  assert.equal(result.topEpisodes[0].episodeNumber, 1);
  assert.equal(result.topEpisodes[0].count, 2);
});

test("buildAnimeRanking resolves aliases regardless of input order, handles chains and guards cycles", () => {
  // Aliased entry appears BEFORE canonical target and has different POS
  const raw: IWordStatEntry[] = [
    { w: "ヤバ", r: "やば", p: "名詞", pd: "一般", c: 5, e: 2 },
    { w: "ヤバい", r: "やばい", p: "形容詞", pd: "自立", c: 10, e: 4 },
    { w: "やばい", r: "やばい", p: "形容詞", pd: "自立", c: 25, e: 8 },
    // Cycle pair
    { w: "A語", r: "", p: "名詞", pd: "一般", c: 3, e: 1 },
    { w: "B語", r: "", p: "名詞", pd: "一般", c: 4, e: 1 },
  ];

  const { items } = buildAnimeRanking(raw, {
    unifyVariants: false,
    aliases: [
      { source: "ヤバ", target: "ヤバい" },
      { source: "ヤバい", target: "やばい" },
      { source: "A語", target: "B語" },
      { source: "B語", target: "A語" },
    ],
    totalEpisodes: 12,
  });

  const yabai = items.find((i) => i.word === "やばい");
  assert.ok(yabai, "Expected transitive alias chain ヤバ -> ヤバい -> やばい to merge");
  assert.equal(yabai.count, 40);
  assert.equal(yabai.variants.length, 3);
  assert.equal(
    items.filter((i) => i.word === "やばい").length,
    1,
    "Should not split into duplicate groups when aliased entry comes first"
  );
});

import test from "node:test";
import assert from "node:assert/strict";
import { parseSubtitleContent } from "../index";
import {
  cleanJapaneseSubtitleText,
  parseSpokenSubtitleLine,
} from "../cleanText";
import { parseEpisodeFromFilename } from "../filename";
import {
  formatTimestamp,
  formatFullTimestamp,
  parseSrtOrVttTime,
} from "../time";

test("cleanJapaneseSubtitleText removes ASS tags, HTML ruby furigana and inline furigana", () => {
  assert.equal(
    cleanJapaneseSubtitleText("{\\an8\\pos(320,50)}やっぱり食(た)べるしかないね！"),
    "やっぱり食べるしかないね！"
  );
  assert.equal(
    cleanJapaneseSubtitleText("<ruby>日本語<rt>にほんご</rt></ruby>を<i>勉強</i>する"),
    "日本語を勉強する"
  );
  assert.equal(
    cleanJapaneseSubtitleText("{\\p1}m 0 0 l 100 0 100 100{\\p0}"),
    ""
  );
  assert.equal(
    cleanJapaneseSubtitleText("お前（おまえ）じゃないか\\N本当か？"),
    "お前じゃないか 本当か？"
  );
});

test("parseSpokenSubtitleLine separates speaker labels and removes non-spoken cues", () => {
  // Rótulo de falante entre parênteses não entra no texto falado
  assert.deepEqual(parseSpokenSubtitleLine("（オールマイト）速い"), {
    text: "速い",
    speaker: "オールマイト",
  });

  // Quando o personagem realmente fala o nome, é mantido
  assert.deepEqual(parseSpokenSubtitleLine("オールマイト!?"), {
    text: "オールマイト!?",
    speaker: "",
  });

  // Múltiplos falantes no mesmo bloco
  assert.deepEqual(
    parseSpokenSubtitleLine("（オールマイト）速い\n（デク）オールマイト！"),
    {
      text: "速い オールマイト！",
      speaker: "オールマイト / デク",
    }
  );

  // Rótulo com dois-pontos (sem quebrar horários como 12:30)
  assert.deepEqual(parseSpokenSubtitleLine("オールマイト：私が来た！"), {
    text: "私が来た！",
    speaker: "オールマイト",
  });
  assert.deepEqual(parseSpokenSubtitleLine("集合は12:30だ"), {
    text: "集合は12:30だ",
    speaker: "",
  });

  // Pensamento / rádio em ≪...≫ mantém o texto falado
  assert.deepEqual(parseSpokenSubtitleLine("（デク）≪まずい、見つかった…≫"), {
    text: "まずい、見つかった…",
    speaker: "デク",
  });

  // Efeitos sonoros, músicas (♪) e placas (【...】) são descartados
  assert.deepEqual(parseSpokenSubtitleLine("（笑い声）"), {
    text: "",
    speaker: "",
  });
  assert.deepEqual(parseSpokenSubtitleLine("（ドアが開く音）"), {
    text: "",
    speaker: "",
  });
  assert.deepEqual(parseSpokenSubtitleLine("［爆発音］"), {
    text: "",
    speaker: "",
  });
  assert.deepEqual(parseSpokenSubtitleLine("♪君のヒーローになりたい♪"), {
    text: "",
    speaker: "",
  });
  assert.deepEqual(parseSpokenSubtitleLine("【第１話 緑谷出久：オリジン】"), {
    text: "",
    speaker: "",
  });
});

test("parseSubtitleContent parses SRT in Japanese correctly and drops non-spoken blocks", () => {
  const srt = `1
00:00:05,000 --> 00:00:09,000
♪オープニング曲♪

2
00:01:12,300 --> 00:01:15,100
（オールマイト）やっぱりそうだったのか！

3
00:01:15,500 --> 00:01:16,000
（笑い声）

4
00:01:16,000 --> 00:01:19,500
食べる時間がないよ。
`;
  const result = parseSubtitleContent("ep01.srt", srt);
  assert.equal(result.format, "srt");
  assert.equal(result.lines.length, 2);
  assert.equal(result.lines[0].startMs, 72300);
  assert.equal(result.lines[0].text, "やっぱりそうだったのか！");
  assert.equal(result.lines[0].speaker, "オールマイト");
  assert.equal(result.lines[1].index, 1);
  assert.equal(result.lines[1].text, "食べる時間がないよ。");
  assert.equal(result.durationMs, 79500);
});

test("parseSubtitleContent parses ASS, skips OP/Signs styles, keeps commas and deduplicates layers", () => {
  const ass = `[Script Info]
Title: Test Anime

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
Comment: 0,0:00:01.00,0:00:03.00,Default,,0,0,0,,Ignorar comentario
Dialogue: 0,0:00:10.00,0:00:15.00,OP_Lyrics,,0,0,0,,光の向こうへ
Dialogue: 0,0:00:20.00,0:00:24.00,Signs,,0,0,0,,雄英高校
Dialogue: 0,0:02:10.50,0:02:13.00,Default,,0,0,0,,{\\fad(100,100)}待って、それ本当？
Dialogue: 1,0:02:10.55,0:02:13.00,Default,,0,0,0,,{\\bord2}待って、それ本当？
Dialogue: 0,0:02:14.00,0:02:16.25,Default,,0,0,0,,食(た)べたよ！
`;
  const result = parseSubtitleContent("ep02.ass", ass);
  assert.equal(result.format, "ass");
  assert.equal(result.lines.length, 2);
  assert.equal(result.lines[0].startMs, 130500);
  assert.equal(result.lines[0].text, "待って、それ本当？");
  assert.equal(result.lines[1].text, "食べたよ！");
});

test("parseSubtitleContent parses VTT correctly", () => {
  const vtt = `WEBVTT

NOTE Comentario

00:05.000 --> 00:07.500 align:middle
なるほどね！
`;
  const result = parseSubtitleContent("ep03.vtt", vtt);
  assert.equal(result.format, "vtt");
  assert.equal(result.lines.length, 1);
  assert.equal(result.lines[0].startMs, 5000);
  assert.equal(result.lines[0].text, "なるほどね！");
});

test("parseEpisodeFromFilename detects episode and season from real anime filenames", () => {
  assert.deepEqual(
    parseEpisodeFromFilename("[SubsPlease] Jujutsu Kaisen - 05 (1080p) [A1B2C3D4].srt"),
    { season: 1, episodeNumber: 5 }
  );
  assert.deepEqual(
    parseEpisodeFromFilename("Spy x Family S02E11.ja.ass"),
    { season: 2, episodeNumber: 11 }
  );
  assert.deepEqual(
    parseEpisodeFromFilename("第12話 決戦.srt"),
    { season: 1, episodeNumber: 12 }
  );
  assert.deepEqual(
    parseEpisodeFromFilename("01.srt"),
    { season: 1, episodeNumber: 1 }
  );
  assert.deepEqual(
    parseEpisodeFromFilename("Season 2/05.srt"),
    { season: 2, episodeNumber: 5 }
  );
  assert.deepEqual(
    parseEpisodeFromFilename("My Hero Academia S3 - 08.ass"),
    { season: 3, episodeNumber: 8 }
  );
  assert.deepEqual(
    parseEpisodeFromFilename("進撃の巨人 第2期 第04話.srt"),
    { season: 2, episodeNumber: 4 }
  );
});

test("parseSrt handles whitespace-only blank lines and CR line endings", () => {
  const srt = "1\r00:00:01,000 --> 00:00:03,000\rおはよう！\r   \r2\r00:00:04,000 --> 00:00:06,000\rこんにちは！";
  const result = parseSubtitleContent("mac.srt", srt);
  assert.equal(result.lines.length, 2);
  assert.equal(result.lines[0].text, "おはよう！");
  assert.equal(result.lines[1].text, "こんにちは！");
});

test("time formatting and parsing utilities validate invalid inputs", () => {
  assert.equal(formatTimestamp(72300), "01:12");
  assert.equal(formatTimestamp(3665000), "1:01:05");
  assert.equal(formatFullTimestamp(72300), "00:01:12.300");
  assert.equal(parseSrtOrVttTime("-00:01:00,000"), null);
  assert.equal(parseSrtOrVttTime("00:-01:00,000"), null);
  assert.equal(parseSrtOrVttTime("Infinity:00"), null);
});

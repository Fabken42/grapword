import test from "node:test";
import assert from "node:assert/strict";
import { parseSubtitleContent } from "../index";
import { cleanJapaneseSubtitleText } from "../cleanText";
import { parseEpisodeFromFilename } from "../filename";
import { formatTimestamp, formatFullTimestamp } from "../time";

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

test("parseSubtitleContent parses SRT in Japanese correctly", () => {
  const srt = `1
00:01:12,300 --> 00:01:15,100
やっぱりそうだったのか！

2
00:01:16,000 --> 00:01:19,500
食べる時間がないよ。
`;
  const result = parseSubtitleContent("ep01.srt", srt);
  assert.equal(result.format, "srt");
  assert.equal(result.lines.length, 2);
  assert.equal(result.lines[0].startMs, 72300);
  assert.equal(result.lines[0].text, "やっぱりそうだったのか！");
  assert.equal(result.lines[1].index, 1);
  assert.equal(result.durationMs, 79500);
});

test("parseSubtitleContent parses ASS, keeps commas in dialogue and deduplicates overlapping layers", () => {
  const ass = `[Script Info]
Title: Test Anime

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
Comment: 0,0:00:01.00,0:00:03.00,Default,,0,0,0,,Ignorar comentario
Dialogue: 0,0:02:10.50,0:02:13.00,Default,,0,0,0,,{\\fad(100,100)}待って、それ本当？
Dialogue: 1,0:02:10.55,0:02:13.00,Default,,0,0,0,,{\\bord2}待って、それ本当？
Dialogue: 0,0:02:14.00,0:02:16.25,Default,,0,0,0,,食べ(たべ)たよ！
`;
  const result = parseSubtitleContent("ep02.ass", ass);
  assert.equal(result.format, "ass");
  assert.equal(result.lines.length, 2);
  assert.equal(result.lines[0].startMs, 130500);
  assert.equal(result.lines[0].text, "待って、それ本当？");
  assert.equal(result.lines[1].text, "食べ(たべ)たよ！");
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
});

test("time formatting utilities produce expected strings", () => {
  assert.equal(formatTimestamp(72300), "01:12");
  assert.equal(formatTimestamp(3665000), "1:01:05");
  assert.equal(formatFullTimestamp(72300), "00:01:12.300");
});

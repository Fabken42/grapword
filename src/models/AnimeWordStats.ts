import mongoose, { Schema, type Document, type Model } from "mongoose";

export interface IWordStatEntry {
  w: string; // Forma canônica / lema (ex: 食べる, 僕, ぼく, ボク)
  r: string; // Leitura normalizada em hiragana (ex: ぼく, たべる)
  p: string; // Classe gramatical (POS: 名詞, 動詞, 形容詞, 副詞, 感動詞...)
  pd: string; // Subclasse (pos_detail_1: 一般, 代名詞, 固有名詞, サ変接続...)
  c: number; // Contagem total de ocorrências no anime
  e: number; // Em quantos episódios distintos apareceu
}

export interface IAnimeWordStats extends Document {
  _id: mongoose.Types.ObjectId;
  animeId: mongoose.Types.ObjectId;
  processedEpisodeIds: mongoose.Types.ObjectId[];
  totalTokens: number;
  stale: boolean;
  words: IWordStatEntry[];
  createdAt: Date;
  updatedAt: Date;
}

const WordStatEntrySchema = new Schema<IWordStatEntry>(
  {
    w: { type: String, required: true },
    r: { type: String, default: "" },
    p: { type: String, default: "" },
    pd: { type: String, default: "" },
    c: { type: Number, required: true, min: 1 },
    e: { type: Number, required: true, min: 1 },
  },
  { _id: false }
);

const AnimeWordStatsSchema = new Schema<IAnimeWordStats>(
  {
    animeId: {
      type: Schema.Types.ObjectId,
      ref: "Anime",
      required: true,
      unique: true,
    },
    processedEpisodeIds: {
      type: [Schema.Types.ObjectId],
      default: [],
    },
    totalTokens: {
      type: Number,
      default: 0,
      min: 0,
    },
    stale: {
      type: Boolean,
      default: false,
    },
    words: {
      type: [WordStatEntrySchema],
      default: [],
    },
  },
  {
    timestamps: true,
    collection: "anime_word_stats",
  }
);

export const AnimeWordStats: Model<IAnimeWordStats> =
  mongoose.models.AnimeWordStats ||
  mongoose.model<IAnimeWordStats>("AnimeWordStats", AnimeWordStatsSchema);

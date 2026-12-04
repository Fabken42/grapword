import mongoose, { Schema, type Document, type Model } from "mongoose";

/**
 * Coleção otimizada para o limite de 512 MB do MongoDB Atlas Free (M0).
 * Chaves curtas em BSON reduzem o overhead por documento em ~35-40%:
 *  - a: animeId
 *  - epId: episodeId
 *  - s: season
 *  - ep: episodeNumber
 *  - i: lineIndex (0-based, para buscar contexto antes/depois)
 *  - st: startMs
 *  - et: endMs
 *  - t: texto japonês limpo (somente fala real dos personagens)
 *  - sp: falante opcional extraído de rótulos como "（オールマイト）" (fora do índice de busca)
 */
export interface ISubtitleLine extends Document {
  _id: mongoose.Types.ObjectId;
  a: mongoose.Types.ObjectId;
  epId: mongoose.Types.ObjectId;
  s: number;
  ep: number;
  i: number;
  st: number;
  et: number;
  t: string;
  sp?: string;
}

const SubtitleLineSchema = new Schema<ISubtitleLine>(
  {
    a: {
      type: Schema.Types.ObjectId,
      ref: "Anime",
      required: true,
    },
    epId: {
      type: Schema.Types.ObjectId,
      ref: "Episode",
      required: true,
    },
    s: {
      type: Number,
      default: 1,
    },
    ep: {
      type: Number,
      required: true,
    },
    i: {
      type: Number,
      required: true,
    },
    st: {
      type: Number,
      required: true,
    },
    et: {
      type: Number,
      required: true,
    },
    t: {
      type: String,
      required: true,
    },
    sp: {
      type: String,
      required: false,
    },
  },
  {
    versionKey: false,
    timestamps: false,
    collection: "subtitle_lines",
  }
);

// Busca instantânea de contexto (i-1, i+1) e remoção rápida por episódio
SubtitleLineSchema.index({ epId: 1, i: 1 }, { unique: true });

// Filtro por animes selecionados + ordenação por temporada/episódio + deleção por anime
SubtitleLineSchema.index({ a: 1, s: 1, ep: 1 });

export const SubtitleLine: Model<ISubtitleLine> =
  mongoose.models.SubtitleLine ||
  mongoose.model<ISubtitleLine>("SubtitleLine", SubtitleLineSchema);

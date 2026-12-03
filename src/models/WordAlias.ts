import mongoose, { Schema, type Document, type Model } from "mongoose";

/**
 * Regras globais de unificação manual de grafias (ex: source="ボク" -> target="僕").
 * Complementa a unificação automática segura de kana/kanji.
 */
export interface IWordAlias extends Document {
  _id: mongoose.Types.ObjectId;
  source: string;
  target: string;
  createdAt: Date;
  updatedAt: Date;
}

const WordAliasSchema = new Schema<IWordAlias>(
  {
    source: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      maxlength: 100,
    },
    target: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100,
    },
  },
  {
    timestamps: true,
    collection: "word_aliases",
  }
);

export const WordAlias: Model<IWordAlias> =
  mongoose.models.WordAlias ||
  mongoose.model<IWordAlias>("WordAlias", WordAliasSchema);

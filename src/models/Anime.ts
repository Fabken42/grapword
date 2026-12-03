import mongoose, { Schema, type Document, type Model } from "mongoose";

export interface IAnime extends Document {
  _id: mongoose.Types.ObjectId;
  title: string;
  japaneseTitle: string;
  slug: string;
  coverUrl: string;
  tags: string[];
  episodeCount: number;
  lineCount: number;
  createdAt: Date;
  updatedAt: Date;
}

const AnimeSchema = new Schema<IAnime>(
  {
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 200,
    },
    japaneseTitle: {
      type: String,
      trim: true,
      default: "",
      maxlength: 200,
    },
    slug: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    coverUrl: {
      type: String,
      trim: true,
      default: "",
    },
    tags: {
      type: [String],
      default: [],
    },
    episodeCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    lineCount: {
      type: Number,
      default: 0,
      min: 0,
    },
  },
  {
    timestamps: true,
    collection: "animes",
  }
);

AnimeSchema.index({ title: 1 });
AnimeSchema.index({ tags: 1 });

export const Anime: Model<IAnime> =
  mongoose.models.Anime || mongoose.model<IAnime>("Anime", AnimeSchema);

import mongoose, { Schema, type Document, type Model } from "mongoose";

export type SubtitleFormat = "srt" | "ass" | "ssa" | "vtt";

export interface IEpisode extends Document {
  _id: mongoose.Types.ObjectId;
  animeId: mongoose.Types.ObjectId;
  season: number;
  episodeNumber: number;
  title: string;
  sourceFilename: string;
  format: SubtitleFormat;
  lineCount: number;
  durationMs: number;
  createdAt: Date;
  updatedAt: Date;
}

const EpisodeSchema = new Schema<IEpisode>(
  {
    animeId: {
      type: Schema.Types.ObjectId,
      ref: "Anime",
      required: true,
      index: true,
    },
    season: {
      type: Number,
      default: 1,
      min: 0,
    },
    episodeNumber: {
      type: Number,
      required: true,
      min: 0,
    },
    title: {
      type: String,
      trim: true,
      default: "",
      maxlength: 200,
    },
    sourceFilename: {
      type: String,
      required: true,
      trim: true,
    },
    format: {
      type: String,
      enum: ["srt", "ass", "ssa", "vtt"],
      required: true,
    },
    lineCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    durationMs: {
      type: Number,
      default: 0,
      min: 0,
    },
  },
  {
    timestamps: true,
    collection: "episodes",
  }
);

EpisodeSchema.index(
  { animeId: 1, season: 1, episodeNumber: 1 },
  { unique: true }
);

export const Episode: Model<IEpisode> =
  mongoose.models.Episode || mongoose.model<IEpisode>("Episode", EpisodeSchema);

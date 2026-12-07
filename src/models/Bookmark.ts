import mongoose, { Schema, type Document, type Model } from "mongoose";

export interface IBookmark extends Document {
  _id: mongoose.Types.ObjectId;
  lineId?: mongoose.Types.ObjectId;
  animeId: mongoose.Types.ObjectId;
  episodeId: mongoose.Types.ObjectId;
  animeTitle: string;
  season: number;
  episodeNumber: number;
  startMs: number;
  endMs: number;
  text: string;
  contextBefore: string;
  contextAfter: string;
  query: string;
  videoTag: string;
  note: string;
  createdAt: Date;
  updatedAt: Date;
}

const BookmarkSchema = new Schema<IBookmark>(
  {
    lineId: {
      type: Schema.Types.ObjectId,
      ref: "SubtitleLine",
    },
    animeId: {
      type: Schema.Types.ObjectId,
      ref: "Anime",
      required: true,
    },
    episodeId: {
      type: Schema.Types.ObjectId,
      ref: "Episode",
      required: true,
    },
    animeTitle: {
      type: String,
      required: true,
      trim: true,
    },
    season: {
      type: Number,
      default: 1,
    },
    episodeNumber: {
      type: Number,
      required: true,
    },
    startMs: {
      type: Number,
      required: true,
    },
    endMs: {
      type: Number,
      required: true,
    },
    text: {
      type: String,
      required: true,
    },
    contextBefore: {
      type: String,
      default: "",
    },
    contextAfter: {
      type: String,
      default: "",
    },
    query: {
      type: String,
      trim: true,
      default: "",
    },
    videoTag: {
      type: String,
      trim: true,
      default: "",
    },
    note: {
      type: String,
      trim: true,
      default: "",
      maxlength: 1000,
    },
  },
  {
    timestamps: true,
    collection: "bookmarks",
  }
);

BookmarkSchema.index({ videoTag: 1, createdAt: -1 });
BookmarkSchema.index({ createdAt: -1 });
BookmarkSchema.index({ lineId: 1 });
BookmarkSchema.index({ episodeId: 1 });
BookmarkSchema.index({ animeId: 1 });

export const Bookmark: Model<IBookmark> =
  mongoose.models.Bookmark ||
  mongoose.model<IBookmark>("Bookmark", BookmarkSchema);

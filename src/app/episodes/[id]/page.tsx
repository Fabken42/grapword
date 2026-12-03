import { Suspense } from "react";
import { Navbar } from "@/components/Navbar";
import { EpisodeReader } from "@/components/EpisodeReader";

type EpisodePageProps = {
  params: Promise<{ id: string }>;
};

export default async function EpisodePage({ params }: EpisodePageProps) {
  const { id } = await params;

  return (
    <div className="min-h-screen bg-zinc-950">
      <Navbar />
      <main>
        <Suspense
          fallback={
            <div className="py-24 text-center text-sm text-zinc-400">
              Carregando episódio...
            </div>
          }
        >
          <EpisodeReader episodeId={id} />
        </Suspense>
      </main>
    </div>
  );
}

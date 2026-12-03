import { Navbar } from "@/components/Navbar";
import { RankingWorkspace } from "@/components/RankingWorkspace";

export default function RankingPage() {
  return (
    <div className="min-h-screen bg-zinc-950">
      <Navbar />
      <main>
        <RankingWorkspace />
      </main>
    </div>
  );
}

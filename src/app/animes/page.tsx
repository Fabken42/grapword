import { Navbar } from "@/components/Navbar";
import { AnimesManager } from "@/components/AnimesManager";

export default function AnimesPage() {
  return (
    <div className="min-h-screen bg-zinc-950">
      <Navbar />
      <main>
        <AnimesManager />
      </main>
    </div>
  );
}

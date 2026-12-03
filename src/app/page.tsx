import { Suspense } from "react";
import { Navbar } from "@/components/Navbar";
import { SearchWorkspace } from "@/components/SearchWorkspace";

export default function HomePage() {
  return (
    <div className="min-h-screen bg-zinc-950">
      <Navbar />
      <main>
        <Suspense
          fallback={
            <div className="py-20 text-center text-sm text-zinc-400">
              Carregando buscador...
            </div>
          }
        >
          <SearchWorkspace />
        </Suspense>
      </main>
    </div>
  );
}

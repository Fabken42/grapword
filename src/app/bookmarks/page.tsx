import { Navbar } from "@/components/Navbar";
import { BookmarksView } from "@/components/BookmarksView";

export default function BookmarksPage() {
  return (
    <div className="min-h-screen bg-zinc-950">
      <Navbar />
      <main>
        <BookmarksView />
      </main>
    </div>
  );
}

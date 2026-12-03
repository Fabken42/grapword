"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { signOut } from "next-auth/react";
import { Search, Film, Bookmark, BarChart3, LogOut, Terminal } from "lucide-react";

const NAV_ITEMS = [
  { href: "/", label: "Buscar", icon: Search },
  { href: "/ranking", label: "Ranking", icon: BarChart3 },
  { href: "/animes", label: "Animes & Upload", icon: Film },
  { href: "/bookmarks", label: "Cenas Salvas", icon: Bookmark },
];

export function Navbar() {
  const pathname = usePathname();

  return (
    <header className="sticky top-0 z-40 border-b border-zinc-800/80 bg-zinc-950/85 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
        <Link href="/" className="flex items-center gap-2.5 group">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-gradient-to-br from-rose-500 to-rose-700 text-white shadow-lg shadow-rose-950/50 transition-transform group-hover:scale-105">
            <Terminal className="h-5 w-5" />
          </div>
          <div className="flex flex-col">
            <span className="text-base font-bold tracking-tight text-zinc-50 leading-none">
              Grep<span className="text-rose-500">Word</span>
            </span>
            <span className="font-jp text-[11px] text-zinc-400 leading-tight">
              アニメ字幕検索
            </span>
          </div>
        </Link>

        <nav className="flex items-center gap-1 sm:gap-2">
          {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
            const active =
              href === "/" ? pathname === "/" : pathname.startsWith(href);

            return (
              <Link
                key={href}
                href={href}
                className={`flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                  active
                    ? "bg-rose-500/15 text-rose-400 ring-1 ring-inset ring-rose-500/30"
                    : "text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100"
                }`}
              >
                <Icon className="h-4 w-4" />
                <span className="hidden sm:inline">{label}</span>
              </Link>
            );
          })}

          <div className="mx-1 h-5 w-px bg-zinc-800" />

          <button
            type="button"
            onClick={() => signOut({ callbackUrl: "/login" })}
            title="Sair"
            className="flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-sm text-zinc-400 transition-colors hover:bg-zinc-900 hover:text-zinc-100 cursor-pointer"
          >
            <LogOut className="h-4 w-4" />
            <span className="hidden md:inline">Sair</span>
          </button>
        </nav>
      </div>
    </header>
  );
}

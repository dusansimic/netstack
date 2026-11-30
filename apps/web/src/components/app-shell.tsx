import { Network } from "lucide-react";
import { NavLink, Outlet } from "react-router";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { FileDialogs } from "@/persistence/file-dialogs";

const links = [
  { to: "/", label: "Home", end: true },
  { to: "/catalog", label: "Catalog", end: false },
  { to: "/format", label: "Format", end: false },
];

export function AppShell() {
  return (
    <TooltipProvider>
      <div className="flex min-h-svh flex-col">
        <header className="flex h-12 items-center gap-6 border-b px-4">
          <NavLink to="/" className="flex items-center gap-2 font-semibold">
            <Network className="size-5" aria-hidden />
            Netstack
          </NavLink>
          <nav aria-label="Main" className="flex items-center gap-1 text-sm">
            {links.map((link) => (
              <NavLink
                key={link.to}
                to={link.to}
                end={link.end}
                className={({ isActive }) =>
                  cn(
                    "rounded-md px-3 py-1.5 transition-colors hover:bg-accent",
                    isActive ? "bg-accent text-accent-foreground" : "text-muted-foreground",
                  )
                }
              >
                {link.label}
              </NavLink>
            ))}
          </nav>
        </header>
        <main className="flex-1 p-6">
          <Outlet />
        </main>
      </div>
      <Toaster />
      <FileDialogs />
    </TooltipProvider>
  );
}

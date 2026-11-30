import { createBrowserRouter } from "react-router";
import { AppShell } from "@/components/app-shell";
import { CatalogRoute } from "@/routes/catalog";
import { FormatRoute } from "@/routes/format";
import { HomeRoute } from "@/routes/home";
import { NotFoundRoute } from "@/routes/not-found";

export const router = createBrowserRouter([
  {
    path: "/",
    element: <AppShell />,
    HydrateFallback: () => <p className="p-6 text-muted-foreground">Loading…</p>,
    errorElement: <NotFoundRoute />,
    children: [
      { index: true, element: <HomeRoute /> },
      // Lazy: keeps React Flow and the editor store out of the home bundle.
      { path: "edit/:docId", lazy: () => import("@/routes/editor") },
      { path: "catalog", element: <CatalogRoute /> },
      { path: "format", element: <FormatRoute /> },
      { path: "*", element: <NotFoundRoute /> },
    ],
  },
]);

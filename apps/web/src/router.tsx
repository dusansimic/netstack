import { createBrowserRouter } from "react-router";
import { AppShell } from "@/components/app-shell";
import { CatalogRoute } from "@/routes/catalog";
import { EditorRoute } from "@/routes/editor";
import { FormatRoute } from "@/routes/format";
import { HomeRoute } from "@/routes/home";
import { NotFoundRoute } from "@/routes/not-found";

export const router = createBrowserRouter([
  {
    path: "/",
    element: <AppShell />,
    errorElement: <NotFoundRoute />,
    children: [
      { index: true, element: <HomeRoute /> },
      { path: "edit/:docId", element: <EditorRoute /> },
      { path: "catalog", element: <CatalogRoute /> },
      { path: "format", element: <FormatRoute /> },
      { path: "*", element: <NotFoundRoute /> },
    ],
  },
]);

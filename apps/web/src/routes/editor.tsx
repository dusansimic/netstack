import type { LoaderFunctionArgs } from "react-router";
import { ensureDocument } from "@/editor/bootstrap";
import { EditorPage } from "@/editor/editor-page";
import { installTestHook } from "@/store/test-hook";

installTestHook();

export async function loader({ params }: LoaderFunctionArgs) {
  await ensureDocument(params.docId ?? "new");
  return null;
}

export function Component() {
  return <EditorPage />;
}

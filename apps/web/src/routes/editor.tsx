import { useParams } from "react-router";

export function EditorRoute() {
  const { docId } = useParams();
  return (
    <section className="space-y-2">
      <h1 className="text-2xl font-semibold">Editor</h1>
      <p className="text-muted-foreground">
        Document <code data-testid="doc-id">{docId}</code>
      </p>
    </section>
  );
}

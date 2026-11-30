import { Link } from "react-router";
import { Button } from "@/components/ui/button";

export function HomeRoute() {
  return (
    <section className="mx-auto max-w-2xl space-y-4">
      <h1 className="text-2xl font-semibold">Netstack</h1>
      <p className="text-muted-foreground">
        Document physical and logical network topology. Runs entirely in your browser.
      </p>
      <Button asChild>
        <Link to="/edit/new">New document</Link>
      </Button>
    </section>
  );
}

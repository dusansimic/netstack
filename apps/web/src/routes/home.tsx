import { Link, useNavigate } from "react-router";
import { Button } from "@/components/ui/button";

const EXAMPLES = [
  { id: "home", label: "Home", hint: "ISP modem, router, switch, AP, clients" },
  { id: "homelab", label: "Homelab", hint: "Rack, hypervisor with guests, NAS, VLANs" },
  { id: "campus", label: "Campus", hint: "~400 devices, 3 buildings" },
] as const;

export function HomeRoute() {
  const navigate = useNavigate();
  return (
    <section className="mx-auto max-w-2xl space-y-8">
      <div className="space-y-4">
        <h1 className="text-2xl font-semibold">Netstack</h1>
        <p className="text-muted-foreground">
          Document physical and logical network topology. Runs entirely in your browser.
        </p>
        <Button data-testid="new-document" onClick={() => navigate(`/edit/${crypto.randomUUID()}`)}>
          New document
        </Button>
      </div>
      <div className="space-y-3">
        <h2 className="text-lg font-medium">Open an example</h2>
        <ul className="grid gap-2 sm:grid-cols-3">
          {EXAMPLES.map((ex) => (
            <li key={ex.id}>
              <Button
                asChild
                variant="outline"
                className="h-auto w-full flex-col items-start gap-1 p-3 text-left whitespace-normal"
              >
                <Link to={`/edit/example-${ex.id}`} data-testid={`open-example-${ex.id}`}>
                  <span className="font-medium">{ex.label}</span>
                  <span className="text-xs font-normal text-muted-foreground">{ex.hint}</span>
                </Link>
              </Button>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

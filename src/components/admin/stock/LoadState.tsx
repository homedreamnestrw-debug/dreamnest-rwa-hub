import { Button } from "@/components/ui/button";

export function LoadState({ loading, problem, retry }: { loading: boolean; problem: string | null; retry: () => void }) {
  if (loading) return <p className="py-16 text-center text-muted-foreground">Loading...</p>;
  return (
    <div className="py-16 text-center text-muted-foreground">
      <p>{problem}</p>
      <Button variant="outline" className="mt-3" onClick={retry}>Try again</Button>
    </div>
  );
}

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

/**
 * A page that exists so the menu is real, with its own sub-phase still to come.
 * Nothing here pretends to show data.
 */
export function Placeholder({ title, arrives, children }: { title: string; arrives: string; children?: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        <p className="mt-1 text-muted-foreground">{children ?? "This part of the panel is not built yet."}</p>
      </div>
      <Card className="max-w-xl">
        <CardHeader>
          <CardTitle>Coming in {arrives}</CardTitle>
          <CardDescription>
            The menu, the sign-in and who may open what are finished. The screens themselves arrive with the sub-phase named above.
          </CardDescription>
        </CardHeader>
        <CardContent className="text-sm text-muted-foreground">
          Until then this page only proves that your role may open it, and that the API agrees.
        </CardContent>
      </Card>
    </div>
  );
}

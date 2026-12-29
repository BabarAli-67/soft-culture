import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export function Placeholder({ title, arrives, children }: { title: string; arrives: string; children?: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        <p className="mt-1 text-muted-foreground">{children ?? "This part of the panel is not built yet."}</p>
      </div>
      <Card className="max-w-xl">
        <CardHeader>
          <CardTitle>Coming soon</CardTitle>
          <CardDescription>
            {arrives ? `This screen is planned for the ${arrives} release.` : "The screens themselves arrive in a later release."}
          </CardDescription>
        </CardHeader>
        <CardContent className="text-sm text-muted-foreground">
          Until then this page only proves that your role may open it, and that the API agrees.
        </CardContent>
      </Card>
    </div>
  );
}

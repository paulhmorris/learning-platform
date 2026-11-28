import { Button } from "~/components/ui/button";
import { Analytics } from "~/integrations/mixpanel.client";

export function CoursePurchaseCTA({ title = "Enroll in this course to begin." }: { title?: string }) {
  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-x-12 gap-y-6 sm:flex-row sm:items-center">
        <div className="flex flex-col justify-between gap-1">
          <h3 className="text-pretty text-2xl">{title}</h3>
        </div>
        <form method="post" action="/preview">
          <Button
            className="sm:ml-auto sm:max-w-60"
            variant="primary"
            onClick={() => void Analytics.trackEvent("Purchase CTA Clicked")}
          >
            Enroll
          </Button>
        </form>
      </div>
    </div>
  );
}

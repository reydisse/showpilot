import { createFileRoute, redirect } from "@tanstack/react-router";
import { PageSkeleton } from "@/components/ui/Skeleton";

export const Route = createFileRoute("/$slug/admin")({
  pendingComponent: () => <PageSkeleton />,
  beforeLoad: async ({ params }) => {
    throw redirect({ to: "/$slug/settings", params: { slug: params.slug }, search: { section: "team" } });
  },
});

"use client";

import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";

export default function ErrorPage({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const t = useTranslations("common");
  return (
    <main className="page-shell flex min-h-svh items-center justify-center p-4">
      <div role="alert" className="surface-card max-w-lg space-y-4 rounded-3xl p-6">
        <p>{t("serviceError")}</p>
        <Button onClick={reset}>{t("retry")}</Button>
      </div>
    </main>
  );
}

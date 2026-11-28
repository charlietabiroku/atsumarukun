"use client";

import { Button } from "@/components/ui/button";

export default function AdminError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="page-shell flex min-h-svh items-center justify-center p-4">
      <div role="alert" className="surface-card max-w-lg space-y-4 rounded-3xl p-6">
        <h1 className="text-xl font-bold">データを取得できませんでした</h1>
        <p>一時的な接続障害の可能性があります。少し待ってから再試行してください。</p>
        <Button onClick={reset}>再試行</Button>
      </div>
    </main>
  );
}

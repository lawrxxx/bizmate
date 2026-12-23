"use client";
import { Dialog as D } from "radix-ui";
import { X } from "lucide-react";

export function Dialog({ trigger, title, description, children }: {
  trigger: React.ReactNode; title: string; description: string; children: React.ReactNode;
}) {
  return (
    <D.Root>
      <D.Trigger asChild>{trigger}</D.Trigger>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-40 bg-ink/55" />
        <D.Content className="sheet fixed top-1/2 left-1/2 z-50 max-h-[90dvh] w-[min(34rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 overflow-y-auto p-6 sm:p-8">
          <D.Title className="pr-10 text-2xl">{title}</D.Title>
          <D.Description className="mt-2 mb-5 text-pencil">{description}</D.Description>
          {children}
          <D.Close className="absolute top-4 right-4 grid size-11 place-items-center rounded-sheet hover:bg-desk" aria-label="Close"><X className="size-5" /></D.Close>
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}

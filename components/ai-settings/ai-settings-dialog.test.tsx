import type { JSX, ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { AiSettingsDialog } from "./ai-settings-dialog";

// The window "Tu IA" of Configuración, after its reading moved to hooks/use-own-ai.ts (what it
// reads, and when, is pinned in hooks/use-own-ai.test.ts). Radix renders a window into a portal
// only in a browser, so here the window is its content, in place.

interface Wraps {
  children: ReactNode;
}

vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({ open, children }: Wraps & { open: boolean }): JSX.Element | null =>
    open ? <div role="dialog">{children}</div> : null,
  DialogContent: ({ children }: Wraps): JSX.Element => <div>{children}</div>,
  DialogHeader: ({ children }: Wraps): JSX.Element => <header>{children}</header>,
  DialogTitle: ({ children }: Wraps): JSX.Element => <h2>{children}</h2>,
  DialogDescription: ({ children }: Wraps): JSX.Element => <p>{children}</p>,
}));

describe("the window of Tu IA, as before", () => {
  it("opens with its title, what the AI is for, and what is connected being read", () => {
    const html = renderToStaticMarkup(<AiSettingsDialog open onOpenChange={vi.fn()} />);

    expect(html).toContain("<h2>Tu IA</h2>");
    expect(html).toContain(
      "<p>La IA que usan el asistente, el escaneo de tickets, el dictado de movimientos y las recomendaciones de compra.</p>",
    );
    expect(html).toMatch(/role="status"[^>]*>Cargando tu IA…</);
    expect(html).not.toContain("<form");
  });

  it("shows nothing while it is closed", () => {
    expect(renderToStaticMarkup(<AiSettingsDialog open={false} onOpenChange={vi.fn()} />)).toBe("");
  });
});

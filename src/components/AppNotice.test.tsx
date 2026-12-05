import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { AppNotice, getNotice, showNotice } from "./AppNotice";

describe("AppNotice (#318)", () => {
  it("keeps an empty live region in the page before any notice", () => {
    expect(renderToStaticMarkup(<AppNotice page="applications" />)).toMatch(/<div class="[^"]*" role="status"><\/div>/);
  });

  it("shows the latest notice with its action and a dismiss button", () => {
    const undo = vi.fn();
    showNotice("Archived “Old”.");
    showNotice("Archived “Data Intern”.", { label: "Undo", onClick: undo });
    const markup = renderToStaticMarkup(<AppNotice page="applications" />);

    expect(markup).toContain("Archived “Data Intern”.");
    expect(markup).not.toContain("Archived “Old”.");
    expect(markup).toContain(">Undo</button>");
    expect(markup).toContain('<span class="sr-only">Dismiss</span>');
    getNotice()?.action?.onClick();
    expect(undo).toHaveBeenCalledTimes(1);
  });
});

import type { ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { ResumeMetadata } from "../../types/application";
import { getDocumentDraftError, InlineAlert, NameError, ResumesPage } from "./ResumesPage";

const resume: ResumeMetadata = {
  id: "resume-1",
  displayName: "Software Resume",
  originalFileName: "software-resume.pdf",
  downloadFileName: "Software Resume.pdf",
  fileExtension: "pdf",
  mimeType: "application/pdf",
  fileSize: 2048,
  storageKey: "resumes/resume-1",
  contentHash: "hash",
  versionLabel: "Frontend",
  uploadedAt: "2026-09-01T00:00:00.000Z",
  updatedAt: "2026-09-02T00:00:00.000Z",
};

function renderPage(overrides: Partial<ComponentProps<typeof ResumesPage>> = {}) {
  return renderToStaticMarkup(
    <ResumesPage
      applications={[]}
      getResumeFile={vi.fn()}
      onDeleteResume={vi.fn()}
      onUpdateResume={vi.fn()}
      onUploadResume={vi.fn()}
      resumes={[resume]}
      {...overrides}
    />,
  );
}

function countMatches(markup: string, text: string) {
  return markup.split(text).length - 1;
}

describe("document library layouts", () => {
  it("sizes the table to its column widths and pins Actions to the right edge (#300, #351)", () => {
    const markup = renderPage();
    const pinned = /<t[hd] class="[^"]*\bsticky right-0\b[^"]*"/g;

    // table-fixed only applies with a set width; without one, a long name widens its column.
    expect(markup).toMatch(/<table class="[^"]*\bw-full\b[^"]*\btable-fixed\b/);
    expect(markup.match(pinned)).toHaveLength(2);
    expect(markup).toMatch(/<th class="[^"]*sticky right-0[^"]*bg-slate-50[^"]*"[^>]*>Actions<\/th>/);
  });

  it("renders cards below xl and keeps the table from xl", () => {
    const markup = renderPage();

    expect(markup).toContain('class="grid gap-3 p-3 lg:grid-cols-2 xl:hidden"');
    expect(markup).toContain("<article");
    expect(markup).toContain('class="relative hidden overflow-x-auto xl:block"');
    expect(markup).toContain("<table");
  });

  it("gives card actions visible labels and keeps table actions icon-only", () => {
    const markup = renderPage();

    for (const shortLabel of ["Preview", "Download", "Edit", "Delete"]) {
      expect(markup).toContain(`<span>${shortLabel}</span>`);
    }
    // Each action keeps one accessible name per layout: card and table.
    expect(countMatches(markup, 'aria-label="Preview resume Software Resume"')).toBe(2);
    expect(countMatches(markup, 'aria-label="Delete resume Software Resume"')).toBe(2);
    expect(countMatches(markup, 'title="Delete resume"')).toBe(1);
  });

  it("offers DOCX files a single, accurately named Download instead of a duplicate Open", () => {
    const markup = renderPage({
      resumes: [{ ...resume, fileExtension: "docx" }],
    });

    expect(markup).not.toContain("<span>Open</span>");
    expect(markup).not.toContain("Preview resume");
    // One Download per layout (card and table), not two.
    expect(countMatches(markup, 'aria-label="Download resume Software Resume"')).toBe(2);
  });

  it("keeps Preview for PDFs, whose preview opens the file rather than downloading it", () => {
    const markup = renderPage();

    expect(countMatches(markup, 'aria-label="Preview resume Software Resume"')).toBe(2);
    expect(countMatches(markup, 'aria-label="Download resume Software Resume"')).toBe(2);
  });

  it("names the document kind on cover letter cards", () => {
    const markup = renderPage({ documentKind: "cover letter" });

    expect(countMatches(markup, 'aria-label="Download cover letter Software Resume"')).toBe(2);
  });
});

describe("document cards on phones", () => {
  it("uses 15px names and 13px metadata below md", () => {
    const markup = renderPage({ resumes: [{ ...resume, notes: "Tailored for platform roles" }] });
    const card = /<article[\s\S]*?<\/article>/.exec(markup)?.[0] ?? "";

    expect(card).toMatch(/class="[^"]*max-md:text-\[15px\][^"]*">Software Resume<\/p>/);
    expect(card).toMatch(/class="[^"]*max-md:text-\[13px\][^"]*">Frontend<\/p>/);
    expect(card).toMatch(/class="[^"]*max-md:text-\[13px\][^"]*">Tailored for platform roles<\/p>/);
    expect(card).toMatch(/<dd class="[^"]*max-md:text-\[13px\][^"]*">software-resume\.pdf<\/dd>/);
  });
});

describe("document card actions on phones", () => {
  it("gives labelled card actions 44px targets in two columns below md", () => {
    const markup = renderPage();
    const card = /<article[\s\S]*?<\/article>/.exec(markup)?.[0] ?? "";
    const table = /<table[\s\S]*?<\/table>/.exec(markup)?.[0] ?? "";

    expect(card).toContain('class="mt-4 grid grid-cols-2 gap-2 md:flex md:flex-wrap"');
    for (const label of ["Preview resume", "Download resume", "Edit metadata", "Delete resume"]) {
      expect(card).toMatch(new RegExp(`aria-label="${label} Software Resume" class="[^"]*max-md:h-11`));
    }
    // Icon-only table actions keep their size.
    expect(table).not.toContain("max-md:h-11");
  });
});

describe("document upload panel on phones", () => {
  it("folds the optional name and version behind a collapsed toggle below md", () => {
    const markup = renderPage();

    expect(markup).toMatch(
      /<button aria-controls="[^"]+-name [^"]+-version" aria-expanded="false" class="[^"]*\bmd:hidden\b[^"]*"[^>]*>.*Add name and version<\/button>/,
    );
    expect(markup).toMatch(/<label class="block max-md:hidden" id="[^"]+-name">/);
    expect(markup).toMatch(/<label class="block max-md:hidden" id="[^"]+-version">/);
  });

  it("keeps the file input in the page for the Upload buttons, revealed on keyboard focus", () => {
    const markup = renderPage();

    expect(markup).toContain(
      '<label class="block max-md:sr-only max-md:focus-within:not-sr-only">',
    );
    expect(markup).toContain('id="resume-upload-file-input"');
    expect(renderPage({ documentKind: "cover letter" })).toContain(
      'id="cover-letter-upload-file-input"',
    );
  });

  it("gives the phone Upload and name/version buttons 44px targets", () => {
    const markup = renderPage();

    expect(markup).toMatch(/class="[^"]*max-md:h-11[^"]*"[^>]*><svg[\s\S]*?<\/svg>Upload resume<\/button>/);
    expect(markup).toMatch(/class="[^"]*max-md:h-11 md:hidden"[^>]*>[\s\S]*?Add name and version<\/button>/);
  });
});

// #264: say what the upload controls do.
describe("upload wording (#264)", () => {
  it.each([
    ["resume", "Upload resume"],
    ["cover letter", "Upload cover letter"],
  ] as const)("names the %s button after the header action", (documentKind, label) => {
    expect(renderPage({ documentKind })).toMatch(new RegExp(`</svg>${label}</button>`));
  });

  it("explains that name and version are optional and picking a file starts the upload", () => {
    const markup = renderPage();
    const hintId = /<p class="mt-2 text-xs text-muted" id="([^"]+)">Optional: add a name and version, then choose a PDF or DOCX file. Uploading starts when you pick the file.<\/p>/.exec(
      markup.replace(/\s+/g, " "),
    )?.[1];

    expect(hintId).toBeTruthy();
    expect(markup).toContain(`aria-describedby="${hintId}"`);
    expect(markup).toContain(">Display name<");
  });
});

// #350: messages are announced, and success doesn't show a warning icon.
describe("document page messages (#350)", () => {
  it("keeps empty alert and status regions in the page so new messages are announced", () => {
    const markup = renderPage();

    expect(markup).toMatch(/<div class="[^"]*empty:hidden[^"]*" role="alert"><\/div>/);
    expect(markup).toMatch(/<div class="[^"]*empty:hidden[^"]*" role="status"><\/div>/);
  });

  it("uses a warning icon for errors and a check icon for success", () => {
    const error = renderToStaticMarkup(<InlineAlert message="Upload failed." tone="danger" />);
    const success = renderToStaticMarkup(<InlineAlert message="Resume uploaded." tone="success" />);

    expect(error).toContain('role="alert"');
    expect(error).toContain("lucide-triangle-alert");
    expect(success).toContain('role="status"');
    expect(success).toContain("lucide-circle-check");
    expect(success).not.toContain("lucide-triangle-alert");
  });
});

// #359: a cleared display name is reported instead of silently kept.
describe("document display name check (#359)", () => {
  it.each(["", "   "])("requires a display name (%j)", (displayName) => {
    expect(getDocumentDraftError({ displayName })).toBe("Display name is required.");
  });

  it("accepts any non-blank name", () => {
    expect(getDocumentDraftError({ displayName: " Resume " })).toBe("");
  });

  it("announces the error so screen reader users hear why nothing saved", () => {
    const markup = renderToStaticMarkup(
      <NameError editor={{ nameError: "Display name is required.", nameErrorId: "name-error" }} />,
    );

    expect(markup).toBe('<p class="mt-1 text-xs font-medium text-destructive" id="name-error" role="alert">Display name is required.</p>');
  });
});

// #341: the empty library offers an upload instead of repeating the page title.
describe("empty document library (#341)", () => {
  it.each([
    ["resume", "Upload resume", "Resume library"],
    ["cover letter", "Upload cover letter", "Cover letter library"],
  ] as const)("offers %s uploads without a repeated page-title heading", (documentKind, label, title) => {
    const markup = renderPage({ documentKind, resumes: [] });
    const empty = /<section class="flex min-h-\[360px\][\s\S]*?<\/section>/.exec(markup)?.[0] ?? "";

    expect(empty).toContain(`>${title}</h2>`);
    expect(empty).toMatch(new RegExp(`<button[^>]*type="button"><svg[\\s\\S]*?</svg>${label}</button>`));
    expect(empty).not.toContain("uppercase");
  });
});

// #360: repeated action buttons say which document they act on.
describe("document action names (#360)", () => {
  it("adds the document name to each action's screen-reader name and keeps tooltips short", () => {
    const markup = renderPage({
      resumes: [resume, { ...resume, id: "resume-2", displayName: "Data Resume", storageKey: "resumes/resume-2" }],
    });

    expect(countMatches(markup, 'aria-label="Delete resume Software Resume"')).toBe(2);
    expect(countMatches(markup, 'aria-label="Delete resume Data Resume"')).toBe(2);
    expect(countMatches(markup, 'title="Delete resume"')).toBe(2);
  });
});

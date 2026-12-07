import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { CodeBlock } from "../src/components/ui";

describe("escaping", () => {
  it("renders code as text", () => {
    const html = renderToStaticMarkup(<CodeBlock code={'<script>alert(1)</script>'} />);
    expect(html).not.toContain("<script>alert");
    expect(html).toContain("&lt;script&gt;");
  });
});

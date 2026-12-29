import { expect, test } from "@playwright/test";

// The checker reads the answer of the bare address, without running scripts: the tag must be in the <head> the server sends.
for (const path of ["/", "/en", "/fa"]) {
  test(`the ownership tags are in the head of ${path}`, async ({ request }) => {
    const html = await (await request.get(path)).text();
    const head = html.slice(0, html.indexOf("</head>"));
    expect(head).toContain('<meta name="google-site-verification" content="iPZLMmaUemWU348LPWJ11--BNSJfBiFWQWtVPSk0X6A"/>');
    expect(head).toContain('<meta name="sideprojectors-verification" content="2bfab98144dbab9d5d6628eb8fb477c4"/>');
  });
}

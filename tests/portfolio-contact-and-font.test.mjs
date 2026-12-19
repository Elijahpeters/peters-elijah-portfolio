import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../", import.meta.url);
const source = (path) => readFile(new URL(path, root), "utf8");

test("the contact form sends through FormSubmit's private alias", async () => {
  const [form, config] = await Promise.all([
    source("app/components/ContactForm.tsx"),
    source("next.config.ts"),
  ]);

  assert.match(form, /https:\/\/formsubmit\.co\/ajax\/42c4ec36902d87fd758ad1b45c01fd35/);
  assert.doesNotMatch(form, /formsubmit\.co\/(?:ajax\/)?[^"'\s]*@/);
  assert.doesNotMatch(form, /fetch\("\/api\/contact"/);
  assert.match(form, /_subject: `Portfolio contact/);
  assert.match(form, /SEND_WAIT_MS = 60_000/);
  assert.match(form, /String\(result\.success\) === "true"/);
  assert.match(form, /"Sending…"/);
  assert.match(form, /"Sent"/);
  assert.match(form, /contact-form__spinner/);
  assert.match(form, /values\.website\.trim\(\)/);
  assert.match(config, /connect-src 'self'[^"]*https:\/\/formsubmit\.co/);
});

test("the portfolio uses the self-hosted Figtree font and SkyETA keeps its system font", async () => {
  const [css, skyeta, info] = await Promise.all([
    source("app/globals.css"),
    source("app/skyeta/skyeta.module.css"),
    source("app/skyeta/info.module.css"),
  ]);

  assert.equal((css.match(/font-family: "Figtree";/g) ?? []).length, 2);
  assert.equal((css.match(/font-display: swap;/g) ?? []).length, 2);
  assert.match(css, /--sans: "Figtree", system-ui/);
  assert.match(css, /--serif: "Figtree", system-ui/);
  for (const styles of [skyeta, info]) {
    assert.match(styles, /--sans: var\(--system-sans\);/);
    assert.match(styles, /--serif: var\(--system-serif\);/);
  }
  await Promise.all([
    access(new URL("public/assets/fonts/figtree-latin-wght-normal.woff2", root)),
    access(new URL("public/assets/fonts/figtree-latin-ext-wght-normal.woff2", root)),
    access(new URL("public/assets/fonts/Figtree-OFL.txt", root)),
  ]);
});

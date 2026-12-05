import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { appendFile, lstat, mkdir, mkdtemp, open, realpath, rm, symlink, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { discoverPdfs, documentIdFor } from "../dist/files/discovery.js";
import { readPdfCandidate } from "../dist/files/read-pdf.js";

async function fixture(t) {
  const base = await mkdtemp(join(await realpath(tmpdir()), "localdoc-"));
  t.after(() => rm(base, { recursive: true, force: true }));
  await mkdir(join(base, "root", "nested"), { recursive: true });
  await mkdir(join(base, "root-other"));
  await writeFile(join(base, "root", "nested", "normal.pdf"), "");
  await writeFile(join(base, "root-other", "secret.pdf"), "");
  return base;
}

test("nested duplicate names have distinct stable IDs scoped to the root", async (t) => {
  const base = await fixture(t);
  const root = join(base, "root");
  await mkdir(join(root, "sürüm", "v2"), { recursive: true });
  await writeFile(join(root, "sürüm", "v2", "normal.pdf"), "");
  await writeFile(join(root, "nested", "extra.PDF"), "");
  await writeFile(join(root, "nested", "ignore.txt"), "");

  const scan = async () => new Map((await discoverPdfs(root)).map(d => [d.relativePath, d]));
  const first = await scan();
  assert.deepEqual([...first.keys()].sort(), [
    "nested/extra.PDF", "nested/normal.pdf", "sürüm/v2/normal.pdf",
  ]);
  const a = first.get("nested/normal.pdf");
  const b = first.get("sürüm/v2/normal.pdf");
  assert.equal(a.document, b.document);
  assert.match(a.documentId, /^[a-f0-9]{64}$/);
  assert.notEqual(a.documentId, b.documentId);
  await writeFile(join(root, "nested", "normal.pdf"), "edited");
  assert.deepEqual(await scan(), first);
  const other = await fixture(t);
  const [copy] = await discoverPdfs(join(other, "root"));
  assert.notEqual(copy.documentId, a.documentId);
});

async function verifyEscape(base, name, target) {
  const link = join(base, "root", "nested", name);
  assert.ok((await lstat(link)).isSymbolicLink());
  assert.equal(await realpath(link), await realpath(target));
  const hits = await discoverPdfs(join(base, "root"));
  assert.deepEqual(hits.map(d => d.relativePath), ["nested/normal.pdf"]);
}

test("external file and directory symlinks are excluded", async (t) => {
  // A pre-created fixture lets the scanner run without Windows elevation.
  const prepared = process.env.LOCALDOC_LINK_FIXTURE;
  const base = prepared || await fixture(t);
  const nested = join(base, "root", "nested");
  const outside = join(base, "root-other");
  const secret = join(outside, "secret.pdf");
  if (!prepared) {
    await symlink(secret, join(nested, "alias.pdf"), "file");
    await symlink(outside, join(nested, "escape"), "dir");
  }
  assert.ok((await lstat(outside)).isDirectory());
  assert.ok((await lstat(secret)).isFile());
  await verifyEscape(base, "alias.pdf", secret);
  await verifyEscape(base, "escape", outside);
  await assert.rejects(discoverPdfs(join(nested, "escape")), /ordinary directories/);
  const root = join(base, "root");
  await assert.rejects(readPdfCandidate(root, candidate(root, "nested/alias.pdf")), /Invalid PDF path/);
  await assert.rejects(readPdfCandidate(root, candidate(root, "nested/escape/secret.pdf")), /Invalid PDF directory/);
});

if (process.platform === "win32") {
  test("Windows junctions are excluded and cannot be root ancestors", async (t) => {
    const base = await fixture(t);
    const outside = join(base, "root-other");
    const link = join(base, "root", "nested", "junction");
    await mkdir(join(outside, "child"));
    await symlink(outside, link, "junction");
    await verifyEscape(base, "junction", outside);
    await assert.rejects(discoverPdfs(join(link, "child")), /ordinary directories/);
    const root = join(base, "root");
    await assert.rejects(readPdfCandidate(root, candidate(root, "nested/junction/secret.pdf")), /Invalid PDF directory/);
  });
}

function candidate(root, relativePath) {
  return {
    documentId: documentIdFor(root, relativePath),
    document: relativePath.split("/").at(-1),
    relativePath,
  };
}

// A minimal one-page PDF with a byte-accurate cross-reference table.
function pdfBytes(marker) {
  let pdf = "%PDF-1.4\n";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] >>",
  ];
  const offsets = objects.map((body, i) => {
    const offset = pdf.length;
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return offset;
  });
  const start = pdf.length;
  pdf += "xref\n0 4\n0000000000 65535 f \n";
  for (const offset of offsets) pdf += `${String(offset).padStart(10, "0")} 00000 n \n`;
  return Buffer.from(`${pdf}trailer\n<< /Size 4 /Root 1 0 R >>\n%${marker}\nstartxref\n${start}\n%%EOF\n`);
}

test("reads distinct PDF bytes from discovered duplicate names and hashes those bytes", async (t) => {
  const root = join(await fixture(t), "root");
  await mkdir(join(root, "Türkçe sürüm"));
  const expected = new Map([
    ["nested/normal.pdf", pdfBytes("first")],
    ["Türkçe sürüm/normal.pdf", pdfBytes("second")],
  ]);
  for (const [path, bytes] of expected) await writeFile(join(root, path), bytes);
  const discovered = await discoverPdfs(root);
  assert.equal(discovered.length, 2);
  for (const found of discovered) {
    const bytes = expected.get(found.relativePath);
    const actual = await readPdfCandidate(root, found, bytes.length);
    assert.deepEqual(Buffer.from(actual.bytes), bytes);
    assert.equal(actual.contentDigest, createHash("sha256").update(bytes).digest("hex"));
  }
});

test("rejects outside paths, foreign IDs, oversized, missing and nonregular files", async (t) => {
  const base = await fixture(t);
  const root = join(base, "root");
  for (const path of ["../root-other/secret.pdf", join(base, "root-other", "secret.pdf")]) {
    await assert.rejects(readPdfCandidate(root, candidate(root, path)), /Invalid PDF candidate/);
  }
  await assert.rejects(
    readPdfCandidate(root, candidate(join(base, "root-other"), "nested/normal.pdf")),
    /Invalid PDF candidate ID/,
  );
  const found = candidate(root, "nested/normal.pdf");
  await writeFile(join(root, found.relativePath), pdfBytes("oversized"));
  await assert.rejects(readPdfCandidate(root, found, 8), /PDF exceeds size limit/);
  await rm(join(root, found.relativePath));
  await assert.rejects(readPdfCandidate(root, found), { code: "ENOENT" });
  await mkdir(join(root, found.relativePath));
  await assert.rejects(readPdfCandidate(root, found), /Invalid PDF path/);
});

async function expectReadRejection(t, mutate, expectedError) {
  const root = join(await fixture(t), "root");
  const relativePath = "nested/normal.pdf";
  const path = join(root, relativePath);
  const bytes = pdfBytes("growing");
  await writeFile(path, bytes);
  const probe = await open(path);
  const prototype = Object.getPrototypeOf(probe);
  await probe.close();
  const originalRead = prototype.read;
  let readingHandle;
  t.mock.method(prototype, "read", async function (...args) {
    if (!readingHandle) {
      readingHandle = this;
      await mutate(path);
    }
    return originalRead.apply(this, args);
  });

  await assert.rejects(readPdfCandidate(root, candidate(root, relativePath), bytes.length), expectedError);
  assert.ok(readingHandle);
  assert.equal(readingHandle.fd, -1);
}

test("rejects growth during a read and closes the same handle", async (t) => {
  await expectReadRejection(t, path => appendFile(path, "changed"), /PDF exceeds size limit/);
});

test("rejects a detectable same-size edit and closes the same handle", async (t) => {
  await expectReadRejection(t, async (path) => {
    await writeFile(path, pdfBytes("updated"));
    await utimes(path, new Date(0), new Date(0));
  }, /PDF changed while reading/);
});

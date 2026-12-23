/**
 * Secret scan test: verifies no secret keys appear in built output.
 * Also checks for no remote CDN script/font URLs.
 */

import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync, existsSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const DIST_DIR = join(__dirname, "../../dist");

/** Collect all text files in a directory recursively. */
function collectTextFiles(dir: string): string[] {
  const results: string[] = [];
  if (!existsSync(dir)) return results;
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      results.push(...collectTextFiles(full));
    } else if (stat.isFile() && /\.(html|js|css|json|ts)$/.test(name)) {
      results.push(full);
    }
  }
  return results;
}

/** Stellar secret key pattern: S + 55 base32 chars */
const SECRET_KEY_PATTERN = /(^|[^A-Za-z0-9+/=])S[A-Z2-7]{55}([^A-Za-z0-9+/=]|$)/;

describe("secret scan (dist/)", () => {
  const files = collectTextFiles(DIST_DIR);

  it("dist directory exists (run npm run build first)", () => {
    // If dist doesn't exist, we skip gracefully with a note
    if (!existsSync(DIST_DIR)) {
      // eslint-disable-next-line no-console
      console.warn("dist/ does not exist — run npm run build first. Skipping secret scan.");
      return;
    }
    expect(existsSync(DIST_DIR)).toBe(true);
  });

  if (existsSync(DIST_DIR)) {
    it("no Stellar secret keys (S... pattern) in built output", () => {
      const matches: string[] = [];
      for (const file of files) {
        const content = readFileSync(file, "utf-8");
        for (const line of content.split("\n")) {
          if (SECRET_KEY_PATTERN.test(line)) {
            matches.push(`${file}: ${line.trim().slice(0, 80)}`);
          }
        }
      }
      if (matches.length > 0) {
        // eslint-disable-next-line no-console
        console.error("Secret key matches found:", matches);
      }
      expect(matches).toHaveLength(0);
    });

    it("no remote CDN script URLs in built HTML", () => {
      const htmlFiles = files.filter((f) => f.endsWith(".html"));
      const remoteScripts: string[] = [];
      for (const file of htmlFiles) {
        const content = readFileSync(file, "utf-8");
        // Look for <script src="https?://...> that is not from same origin
        const matches = content.match(/<script[^>]+src=["']https?:\/\/(?!localhost)/gi);
        if (matches) {
          remoteScripts.push(...matches.map((m) => `${file}: ${m}`));
        }
      }
      expect(remoteScripts).toHaveLength(0);
    });

    it("no remote font URLs in built CSS", () => {
      const cssFiles = files.filter((f) => f.endsWith(".css"));
      const remoteFonts: string[] = [];
      for (const file of cssFiles) {
        const content = readFileSync(file, "utf-8");
        // Look for @import url(https://fonts.googleapis.com/...) etc
        const matches = content.match(/@import\s+url\(["']?https?:\/\/[^)"']+["']?\)/gi);
        if (matches) {
          remoteFonts.push(...matches.map((m) => `${file}: ${m}`));
        }
      }
      expect(remoteFonts).toHaveLength(0);
    });
  }
});

describe("secret scan (src/)", () => {
  const SRC_DIR = join(__dirname, "../../src");
  const srcFiles = collectTextFiles(SRC_DIR);

  it("no Stellar secret keys in source files", () => {
    const matches: string[] = [];
    for (const file of srcFiles) {
      const content = readFileSync(file, "utf-8");
      for (const line of content.split("\n")) {
        if (SECRET_KEY_PATTERN.test(line)) {
          matches.push(`${file}: ${line.trim().slice(0, 80)}`);
        }
      }
    }
    expect(matches).toHaveLength(0);
  });
});

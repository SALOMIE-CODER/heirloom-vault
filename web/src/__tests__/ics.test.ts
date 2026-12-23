import { describe, it, expect } from "vitest";
import {
  generateHeartbeatIcs,
  escapeIcsText,
  formatIcsDatetime,
  foldIcsLine,
  buildVevent,
} from "../ics.js";

const SAMPLE_DEADLINE_UNIX = 1797989452; // from evidence/run.json
const SAMPLE_CONTRACT_ID = "CCKP3VO7KR6YSSJKMSGODYRB4K47DBB7O4M2463LMS4PNDUL6FJ2MEG7";
const SAMPLE_VAULT_ID = 0;

describe("escapeIcsText", () => {
  it("escapes backslashes", () => {
    expect(escapeIcsText("a\\b")).toBe("a\\\\b");
  });
  it("escapes semicolons", () => {
    expect(escapeIcsText("a;b")).toBe("a\\;b");
  });
  it("escapes commas", () => {
    expect(escapeIcsText("a,b")).toBe("a\\,b");
  });
  it("escapes newlines", () => {
    expect(escapeIcsText("a\nb")).toBe("a\\nb");
  });
  it("does not alter plain text", () => {
    expect(escapeIcsText("hello world 123")).toBe("hello world 123");
  });
});

describe("formatIcsDatetime", () => {
  it("formats a UTC date correctly", () => {
    // 2027-01-01T00:00:00Z
    const d = new Date("2027-01-01T00:00:00Z");
    expect(formatIcsDatetime(d)).toBe("20270101T000000Z");
  });

  it("formats the evidence deadline timestamp", () => {
    const d = new Date(SAMPLE_DEADLINE_UNIX * 1000);
    const result = formatIcsDatetime(d);
    // Must end with Z
    expect(result).toMatch(/Z$/);
    // Must be 16 chars: YYYYMMDDTHHMMSSZ
    expect(result.length).toBe(16);
  });

  it("pads single-digit months and days", () => {
    const d = new Date("2027-02-05T03:07:09Z");
    expect(formatIcsDatetime(d)).toBe("20270205T030709Z");
  });
});

describe("foldIcsLine", () => {
  it("does not fold short lines", () => {
    const short = "X".repeat(75);
    expect(foldIcsLine(short)).toBe(short);
  });

  it("folds a line longer than 75 octets", () => {
    const long = "SUMMARY:" + "A".repeat(80);
    const folded = foldIcsLine(long);
    const lines = folded.split("\r\n");
    expect(lines.length).toBeGreaterThan(1);
    // All continuation lines must start with a space
    for (const line of lines.slice(1)) {
      expect(line.startsWith(" ")).toBe(true);
    }
  });

  it("produces first line of exactly 75 chars", () => {
    const long = "X".repeat(100);
    const folded = foldIcsLine(long);
    const lines = folded.split("\r\n");
    expect(lines[0].length).toBe(75);
  });
});

describe("buildVevent", () => {
  const now = new Date("2026-12-23T00:00:00Z");
  const start = new Date(SAMPLE_DEADLINE_UNIX * 1000 - 24 * 3600 * 1000);

  const params = {
    uid: "test-uid-123",
    dtstart: start,
    dtstamp: now,
    summary: "Test reminder",
    description: "Test description",
  };

  it("includes BEGIN:VEVENT and END:VEVENT", () => {
    const vevent = buildVevent(params);
    expect(vevent).toContain("BEGIN:VEVENT");
    expect(vevent).toContain("END:VEVENT");
  });

  it("includes UID", () => {
    const vevent = buildVevent(params);
    expect(vevent).toContain("UID:test-uid-123");
  });

  it("uses CRLF line endings", () => {
    const vevent = buildVevent(params);
    expect(vevent).toContain("\r\n");
  });

  it("includes DTSTART in UTC format", () => {
    const vevent = buildVevent(params);
    expect(vevent).toMatch(/DTSTART:\d{8}T\d{6}Z/);
  });

  it("includes DTSTAMP", () => {
    const vevent = buildVevent(params);
    expect(vevent).toContain("DTSTAMP:20261223T000000Z");
  });
});

describe("generateHeartbeatIcs", () => {
  const ics = generateHeartbeatIcs({
    contractId: SAMPLE_CONTRACT_ID,
    vaultId: SAMPLE_VAULT_ID,
    deadlineUnixSecs: SAMPLE_DEADLINE_UNIX,
  });

  it("starts with BEGIN:VCALENDAR", () => {
    expect(ics.startsWith("BEGIN:VCALENDAR")).toBe(true);
  });

  it("ends with END:VCALENDAR", () => {
    expect(ics.trimEnd().endsWith("END:VCALENDAR")).toBe(true);
  });

  it("contains exactly two VEVENT blocks", () => {
    const count = (ics.match(/BEGIN:VEVENT/g) ?? []).length;
    expect(count).toBe(2);
  });

  it("uses CRLF line endings throughout", () => {
    // Every line break should be CRLF
    const lf = (ics.match(/(?<!\r)\n/g) ?? []).length;
    expect(lf).toBe(0);
  });

  it("includes VERSION:2.0", () => {
    expect(ics).toContain("VERSION:2.0");
  });

  it("includes PRODID", () => {
    expect(ics).toContain("PRODID:");
  });

  it("includes vault id in description", () => {
    // Description is folded at 75 chars; unfold by removing CRLF+space sequences
    const unfolded = ics.replace(/\r\n[ \t]/g, "");
    expect(unfolded).toContain(`Vault ID: ${SAMPLE_VAULT_ID}`);
  });

  it("includes contract id in description", () => {
    const unfolded = ics.replace(/\r\n[ \t]/g, "");
    expect(unfolded).toContain(`Contract: ${SAMPLE_CONTRACT_ID}`);
  });

  it("re-derives 24h event time from deadline", () => {
    // The 24h-before event DTSTART should be deadline - 24*3600 seconds
    const minus24h = new Date(SAMPLE_DEADLINE_UNIX * 1000 - 24 * 3600 * 1000);
    const expected24h = formatIcsDatetime(minus24h);
    expect(ics).toContain(`DTSTART:${expected24h}`);
  });

  it("re-derives 1h event time from deadline", () => {
    const minus1h = new Date(SAMPLE_DEADLINE_UNIX * 1000 - 1 * 3600 * 1000);
    const expected1h = formatIcsDatetime(minus1h);
    expect(ics).toContain(`DTSTART:${expected1h}`);
  });

  it("includes 'heartbeat' in summary", () => {
    expect(ics.toLowerCase()).toContain("heartbeat");
  });
});

/**
 * iCalendar (.ics) file generation for heartbeat reminders.
 *
 * Generates an .ics file with two VEVENT entries:
 *   - 24 hours before the deadline
 *   - 1 hour before the deadline
 *
 * Both remind the owner to send a heartbeat before the vault matures.
 * The contract does NOT send notifications; this is a convenience only.
 */

/** Escape special characters in an iCalendar text value. */
export function escapeIcsText(text: string): string {
  return text
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\n/g, "\\n");
}

/** Format a Date as an iCal UTC datetime string: YYYYMMDDTHHMMSSZ */
export function formatIcsDatetime(date: Date): string {
  const pad = (n: number): string => n.toString().padStart(2, "0");
  return (
    date.getUTCFullYear().toString() +
    pad(date.getUTCMonth() + 1) +
    pad(date.getUTCDate()) +
    "T" +
    pad(date.getUTCHours()) +
    pad(date.getUTCMinutes()) +
    pad(date.getUTCSeconds()) +
    "Z"
  );
}

/** Fold a long line to 75-octet segments per RFC 5545. */
export function foldIcsLine(line: string): string {
  if (line.length <= 75) return line;
  const chunks: string[] = [];
  let remaining = line;
  chunks.push(remaining.slice(0, 75));
  remaining = remaining.slice(75);
  while (remaining.length > 0) {
    chunks.push(" " + remaining.slice(0, 74));
    remaining = remaining.slice(74);
  }
  return chunks.join("\r\n");
}

export interface IcsEventParams {
  uid: string;
  dtstart: Date;
  dtstamp: Date;
  summary: string;
  description: string;
}

/** Build a single VEVENT block. */
export function buildVevent(params: IcsEventParams): string {
  const lines = [
    "BEGIN:VEVENT",
    `UID:${escapeIcsText(params.uid)}`,
    `DTSTAMP:${formatIcsDatetime(params.dtstamp)}`,
    `DTSTART:${formatIcsDatetime(params.dtstart)}`,
    `DTEND:${formatIcsDatetime(new Date(params.dtstart.getTime() + 15 * 60 * 1000))}`,
    foldIcsLine(`SUMMARY:${escapeIcsText(params.summary)}`),
    foldIcsLine(`DESCRIPTION:${escapeIcsText(params.description)}`),
    "END:VEVENT",
  ];
  return lines.join("\r\n");
}

export interface HeartbeatReminderParams {
  contractId: string;
  vaultId: number;
  deadlineUnixSecs: number;
}

/**
 * Generate an .ics file content with two reminders for a vault heartbeat.
 * Returns the full file content as a string (CRLF line endings per RFC 5545).
 */
export function generateHeartbeatIcs(params: HeartbeatReminderParams): string {
  const { contractId, vaultId, deadlineUnixSecs } = params;
  const deadlineMs = deadlineUnixSecs * 1000;
  const now = new Date();

  const minus24h = new Date(deadlineMs - 24 * 3600 * 1000);
  const minus1h = new Date(deadlineMs - 1 * 3600 * 1000);
  const deadline = new Date(deadlineMs);

  const descBase =
    `Send a heartbeat transaction to keep your Heirloom Vault alive.` +
    `\nIf you miss the deadline, the vault matures and heirs may claim.` +
    `\n\nContract: ${contractId}` +
    `\nVault ID: ${vaultId}` +
    `\nDeadline: ${deadline.toISOString()} (UTC)` +
    `\n\nThis is a calendar convenience only. The contract does not send notifications.`;

  const event24h = buildVevent({
    uid: `heirloom-vault-${contractId}-${vaultId}-24h@heirloom-vault`,
    dtstart: minus24h,
    dtstamp: now,
    summary: `Heirloom Vault ${vaultId}: send heartbeat (24h warning)`,
    description: descBase,
  });

  const event1h = buildVevent({
    uid: `heirloom-vault-${contractId}-${vaultId}-1h@heirloom-vault`,
    dtstart: minus1h,
    dtstamp: now,
    summary: `Heirloom Vault ${vaultId}: send heartbeat URGENT (1h warning)`,
    description: descBase,
  });

  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Heirloom Vault//Heartbeat Reminder//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    event24h,
    event1h,
    "END:VCALENDAR",
  ];

  return lines.join("\r\n");
}

/** Trigger a browser download of an .ics file. */
export function downloadIcs(filename: string, content: string): void {
  const blob = new Blob([content], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

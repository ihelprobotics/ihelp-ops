import { ASSESSMENT_FILE_TYPES } from "./assessment-model";

// Read only ZIP directory entries. The application never unpacks uploaded files.
function hasOfficeDocument(bytes: Buffer, mainPart: string): boolean {
  if (bytes.length < 22 || bytes.readUInt32LE(0) !== 0x04034b50) return false;
  const firstPossibleEnd = Math.max(0, bytes.length - 65_557);
  let end = bytes.length - 22;
  while (end >= firstPossibleEnd && (
    bytes.readUInt32LE(end) !== 0x06054b50 ||
    end + 22 + bytes.readUInt16LE(end + 20) !== bytes.length
  )) end--;
  if (end < firstPossibleEnd || bytes.readUInt32LE(end + 4) !== 0) return false;
  const entryCount = bytes.readUInt16LE(end + 10);
  let offset = bytes.readUInt32LE(end + 16);
  if (offset + bytes.readUInt32LE(end + 12) !== end) return false;
  const required = new Set(["[Content_Types].xml", mainPart]);
  for (let index = 0; index < entryCount; index++) {
    if (offset + 46 > end || bytes.readUInt32LE(offset) !== 0x02014b50) return false;
    const nameLength = bytes.readUInt16LE(offset + 28);
    const nameEnd = offset + 46 + nameLength;
    const next = nameEnd + bytes.readUInt16LE(offset + 30) + bytes.readUInt16LE(offset + 32);
    if (next > end) return false;
    required.delete(bytes.toString("utf8", offset + 46, nameEnd));
    offset = next;
  }
  return offset === end && required.size === 0;
}

export function matchesAssessmentFile(bytes: Buffer, type: string): boolean {
  switch (type) {
    case ASSESSMENT_FILE_TYPES.pdf:
      return /^%PDF-[12]\.\d/.test(bytes.toString("ascii", 0, 8));
    case ASSESSMENT_FILE_TYPES.ppt:
      return bytes.subarray(0, 8).equals(Buffer.from("d0cf11e0a1b11ae1", "hex")) &&
        bytes.includes(Buffer.from("PowerPoint Document\0", "utf16le"));
    case ASSESSMENT_FILE_TYPES.pptx:
      return hasOfficeDocument(bytes, "ppt/presentation.xml");
    case ASSESSMENT_FILE_TYPES.docx:
      return hasOfficeDocument(bytes, "word/document.xml");
    default:
      return false;
  }
}

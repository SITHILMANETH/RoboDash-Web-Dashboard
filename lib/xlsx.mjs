import { Unzip, UnzipInflate } from "fflate";
import { XMLParser, XMLValidator } from "fast-xml-parser";

const MAX_ARCHIVE_BYTES = 5 * 1024 * 1024;
const MAX_XML_BYTES = 5 * 1024 * 1024;
const MAX_TOTAL_XML_BYTES = 10 * 1024 * 1024;
const MAX_ENTRIES = 256;
const MAX_ROWS = 200;
const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  textNodeName: "#text",
  parseTagValue: false,
  trimValues: true
});

function array(value) {
  if (value == null) return [];
  return Array.isArray(value) ? value : [value];
}

function text(value) {
  if (value == null) return "";
  if (typeof value === "string" || typeof value === "number") return String(value);
  if (Array.isArray(value)) return value.map(text).join("");
  if (typeof value === "object") {
    if (Object.hasOwn(value, "#text")) return text(value["#text"]);
    return Object.entries(value)
      .filter(([key]) => !key.startsWith("@_"))
      .map(([, child]) => text(child))
      .join("");
  }
  return "";
}

function parseXml(xml, description) {
  const validation = XMLValidator.validate(xml);
  if (validation !== true) throw new Error(`The workbook contains invalid ${description} XML.`);
  return parser.parse(xml);
}

function relevantXml(path) {
  return path === "xl/workbook.xml"
    || path === "xl/_rels/workbook.xml.rels"
    || path === "xl/sharedStrings.xml"
    || /^xl\/worksheets\/sheet\d+\.xml$/.test(path);
}

function readXmlFiles(input) {
  if (!(input instanceof Uint8Array) || input.length < 4 || input.length > MAX_ARCHIVE_BYTES) {
    throw new Error("Choose an Excel .xlsx file no larger than 5 MB.");
  }

  const files = new Map();
  let entries = 0;
  let totalXmlBytes = 0;
  let actualXmlBytes = 0;
  let failure = null;
  const unzip = new Unzip((file) => {
    entries += 1;
    if (entries > MAX_ENTRIES) {
      failure = new Error("The workbook contains too many files.");
      file.terminate();
      return;
    }
    if (!relevantXml(file.name)) return;
    if (file.originalSize > MAX_XML_BYTES || totalXmlBytes + file.originalSize > MAX_TOTAL_XML_BYTES) {
      failure = new Error("The workbook contains too much XML data.");
      file.terminate();
      return;
    }
    totalXmlBytes += file.originalSize || 0;
    const chunks = [];
    let fileBytes = 0;
    file.ondata = (error, chunk, final) => {
      if (error) {
        failure = new Error("The workbook archive could not be read.");
        return;
      }
      fileBytes += chunk.length;
      actualXmlBytes += chunk.length;
      if (fileBytes > MAX_XML_BYTES || fileBytes > (file.originalSize || MAX_XML_BYTES)
        || actualXmlBytes > MAX_TOTAL_XML_BYTES) {
        failure = new Error("The workbook contains an invalid XML file size.");
        file.terminate();
        return;
      }
      chunks.push(chunk);
      if (final) {
        const content = new Uint8Array(fileBytes);
        let offset = 0;
        for (const part of chunks) {
          content.set(part, offset);
          offset += part.length;
        }
        files.set(file.name, new TextDecoder().decode(content));
      }
    };
    file.start();
  });
  unzip.register(UnzipInflate);
  try {
    unzip.push(input, true);
  } catch {
    throw new Error("The workbook archive is invalid or uses an unsupported compression method.");
  }
  if (failure) throw failure;
  return files;
}

function columnIndex(reference) {
  const letters = String(reference || "").match(/^[A-Z]+/i)?.[0]?.toUpperCase();
  if (!letters) return -1;
  return [...letters].reduce((index, letter) => index * 26 + letter.charCodeAt(0) - 64, 0) - 1;
}

function cellValue(cell, sharedStrings) {
  const type = cell["@_t"];
  if (type === "s") {
    const index = Number(text(cell.v));
    return Number.isInteger(index) && index >= 0 ? sharedStrings[index] || "" : "";
  }
  if (type === "inlineStr") return text(cell.is);
  return text(cell.v);
}

function worksheetPath(workbook, relationships) {
  const sheet = array(workbook.workbook?.sheets?.sheet)[0];
  const relationId = sheet?.["@_r:id"];
  if (!relationId) throw new Error("The workbook does not contain a readable worksheet.");
  const relation = array(relationships.Relationships?.Relationship)
    .find((item) => item["@_Id"] === relationId);
  const target = relation?.["@_Target"];
  if (!target || relation["@_TargetMode"] === "External") {
    throw new Error("The workbook's first worksheet reference is invalid.");
  }
  const path = target.startsWith("/")
    ? target.slice(1)
    : new URL(target, "https://xlsx.invalid/xl/").pathname.slice(1);
  if (!/^xl\/worksheets\/sheet\d+\.xml$/.test(path)) {
    throw new Error("The workbook's first worksheet path is not supported.");
  }
  return path;
}

export function parseTeamWorkbook(input) {
  const files = readXmlFiles(input);
  const workbookXml = files.get("xl/workbook.xml");
  const relationsXml = files.get("xl/_rels/workbook.xml.rels");
  if (!workbookXml || !relationsXml) {
    throw new Error("This is not a readable Excel .xlsx workbook.");
  }
  const workbook = parseXml(workbookXml, "workbook");
  const relationships = parseXml(relationsXml, "workbook relationship");
  const sheetXml = files.get(worksheetPath(workbook, relationships));
  if (!sheetXml) throw new Error("The workbook's first worksheet is missing.");

  const sharedStringsXml = files.get("xl/sharedStrings.xml");
  const sharedStrings = sharedStringsXml
    ? array(parseXml(sharedStringsXml, "shared string").sst?.si).map(text)
    : [];
  const worksheet = parseXml(sheetXml, "worksheet");
  const rows = array(worksheet.worksheet?.sheetData?.row);
  let headers = null;
  let headerRow = 0;
  const parsedRows = [];

  for (const row of rows) {
    const cells = new Map();
    for (const cell of array(row.c)) {
      const index = columnIndex(cell["@_r"]);
      if (index >= 0) cells.set(index, cellValue(cell, sharedStrings).trim());
    }
    const lastColumn = Math.max(-1, ...cells.keys());
    const values = Array.from({ length: lastColumn + 1 }, (_, index) => cells.get(index) || "");
    if (!headers) {
      if (!values.some(Boolean)) continue;
      headers = values.map((value) => value.trim());
      headerRow = Number(row["@_r"]) || 1;
      if (!headers.some((value) => value)) throw new Error("The first worksheet needs a header row.");
      const normalized = headers.map((value) => value.toLowerCase().replace(/[^a-z0-9]/g, ""));
      if (new Set(normalized.filter(Boolean)).size !== normalized.filter(Boolean).length) {
        throw new Error("The workbook has duplicate column headings.");
      }
      continue;
    }
    if (!values.some(Boolean)) continue;
    const record = {};
    headers.forEach((header, index) => {
      if (header) record[header] = values[index] || "";
    });
    parsedRows.push({ rowNumber: Number(row["@_r"]) || headerRow + parsedRows.length + 1, values: record });
    if (parsedRows.length > MAX_ROWS) throw new Error("Import no more than 200 teams at a time.");
  }

  if (!headers) throw new Error("The workbook's first worksheet is empty.");
  return parsedRows;
}

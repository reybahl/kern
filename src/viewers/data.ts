// Handles embedded newlines, escaped quotes, BOM, and CRLF without splitting the whole file twice.
export function parseCsv(text: string) {
  const rows: string[][] = [];
  let row: string[] = [],
    cell = "",
    quoted = false;
  for (let i = text.charCodeAt(0) === 65279 ? 1 : 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = false;
    } else if (c === '"' && !cell) quoted = true;
    else if (c === ",") {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
      if (c === "\r" && text[i + 1] === "\n") i++;
    } else cell += c;
  }
  if (row.length || cell || text.endsWith('"')) rows.push([...row, cell]);
  return rows;
}
export function patches(text: string) {
  const git = /^diff --git /m.test(text);
  return text
    .replaceAll("\r\n", "\n")
    .split(git ? /^(?=diff --git )/m : /^(?=--- [^\n]+\n\+\+\+ )/m)
    .filter(Boolean)
    .map((code, i) => {
      const title = /^\+\+\+ (?:b\/)?([^\t\n]+)/m.exec(code)?.[1];
      const file =
        title && title !== "/dev/null"
          ? title
          : /^(?:--- (?:a\/)?|diff --git .* b\/)([^\t\n]+)/m.exec(code)?.[1];
      return { file: file || "Patch " + (i + 1), code: code.trimEnd() };
    });
}

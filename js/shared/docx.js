/* Study Buddy Word files, written with JSZip (loaded only when a download is asked for).
   blocks: { type: "title" | "heading" | "point" | "para" | "small", level, runs: [{ text, bold, quiet }] }
           { type: "table", rows: [[text, ...]] }: the first row is the header
   var blob = await StudyBuddy.docx.build({ blocks, rtl });   StudyBuddy.docx.save(blob, "name.docx"); */
(function (SB) {
  "use strict";
  /* Control characters are not allowed in XML at all, not even escaped. */
  function x(t) {
    return SB.ui
      .escape(String(t).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, ""))
      .replace(/&#39;/g, "&apos;");
  }
  var W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"',
    HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  function run(r, rtl) {
    var ur = /[\u0600-\u06ff]/.test(r.text);
    return (
      "<w:r><w:rPr>" +
      (r.bold ? "<w:b/><w:bCs/>" : "") +
      (r.quiet ? '<w:color w:val="56666A"/><w:sz w:val="19"/><w:szCs w:val="19"/>' : "") +
      (rtl && ur ? "<w:rtl/>" : "") +
      '</w:rPr><w:t xml:space="preserve">' +
      x(r.text) +
      "</w:t></w:r>"
    );
  }
  function para(style, runs, rtl, extra) {
    return (
      '<w:p><w:pPr><w:pStyle w:val="' +
      style +
      '"/>' +
      (extra || "") +
      (rtl ? "<w:bidi/>" : "") +
      "</w:pPr>" +
      runs
        .map(function (r) {
          return run(r, rtl);
        })
        .join("") +
      "</w:p>"
    );
  }
  function table(rows, rtl) {
    var n = rows[0].length,
      widths =
        n === 4
          ? [1850, 4050, 1660, 1800]
          : rows[0].map(function () {
              return Math.floor(9360 / n);
            });
    return (
      "<w:tbl><w:tblPr>" +
      (rtl ? "<w:bidiVisual/>" : "") +
      '<w:tblW w:w="9360" w:type="dxa"/><w:tblBorders>' +
      ["top", "left", "bottom", "right", "insideH", "insideV"]
        .map(function (b) {
          return "<w:" + b + ' w:val="single" w:sz="4" w:space="0" w:color="B8C2C4"/>';
        })
        .join("") +
      '</w:tblBorders><w:tblLayout w:type="fixed"/><w:tblCellMar><w:top w:w="80" w:type="dxa"/><w:left w:w="110" w:type="dxa"/><w:bottom w:w="80" w:type="dxa"/><w:right w:w="110" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>' +
      widths
        .map(function (w) {
          return '<w:gridCol w:w="' + w + '"/>';
        })
        .join("") +
      "</w:tblGrid>" +
      rows
        .map(function (r, i) {
          return (
            "<w:tr><w:trPr><w:cantSplit/>" +
            (i ? "" : "<w:tblHeader/>") +
            "</w:trPr>" +
            r
              .map(function (c, k) {
                return (
                  '<w:tc><w:tcPr><w:tcW w:w="' +
                  widths[k] +
                  '" w:type="dxa"/>' +
                  (i ? "" : '<w:shd w:val="clear" w:color="auto" w:fill="FFD9D0"/>') +
                  "</w:tcPr>" +
                  para("Cell", [{ text: c, bold: !i || !k }], rtl && /[\u0600-\u06ff]/.test(c)) +
                  "</w:tc>"
                );
              })
              .join("") +
            "</w:tr>"
          );
        })
        .join("") +
      "</w:tbl>"
    );
  }
  function style(id, name, size, more, p) {
    return (
      '<w:style w:type="paragraph" w:styleId="' +
      id +
      '"' +
      (id === "Normal" ? ' w:default="1"' : "") +
      '><w:name w:val="' +
      name +
      '"/>' +
      (id === "Normal" ? "" : '<w:basedOn w:val="Normal"/>') +
      "<w:qFormat/><w:pPr>" +
      p +
      "</w:pPr><w:rPr>" +
      (more || "") +
      '<w:sz w:val="' +
      size +
      '"/><w:szCs w:val="' +
      size +
      '"/></w:rPr></w:style>'
    );
  }

  SB.docx = {
    build: async function (doc) {
      var zip = new (await SB.parser.lib("zip"))(),
        rtl = !!doc.rtl;
      var body = doc.blocks
        .map(function (b) {
          if (b.type === "table") return table(b.rows, rtl) + para("Normal", [], rtl);
          if (b.type === "point")
            return para(
              "ListParagraph",
              b.runs,
              rtl,
              '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>'
            );
          return para(
            b.type === "title"
              ? "Title"
              : b.type === "heading"
                ? "Heading" + Math.min(2, b.level || 1)
                : b.type === "small"
                  ? "Small"
                  : "Normal",
            b.runs,
            rtl
          );
        })
        .join("");
      zip.file(
        "[Content_Types].xml",
        HEAD +
          '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/></Types>'
      );
      zip.file(
        "_rels/.rels",
        HEAD +
          '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'
      );
      zip.file(
        "word/_rels/document.xml.rels",
        HEAD +
          '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/></Relationships>'
      );
      zip.file(
        "word/numbering.xml",
        HEAD +
          "<w:numbering " +
          W +
          '><w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="hybridMultilevel"/><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="426" w:hanging="284"/></w:pPr></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>'
      );
      zip.file(
        "word/styles.xml",
        HEAD +
          "<w:styles " +
          W +
          '><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Calibri" w:cs="' +
          (rtl ? "Urdu Typesetting" : "Calibri") +
          '"/><w:lang w:val="en-GB" w:bidi="ur-PK"/></w:rPr></w:rPrDefault></w:docDefaults>' +
          style(
            "Normal",
            "Normal",
            22,
            "",
            '<w:spacing w:after="120" w:line="' + (rtl ? 360 : 276) + '" w:lineRule="auto"/>'
          ) +
          style("Title", "Title", 44, "<w:b/><w:bCs/>", '<w:spacing w:after="80"/>') +
          style(
            "Heading1",
            "heading 1",
            30,
            "<w:b/><w:bCs/>",
            '<w:keepNext/><w:spacing w:before="320" w:after="100"/><w:outlineLvl w:val="0"/>'
          ) +
          style(
            "Heading2",
            "heading 2",
            25,
            "<w:b/><w:bCs/>",
            '<w:keepNext/><w:spacing w:before="240" w:after="80"/><w:outlineLvl w:val="1"/>'
          ) +
          style("ListParagraph", "List Paragraph", 22, "", '<w:spacing w:after="90"/>') +
          style("Cell", "Table Text", 21, "", '<w:spacing w:after="0" w:line="252" w:lineRule="auto"/>') +
          style("Small", "Small Text", 19, '<w:color w:val="56666A"/>', '<w:spacing w:after="160"/>') +
          "</w:styles>"
      );
      zip.file(
        "word/document.xml",
        HEAD +
          "<w:document " +
          W +
          "><w:body>" +
          body +
          '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1270" w:right="1270" w:bottom="1270" w:left="1270" w:header="700" w:footer="700" w:gutter="0"/>' +
          (rtl ? "<w:bidi/>" : "") +
          "</w:sectPr></w:body></w:document>"
      );
      return zip.generateAsync({
        type: "blob",
        compression: "DEFLATE",
        mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
      });
    },
    save: function (blob, name) {
      var url = URL.createObjectURL(blob),
        a = document.createElement("a");
      a.href = url;
      a.download = name
        .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ")
        .replace(/\s+/g, " ")
        .trim();
      a.click();
      setTimeout(function () {
        URL.revokeObjectURL(url);
      }, 60000);
    }
  };
})((window.StudyBuddy = window.StudyBuddy || {}));

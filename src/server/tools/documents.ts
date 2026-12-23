import "server-only";
import {
  AlignmentType, Document, ExternalHyperlink, HeadingLevel, LevelFormat, Packer, Paragraph, TextRun,
} from "docx";

export type Block =
  | { h: string } | { h3: string } | { p: string } | { list: string[] } | { label: string; value: string }
  | { link: string; url: string; prefix?: string };

const run = (text: string, extra: object = {}) => new TextRun({ text, font: "Arial", size: 22, ...extra });

export async function toDocx(title: string, subtitle: string, blocks: Block[]): Promise<Buffer> {
  const children = [
    new Paragraph({ children: [run(title, { bold: true, size: 44 })], spacing: { after: 60 } }),
    new Paragraph({ children: [run(subtitle, { color: "555555" })], spacing: { after: 320 } }),
  ];
  for (const b of blocks) {
    if ("h" in b) children.push(new Paragraph({ heading: HeadingLevel.HEADING_1, children: [run(b.h, { bold: true, size: 30, color: "111111" })], spacing: { before: 320, after: 120 } }));
    else if ("h3" in b) children.push(new Paragraph({ heading: HeadingLevel.HEADING_2, children: [run(b.h3, { bold: true, size: 24, color: "111111" })], spacing: { before: 200, after: 80 } }));
    else if ("p" in b) children.push(new Paragraph({ children: [run(b.p)], spacing: { after: 140, line: 300 } }));
    else if ("list" in b) for (const i of b.list) children.push(new Paragraph({ numbering: { reference: "dots", level: 0 }, children: [run(i)], spacing: { after: 80, line: 290 } }));
    else if ("label" in b) children.push(new Paragraph({ children: [run(`${b.label}: `, { bold: true }), run(b.value)], spacing: { after: 100, line: 290 } }));
    else children.push(new Paragraph({ spacing: { after: 80 }, children: [
      ...(b.prefix ? [run(`${b.prefix} `)] : []),
      new ExternalHyperlink({ link: b.url, children: [run(b.link, { color: "1F3FBF", underline: {} })] }),
    ] }));
  }
  return Packer.toBuffer(new Document({
    creator: "BizMate", title,
    numbering: { config: [{ reference: "dots", levels: [{ level: 0, format: LevelFormat.BULLET, text: "•", alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 440, hanging: 240 } } } }] }] },
    sections: [{ children }],
  }));
}

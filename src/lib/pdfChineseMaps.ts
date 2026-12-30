/** Tables that turn the codes in Chinese PDFs into signs. A PDF asks for the one it needs. */
const maps = import.meta.glob<string>("/node_modules/pdfjs-dist/cmaps/*.bcmap", { query: "?url", import: "default", eager: true });

export class ChineseMaps {
  async fetch({ name }: { name: string }) {
    const url = maps[`/node_modules/pdfjs-dist/cmaps/${name}.bcmap`];
    if (!url) throw new Error(`No table ${name}`);
    return { cMapData: new Uint8Array(await (await fetch(url)).arrayBuffer()), isCompressed: true };
  }
}

import { glyphSets } from './artwork-glyphs.mjs';
import { googleFonts } from './artwork-font-index.mjs';

export const fontCategories = new Map([
  ['Sans Serif','Без засечек'], ['Serif','С засечками'], ['Display','Акцидентные'],
  ['Handwriting','Рукописные'], ['Monospace','Моноширинные'],
]);

export { googleFonts };
export const cyrillicFonts = googleFonts.filter(font=>font.missing.length<66);
export const defaultFontId = 'noto-sans';
export const defaultFont = glyphSets;
const cached = new Map();

function decodeFont(bytes) {
  let index = 1;
  function variable() {
    let value = 0, shift = 0;
    while (index < bytes.length && shift <= 28) {
      const current = bytes[index++];
      value += (current & 127) * 2 ** shift;
      if (!(current & 128)) return value;
      shift += 7;
    }
    throw new Error('Файл шрифта повреждён.');
  }
  function face() {
    let code = 0;
    const glyphs = Object.create(null);
    const count = variable();
    for (let i=0;i<count;i++) {
      code += variable();
      const width = variable()/4096, length = variable(), commands = [];
      const last = [0,0];
      for (let j=0;j<length;j++) {
        const op = bytes[index++], command = [['M',2],['L',2],['C',6],['Z',0]][op];
        if (!command) throw new Error('Файл шрифта повреждён.');
        const [name,coordinates] = command, points = [];
        for (let n=0;n<coordinates;n++) {
          const value = variable(), axis = n%2;
          last[axis] += value%2 ? -(value+1)/2 : value/2;
          points.push(last[axis]/4096);
        }
        commands.push([name,...points]);
      }
      glyphs[String.fromCodePoint(code)] = [width,commands];
    }
    return glyphs;
  }
  const regular = face(), bold = bytes[0] ? face() : regular;
  return {400:regular,700:bold};
}

export async function artworkFont(id) {
  if (id === defaultFontId) return defaultFont;
  if (!googleFonts.some(font => font.id === id)) throw new Error('В этом каталоге нет выбранного шрифта.');
  if (cached.has(id)) return cached.get(id);
  const local = await import('./artwork-fonts/' + id + '.mjs');
  const bytes = Uint8Array.from(atob(local.default), symbol => symbol.charCodeAt(0));
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  const glyphs = decodeFont(new Uint8Array(await new Response(stream).arrayBuffer()));
  if (cached.size >= 8) cached.delete(cached.keys().next().value);
  cached.set(id,glyphs);
  return glyphs;
}
